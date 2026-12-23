import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { fbm2D } from '../lib/noise'
import { cached } from '../lib/islandCache'
import { getPeaks, getSurroundFloor, getGradeTint, profileKey } from './islandProfile'
import { lightGradeSettings, LightGradeKey } from '../shaders/paletteTypes'

/**
 * The far landscape of a place whose surroundings are land and which has mountains (islandProfile.ts `peaks`): a ring of
 * massifs that rises out of the surrounding plain. Without it a snowfield is a flat white plane that fogs into a white
 * sky, which is not the Dolomites, it is nothing at all.
 *
 * One heightfield mesh over a square, lying under the plain's own floor wherever the mountains have not started yet, so
 * the Surround disc (which is drawn on top) covers it near the island and it is the ground only past the disc's rim.
 *
 * The shape is made to read as dolomite and not as a heap: a low-frequency mask decides where a massif stands and its
 * edge is steep (smoothstep over a short distance), so the walls are sheer; the top is a ridged noise, so the summit
 * line is jagged. Colour is baked per vertex: sheer faces are bare limestone with horizontal strata, gentler faces above
 * the snow line carry snow. The scene fog takes the rest (this is atmospheric perspective: the farther ranges fade).
 */
const EXTENT = 100
const STEP = 0.45
/** nothing is built closer than this to the island: the Surround disc covers it */
const HOLE = 21

/** the summit height at (x, z), 0..1 of the profile's height; 0 inside the island's valley */
function massif(x: number, z: number, seed: number, start: number): number {
  const d = Math.hypot(x, z)
  // the valley floor rises toward the walls over a short distance (a wall, not a slope)
  const rise = THREE.MathUtils.smoothstep(d, start, start + 42)
  // where massifs stand: low-frequency mask, hard edge. Offsetting by angle makes the ring uneven
  const a = Math.atan2(z, x)
  const mask = fbm2D(x * 0.045 + seed, z * 0.045 - seed * 1.7, 3) + 0.18 * Math.sin(a * 3 + seed)
  const wall = THREE.MathUtils.smoothstep(mask, -0.04, 0.2)
  // Dolomite is not a ridge of spikes: it is broad, flat-topped massifs with sheer walls, stepped in ledges (the strata),
  // with scree below. So the height is a smooth plateau field quantised into a few big steps, each step a short vertical
  // rise, and only a little fine noise to break up the tops. The flat ledges are what hold the snow.
  const q = fbm2D(x * 0.055 + 31, z * 0.055 - seed, 4)
  const plateau = THREE.MathUtils.smoothstep(q, -0.2, 0.3)
  const foothills = 0.1 + 0.14 * Math.max(0, fbm2D(x * 0.07 - seed, z * 0.07 + 9, 3) + 0.3)
  const STEPS = 5
  const t = (0.3 + 0.7 * plateau + 0.07 * fbm2D(x * 0.22, z * 0.22 + seed, 2)) * STEPS
  const f = t - Math.floor(t)
  const summit = (Math.floor(t) + THREE.MathUtils.smoothstep(f, 0.8, 1)) / STEPS
  return rise * (foothills + wall * summit * 1)
}

