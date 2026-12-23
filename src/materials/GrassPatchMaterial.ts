import * as THREE from 'three'
import { WIND_GLSL, windUniforms } from '../lib/wind'

/**
 * Meadow blade material: a MeshStandardMaterial patched through
 * onBeforeCompile, replacing the earlier hand-rolled ShaderMaterial.
 *
 * The reason for the rewrite is shadows. The old material lit each blade with
 * its own wrap-lighting math and never sampled the shadow map, so every tree,
 * rock and creature on the island cast a shadow onto the terrain *underneath*
 * a carpet of grass that ignored it. In the arrival shot the ground is almost
 * entirely grass, so in practice the scene had no visible cast shadows at all
 * — which is exactly what made the light read flat, while the terrain beneath
 * looked lit correctly. Going through MeshStandardMaterial buys real shadow
 * reception, the HDRI image-based lighting, fog and ACES tone mapping for
 * free, and keeps the same visual identity through the patches below:
 *
 *   - a base-to-tip colour ramp along the blade's own v coordinate,
 *   - per-blade brightness variation hashed from the instance position, so a
 *     meadow is a stand of grass rather than one flat sheet,
 *   - wind, now the shared gust field (lib/wind.ts): a blade leans downwind and
 *     holds there while a gust passes, then eases back, and flutters faster the
 *     harder it blows. (The first version was sin(time) on every blade: one
 *     period, one amplitude, a metronome.)
 *   - the near-camera shrink that stops a single card from filling the lens
 *     (preserved verbatim; see HANDOFF §10.2 for why it exists).
 *
 * What it deliberately gives up: the old wrap-lighting and fake translucency
 * terms. Those were compensating for the absence of a real lighting model, and
 * with shadowed sun plus IBL they mostly over-brightened the blades.
 */
export function createGrassMaterial({
  radius = 3.2,
  baseColor = '#1f5236',
  tipColor = '#86c14e',
  altColor,
  windStrength = 0.07
}: {
  radius?: number
  baseColor?: string
  tipColor?: string
  /** second tip colour the blades drift to in broad patches; omitted = the tip colour (no patches) */
  altColor?: string
  windStrength?: number
} = {}) {
  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.92,
    metalness: 0,
    side: THREE.DoubleSide
  })

  // Time uniform lives outside the shader object so the frame loop can write
  // it without reaching into three's internals.
  const uniforms = {
    uTime: { value: 0 },
    uColorBase: { value: new THREE.Color(baseColor) },
    uColorTip: { value: new THREE.Color(tipColor) },
    uColorAlt: { value: new THREE.Color(altColor ?? tipColor) },
    uWindStrength: { value: windStrength }
  }

  material.userData.uniforms = uniforms

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime
    shader.uniforms.uColorBase = uniforms.uColorBase
    shader.uniforms.uColorTip = uniforms.uColorTip
    shader.uniforms.uColorAlt = uniforms.uColorAlt
    shader.uniforms.uWindStrength = uniforms.uWindStrength
    shader.uniforms.uWindTime = windUniforms.uWindTime
    shader.uniforms.uWindBase = windUniforms.uWindBase
    shader.uniforms.uWindDir = windUniforms.uWindDir

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `uniform float uTime;
        uniform float uWindStrength;
        ${WIND_GLSL}
        // Blade-local height, 0 at the root and 1 at the tip, supplied as its
        // own attribute by the geometry. The built-in uv attribute cannot be
        // relied on here: three only declares it when the material samples a
        // texture, and this one has no map.
        attribute float aBlade;
        varying float vBlade;
        varying float vHash;
        varying float vPatch;
        #include <common>`
      )
      .replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vBlade = aBlade;
        {
          // Per-blade hash from the instance's own position: without it every
          // blade receives identical light and the meadow reads as one flat
          // sheet of green.
          vec4 instancePos = instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          vHash = fract( sin( dot( instancePos.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
          // Broad patches (metres across) between the tip colour and the alt colour: two slow sine fields, so a
          // stand of grass drifts from one straw to another instead of being one colour everywhere.
          vec2 pp = instancePos.xz * 0.22;
          float pn = sin( pp.x * 1.7 + 1.3 ) * sin( pp.y * 1.9 + 0.4 ) * 0.6 + sin( pp.x * 0.63 + pp.y * 0.91 + 2.1 ) * 0.4;
          vPatch = smoothstep( -0.25, 0.55, pn );

          // How hard the wind blows on THIS clump right now (0 calm .. 1 full gust). Neighbouring
          // clumps see nearly the same value and distant ones a different one, so a gust is a band
          // that crosses the meadow instead of every blade moving together.
          float gust = windGust( instancePos.xz );
          float k = uWindStrength / 0.07;               // 0.07 was the old peak sway
          float bendWeight = aBlade * aBlade;           // bend more near the blade tip
          vec2 across = vec2( -uWindDir.y, uWindDir.x );

          // LEAN: the blade is pushed downwind and stays pushed while the gust lasts.
          vec2 lean = uWindDir * ( 0.012 + 0.085 * gust ) * k;

          // FLUTTER: a quicker wobble on top, per-blade rate and phase, whose size and speed grow
          // with the gust (uWindTime itself runs faster in a blow).
          float rate = 3.0 + vHash * 2.5;
          float ph = dot( instancePos.xz, vec2( 1.7, 1.3 ) ) + vHash * 6.2831;
          float fl = sin( uWindTime * rate + ph );
          float fl2 = sin( uWindTime * rate * 0.73 + ph * 1.9 );
          vec2 flutter = ( across * fl + uWindDir * fl2 * 0.5 ) * ( 0.004 + 0.030 * gust ) * k;

          vec2 push = ( lean + flutter ) * bendWeight;
          transformed.x += push.x;
          transformed.z += push.y;

          // A single flat card, seen close enough, always eventually shows its
          // full broad face and reads as one big shard rather than a blade of
          // grass — a viewing-angle problem, not a silhouette problem. Collapse
          // the blade toward its root within half a metre of the lens.
          vec4 instanceWorldPos = modelMatrix * instancePos;
          float distToCam = length( cameraPosition - instanceWorldPos.xyz );
          float campShrink = smoothstep( 0.22, 0.6, distToCam );
          transformed *= campShrink;
        }
        `
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `uniform vec3 uColorBase;
        uniform vec3 uColorTip;
        uniform vec3 uColorAlt;
        varying float vPatch;
        varying float vBlade;
        varying float vHash;
        #include <common>`
      )
      .replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        {
          // Tips are lighter, roots stay in the base colour. A smoothstep rather
          // than a linear ramp keeps more of the blade in the darker green.
          vec3 blade = mix( uColorBase, mix( uColorTip, uColorAlt, vPatch ), smoothstep( 0.25, 1.0, vBlade ) );
          // Narrow per-blade drift: a wide swing reads as speckled confetti
          // rather than one stand of grass with soft variation.
          blade *= mix( 0.88, 1.18, vHash );
          blade.g *= mix( 0.94, 1.08, fract( vHash * 7.13 ) );
          diffuseColor.rgb *= blade;
        }
        `
      )
  }

  // Distinct cache key: without it three can hand this program to a plain
  // MeshStandardMaterial compiled earlier with the same defines.
  material.customProgramCacheKey = () => `grass-meadow-${radius}`

  return material
}
