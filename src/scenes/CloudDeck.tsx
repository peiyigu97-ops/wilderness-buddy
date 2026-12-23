import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

/**
 * The cloud deck the descent flies THROUGH.
 *
 * What was there before was a flat white plane (`flashRef`, opacity 0.85) that faded
 * in and out around p = 0.42: not a cloud but a curtain, and it was hiding a
 * 32-unit camera teleport behind it. CLAUDE.md asks for the opposite: "pass through
 * volumetric clouds; they drift past the lens; a brief soft white; then break
 * through, with light shafts."
 *
 * This is a stack of horizontal slabs between CLOUD_BASE and CLOUD_TOP. Each is a
 * large plane shaded by fractal noise that scrolls at its own speed, so as the camera
 * descends through the stack the layers slide across one another — the parallax is
 * the cue that says "volume". Density is carried by alpha, never by a flat fill, and
 * the whole deck's weight is a bell over the camera's altitude, so there is a soft
 * white as the camera is IN the cloud and it thins again as it breaks out the bottom.
 *
 * Why slabs and not a ray-marched volume: the research workflow estimated a
 * half-resolution raymarch at 1.5-2 ms on a gaming laptop and 6-8 ms on integrated
 * graphics, plus an offline 3D noise texture. The slab stack is a fraction of that,
 * needs no new asset, and is only on screen for about 4 s. If it reads flat when
 * seen, the raymarched slab is the documented upgrade (HANDOFF §10.9).
 *
 * Everything is a pure function of the camera's altitude and of progress, so the dev
 * freeze and scrubbing behave.
 */
export const CLOUD_BASE = 10.5
export const CLOUD_TOP = 15.5
const LAYERS = 7

const VERT = /* glsl */ `
  varying vec2 vXZ;
  varying float vViewDist;
  void main(){
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vXZ = wp.xz;
    vec4 vp = viewMatrix * wp;
    vViewDist = length(vp.xyz);
    gl_Position = projectionMatrix * vp;
  }
`

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uDensity;     // weight of this layer, 0..1
  uniform float uSeed;
  uniform vec2 uWind;
  uniform vec3 uColor;        // sunlit top colour
  uniform vec3 uUnder;        // shaded underside colour
  uniform float uHeightT;     // 0 at the base of the deck, 1 at its top
  varying vec2 vXZ;
  varying float vViewDist;

  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
  }
  float fbm(vec2 p){
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 17.0; a *= 0.5; }
    return s;
  }

  void main(){
    vec2 p = vXZ * 0.16 + uWind * uTime + uSeed * 11.7;
    // billowy base shape, eroded by a finer, faster layer
    float base = fbm(p);
    float detail = fbm(p * 3.1 - uWind * uTime * 1.7 + 4.2);
    float shape = base * 0.78 + detail * 0.32;

    // a coverage threshold that varies per layer, so some layers are broken and some thick
    float cover = smoothstep(0.34, 0.66, shape);

    // soft edge where the plane is far away: a slab seen edge-on is a hard line otherwise
    float far = 1.0 - smoothstep(18.0, 60.0, vViewDist);
    float near = smoothstep(0.05, 0.7, vViewDist);   // never a hard pop at the lens

    float alpha = cover * uDensity * far * near;
    if (alpha < 0.004) discard;

    // lit top, shaded underside: thick parts are darker underneath
    vec3 col = mix(uUnder, uColor, smoothstep(0.1, 0.9, uHeightT * 0.6 + shape * 0.55));
    gl_FragColor = vec4(col, alpha);
  }
`

/**
 * Cloud colours per light grade. The deck is an unlit shader (`fog: false`), so these two colours ARE the cloud in
 * every frame. One set was shared by all three grades, and at sunset the cool grey-blue underside, seen against a
 * warm sky, is exactly what made the descent read as one flat mauve wash.
 */
const CLOUD_COLOURS: Record<string, { top: string; under: string }> = {
  day: { top: '#fff4e6', under: '#9aa3b8' },
  sunset: { top: '#ffe2c0', under: '#8c6d6e' },
  night: { top: '#33405f', under: '#101726' }
}

export default function CloudDeck({
  altitudeRef,
  grade = 'day'
}: {
  altitudeRef: { current: number }
  grade?: string
}) {
  const group = useRef<THREE.Group>(null)

  const cc = CLOUD_COLOURS[grade] ?? CLOUD_COLOURS.day
  const layers = useMemo(
    () =>
      Array.from({ length: LAYERS }, (_, i) => {
        const t = i / (LAYERS - 1)
        const mat = new THREE.ShaderMaterial({
          vertexShader: VERT,
          fragmentShader: FRAG,
          transparent: true,
          depthWrite: false,
          fog: false,
          side: THREE.DoubleSide,
          uniforms: {
            uTime: { value: 0 },
            uDensity: { value: 0 },
            uSeed: { value: i * 1.618 },
            // each layer drifts at its own speed and direction: parallax
            uWind: { value: new THREE.Vector2(0.05 + 0.04 * t, 0.02 - 0.05 * t) },
            uColor: { value: new THREE.Color(cc.top) },
            uUnder: { value: new THREE.Color(cc.under) },
            uHeightT: { value: t }
          }
        })
        return { y: CLOUD_BASE + (CLOUD_TOP - CLOUD_BASE) * t, mat, t }
      }),
    [grade]
  )

  useFrame((state) => {
    const alt = altitudeRef.current
    const time = state.clock.elapsedTime
    // The whole deck's weight: nothing above the top, a swell as the camera enters,
    // a peak a little below the middle, and a thinning as it breaks out underneath.
    // The deck's weight starts rising ~20 units ABOVE its top slab (y 36), not at it:
    // the planet's day map turns to bricks around y 22-30, and the cloud has to be
    // there to cover it while it is still on screen. Starting at the top slab (the first
    // version) left a 2 s gap where the Earth was a mosaic and the deck was not yet
    // visible, and the take read as a cut.
    const enter = smooth(CLOUD_TOP + 21, CLOUD_TOP - 1.0, alt)
    const exit = 1 - smooth(CLOUD_BASE + 0.5, CLOUD_BASE - 3.5, alt)
    const weight = enter * exit

    let any = false
    for (const L of layers) {
      // a layer stops mattering as the camera falls well past it, and fades in as it
      // approaches from above: the camera is "inside" only the layers near its altitude
      const dist = Math.abs(alt - L.y)
      const prox = 1 - smooth(1.5, 6.5, dist)
      const aboveBoost = alt > L.y ? 0.55 : 0.35   // seen from above, the deck is a bright layered floor
      const d = weight * (aboveBoost + (1 - aboveBoost) * prox) * 0.66
      L.mat.uniforms.uDensity.value = d
      L.mat.uniforms.uTime.value = time
      if (d > 0.004) any = true
    }
    if (group.current) {
      group.current.visible = any
      // the planes are big and follow the camera in x/z so their edge is never seen
      group.current.position.x = state.camera.position.x
      group.current.position.z = state.camera.position.z
    }
  })

  return (
    <group ref={group} visible={false}>
      {layers.map((L, i) => (
        <mesh key={i} position={[0, L.y, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={10 + i} frustumCulled={false}>
          <planeGeometry args={[260, 260, 1, 1]} />
          <primitive object={L.mat} attach="material" />
        </mesh>
      ))}
    </group>
  )
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