function build(floor: number, p: NonNullable<ReturnType<typeof getPeaks>>) {
  const n = Math.round((EXTENT * 2) / STEP) + 1
  const hAt = new Float32Array(n * n)
  for (let j = 0; j < n; j++) {
    const z = -EXTENT + j * STEP
    for (let i = 0; i < n; i++) {
      const x = -EXTENT + i * STEP
      hAt[j * n + i] = floor - 0.03 + massif(x, z, p.seed, p.start) * p.height
    }
  }
  // cells whose centre is inside the hole are not built at all
  const keep: number[] = []
  const pos = new Float32Array(n * n * 3)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      pos[k * 3] = -EXTENT + i * STEP
      pos[k * 3 + 1] = hAt[k]
      pos[k * 3 + 2] = -EXTENT + j * STEP
    }
  }
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const cx = -EXTENT + (i + 0.5) * STEP
      const cz = -EXTENT + (j + 0.5) * STEP
      if (Math.hypot(cx, cz) < HOLE) continue
      const a = j * n + i
      const b = a + 1
      const c = a + n
      const d = c + 1
      keep.push(a, c, b, b, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setIndex(keep)
  geo.computeVertexNormals()

  // vertex colours (linear, as THREE.Color stores them): bare strata rock, or snow on the gentler faces above the snow line
  const rock = new THREE.Color(p.rock)
  const snow = new THREE.Color(p.snow)
  const shade = new THREE.Color(p.rock).multiplyScalar(0.62)
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute
  const col = new Float32Array(n * n * 3)
  const c = new THREE.Color()
  for (let k = 0; k < n * n; k++) {
    const h = hAt[k] - floor
    const x = pos[k * 3]
    const z = pos[k * 3 + 2]
    const ny = nrm.getY(k)
    // horizontal strata, broken up so the bands are not ruled lines
    const strata = Math.sin(h * 2.3 + fbm2D(x * 0.2, z * 0.2, 2) * 4) * 0.5 + 0.5
    c.copy(rock).lerp(shade, Math.min(1, 0.5 * strata + 0.55 * Math.max(0, 1 - ny * 1.25)))
    // warm the sunlit tops a little, as limestone does
    c.r *= 1 + 0.06 * (1 - strata)
    // snow: only where the face is gentle enough to hold it, and only above the line (which wanders)
    const line = p.snowLine + fbm2D(x * 0.08, z * 0.08, 3) * 4
    const hold = THREE.MathUtils.smoothstep(ny, 0.42, 0.78) * THREE.MathUtils.smoothstep(h, line - 3, line + 4)
    // the valley floor and the foothills are snow too (this is a snowfield)
    const low = 1 - THREE.MathUtils.smoothstep(h, 0.6, 3.2)
    c.lerp(snow, Math.max(hold, low * THREE.MathUtils.smoothstep(ny, 0.6, 0.9)))
    col[k * 3] = c.r
    col[k * 3 + 1] = c.g
    col[k * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.computeBoundingSphere()
  return geo
}

export default function Peaks({ grade, fadeRef }: { grade: LightGradeKey; fadeRef?: { current: number } }) {
  const p = getPeaks()
  const floor = getSurroundFloor() ?? 0
  const geo = useMemo(() => (p ? cached(`peaks|${profileKey()}`, () => build(floor, p)) : null), [profileKey()]) // eslint-disable-line react-hooks/exhaustive-deps
  // night-only self-fill and cold rim (written each frame below); 0 by day and at sunset, where the sun does the work
  const lift = useMemo(() => ({ value: 0 }), [])
  const rim = useMemo(() => ({ value: new THREE.Color(0, 0, 0) }), [])
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })
    // The scene fog is tuned for the island (near 11, far 62), so it swallowed a range 40-80 away into a flat white wall.
    // Mountains keep their colour better: the fog is eased by up to 45% on anything that stands above the plain. The flat
    // ground out at the rim keeps the full fog, so it still fades into the horizon.
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uLift = lift
      shader.uniforms.uRim = rim
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `varying float vWy;
varying vec3 vWp;
#include <common>`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vWp = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
vWy = vWp.y;`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `varying float vWy;
varying vec3 vWp;
uniform float uLift;
uniform vec3 uRim;
float pkHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float pkNoise( vec3 x ) {
  vec3 i = floor( x ); vec3 f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( pkHash( i ), pkHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( pkHash( i + vec3( 0, 1, 0 ) ), pkHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( pkHash( i + vec3( 0, 0, 1 ) ), pkHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( pkHash( i + vec3( 0, 1, 1 ) ), pkHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
#include <common>`)
        // Vertex colours alone make the walls a smooth, plastic surface with vertical streaks (the grid showing through). Rock
        // gets grain at three scales plus loose horizontal strata that cut across the streaks; snow only a faint unevenness.
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          {
            float luma = dot( vColor, vec3( 0.333 ) );
            float snowy = smoothstep( 0.3, 0.6, luma );
            float g1 = pkNoise( vWp * 2.6 ); float g2 = pkNoise( vWp * 9.0 ); float g3 = pkNoise( vWp * 31.0 );
            float grain = ( g1 - 0.5 ) * 0.5 + ( g2 - 0.5 ) * 0.5 + ( g3 - 0.5 ) * 0.35;
            float strata = sin( vWp.y * 6.5 + g1 * 6.0 ) * 0.5 + sin( vWp.y * 17.0 + g2 * 5.0 ) * 0.25;
            diffuseColor.rgb *= 1.0 + ( grain * 0.9 + strata * 0.2 ) * ( 1.0 - snowy ) + grain * 0.18 * snowy;
          }`
        )
        // Night: the key light is dim and a wall facing away from it goes to a black slab. A fill proportional to the albedo
        // (so rock and snow stay apart) and a cold rim on the silhouette keep the shapes readable.
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            float rimF = pow( 1.0 - clamp( dot( normalize( normal ), normalize( vViewPosition ) ), 0.0, 1.0 ), 3.0 );
            totalEmissiveRadiance += diffuseColor.rgb * uLift + uRim * rimF;
          }`
        )
        .replace(
          '#include <fog_fragment>',
          `#ifdef USE_FOG
            // low ground takes the scene's full fog (so it meets the Surround disc and the sky at the horizon); a summit
            // gets a longer, lighter haze, so the nearer ranges keep their rock and the farther ones fade behind them
            float fogFactor = mix( smoothstep( fogNear, fogFar, vFogDepth ), 0.9 * smoothstep( fogNear * 2.0, fogFar * 2.0, vFogDepth ), smoothstep( 1.0, 6.0, vWy ) );
            gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
          #endif`
        )
    }
    m.customProgramCacheKey = () => 'peaks-v2'
    return m
  }, [lift, rim])

  useFrame(() => {
    // follows the sea's fade during the descent, like the Surround it stands on (see Surround.tsx)
    const f = fadeRef ? fadeRef.current : 1
    material.visible = f > 0.002
    const wantTransparent = f < 0.999
    if (material.transparent !== wantTransparent) {
      material.transparent = wantTransparent
      material.needsUpdate = true
    }
    material.opacity = f
    lift.value = grade === 'night' ? 0.2 : 0
    rim.value.setRGB(...(grade === 'night' ? [0.04, 0.08, 0.2] : [0, 0, 0]) as [number, number, number])
    // about half the albedo (less by day, more at night): the island's key light is tuned for dark ground and soft shadow, and a pale rock face under it clips to white
    material.color.set(getGradeTint(grade, lightGradeSettings[grade].terrainTint)).multiplyScalar(grade === 'day' ? 0.36 : grade === 'night' ? 0.7 : 0.5)
  })

  if (!p || !geo) return null
  return <mesh geometry={geo} material={material} frustumCulled={false} />
}
