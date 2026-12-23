import * as THREE from 'three'
import type { GroundLook } from '../world/islandProfile'

/**
 * Snow surface, as a function of WORLD x/z so the terrain and the Surround disc (world/Surround.tsx) carry the same ridges
 * and meet without a seam: wind-carved sastrugi, stretched along the wind and fine enough to catch a low sun, so the
 * ground has relief and micro-shadow instead of one flat white sheet.
 */
export const SNOW_GLSL = `
float snH1( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float snN( vec2 p ) {
  vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( snH1( i ), snH1( i + vec2( 1.0, 0.0 ) ), f.x ), mix( snH1( i + vec2( 0.0, 1.0 ) ), snH1( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float snowH( vec2 p ) {
  vec2 q = vec2( p.x * 0.7 + snN( p * 0.6 ) * 2.2, p.y * 2.6 );
  float r1 = 1.0 - abs( snN( q * 1.2 ) * 2.0 - 1.0 );
  float r2 = 1.0 - abs( snN( q * 3.3 + 7.0 ) * 2.0 - 1.0 );
  return r1 * r1 * 0.65 + r2 * 0.3 + snN( p * 17.0 ) * 0.1;
}
`

/**
 * Three-way real-texture terrain splat, built on top of MeshStandardMaterial
 * via onBeforeCompile rather than a hand-rolled ShaderMaterial.
 *
 * Why onBeforeCompile and not a custom shader (like Grass/Water): the terrain
 * needs to keep receiving real shadows (from trees, rocks, the creature) and
 * image-based lighting from the HDRI `<Environment>` — both come for free
 * from MeshStandardMaterial's built-in lighting model, and reimplementing
 * them in a raw ShaderMaterial would either drop shadow reception or
 * duplicate a large part of three's PBR pipeline. onBeforeCompile patches
 * only the diffuse/normal sampling to blend three texture sets by a
 * per-vertex zone weight, and leaves everything else (lights, shadows, IBL,
 * tone mapping) untouched.
 *
 * Zone weights come from a `zoneWeight` vec3 vertex attribute (grass / moss /
 * rock, baked once in buildGridIsland from height+slope+noise) rather than a
 * per-fragment procedural mask, so the colour blocking reads as clean, broad
 * regions — CLAUDE.md's "clean, color-blocked terrain" — instead of a fine
 * procedural scatter.
 */
export function createTerrainSplatMaterial({
  mapA,
  normA,
  armA,
  mapB,
  normB,
  mapC,
  normC,
  mapSand,
  normSand,
  look
}: {
  mapA: THREE.Texture
  normA: THREE.Texture
  armA: THREE.Texture
  mapB: THREE.Texture
  normB: THREE.Texture
  mapC: THREE.Texture
  normC: THREE.Texture
  mapSand: THREE.Texture
  normSand: THREE.Texture
  /** per-place recolouring (islandProfile.ts); omitted = the original green palette */
  look?: GroundLook | null
}) {
  const material = new THREE.MeshStandardMaterial({
    map: mapA,
    normalMap: normA,
    normalScale: new THREE.Vector2(1, 1),
    aoMap: armA,
    roughnessMap: armA,
    roughness: 1
  })

  // The light grade's colour reaches the ground through this one colour (see shaders/palette.ts):
  // at sunset the ground takes the warm key light, at night the blue of the moon. Kept on
  // userData so RealIsland can write it without recompiling the shader.
  const gradeTint = { value: new THREE.Color('#ffffff') }
  material.userData.uGradeTint = gradeTint
  // A round, soft outer edge for places with no sea (islandProfile.ts `surround`). The terrain is a 10 x 10 SQUARE; at sea
  // the sea hides its straight edges, but on a snowfield or a plain nothing does, and the square showed whenever the plain
  // around it was not fully drawn: as the island faded in under the clouds, and as it shrank toward the region card.
  // (r0, r1) in the terrain's OWN coordinates: fully drawn inside r0, dithered away to nothing at r1. r0 <= 0 = off (sea).
  const edge = { value: new THREE.Vector2(0, 0) }
  material.userData.uEdge = edge
  // What the outer band fades TO. The band used to `discard` (a dither speckle revealing whatever is behind): that is the
  // sea or sky, which on a plain means the band reads as a ring of sky — pale at noon, orange at sunset — the moment a
  // camera looks down on the island from above. Now the band blends its albedo to the surrounding ground's own albedo
  // (RealIsland writes it), so the terrain dissolves into the plain that continues under and past it, with nothing showing
  // between. `keep` is the same 1 -> 0 ramp as before.
  const edgeColor = { value: new THREE.Color('#ffffff') }
  material.userData.uEdgeColor = edgeColor

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGradeTint = gradeTint
    shader.uniforms.uEdge = edge
    shader.uniforms.uEdgeColor = edgeColor
    shader.uniforms.mapB = { value: mapB }
    shader.uniforms.normalMapB = { value: normB }
    shader.uniforms.mapC = { value: mapC }
    shader.uniforms.normalMapC = { value: normC }
    shader.uniforms.mapSand = { value: mapSand }
    shader.uniforms.normalMapSand = { value: normSand }

    // Palette hues (CLAUDE.md), in linear space. Gain is the multiplier that
    // puts a source texture's mid luminance back to roughly its own
    // brightness after the hue swap, so recolouring doesn't darken the ground.
    shader.uniforms.uGrassHue = { value: new THREE.Color(look?.hues.grass ?? '#39ac3c') }
    shader.uniforms.uMossHue = { value: new THREE.Color(look?.hues.moss ?? '#1b6f36') }
    shader.uniforms.uRockHue = { value: new THREE.Color(look?.hues.rock ?? '#8e9490') }
    shader.uniforms.uGrassGain = { value: look?.grassGain ?? 1.35 }
    shader.uniforms.uMossGain = { value: look?.mossGain ?? 1.45 }
    shader.uniforms.uRockGain = { value: 1.1 }
    // How hard each zone is pulled toward its hue. Grass the most (it must
    // read green), rock the least (real stone colour is worth keeping).
    shader.uniforms.uTintK = { value: look?.tintK ?? 0.82 }
    shader.uniforms.uSandTint = { value: new THREE.Color(look?.sandTint ?? '#ffffff') }
    // a profile that names its own sand colour owns the beach: the sand then keeps that colour and drops the panorama's
    // directional (green) tint, instead of turning khaki-green like the land it sits on
    shader.uniforms.uSandClean = { value: look?.sandTint !== undefined ? 1 : 0 }
    shader.uniforms.uSandBand = { value: new THREE.Vector2(...(look?.sandBand ?? [0.015, 0.16])) }
    shader.uniforms.uRedSoil = { value: look?.redSoil ?? 0 }
    shader.uniforms.uRockTintK = { value: 0.5 }
    shader.uniforms.uSmooth = { value: look?.smooth ?? 0 }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        'attribute vec3 zoneWeight;\nattribute vec3 panoTint;\nvarying vec3 vZone;\nvarying vec3 vPanoTint;\nvarying vec3 vWorldPos;\nvarying vec2 vObjXZ;\n#include <common>'
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvZone = zoneWeight;\nvPanoTint = panoTint;\nvWorldPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;\nvObjXZ = position.xz;'
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `varying vec3 vZone;
        varying vec3 vPanoTint;
        varying vec3 vWorldPos;
        varying vec2 vObjXZ;
        uniform vec2 uEdge;
        uniform vec3 uEdgeColor;
        uniform sampler2D mapB;
        uniform sampler2D normalMapB;
        uniform sampler2D mapC;
        uniform sampler2D normalMapC;
        uniform sampler2D mapSand;
        uniform vec3 uGradeTint;
        uniform sampler2D normalMapSand;
        uniform vec3 uGrassHue;
        uniform vec3 uMossHue;
        uniform vec3 uRockHue;
        uniform float uGrassGain;
        uniform float uMossGain;
        uniform float uRockGain;
        uniform float uTintK;
        uniform vec3 uSandTint;
        uniform float uSandClean;
        uniform vec2 uSandBand;
        uniform float uRedSoil;
        uniform float uRockTintK;
        uniform float uSmooth;
        ${SNOW_GLSL}
        #include <common>`
      )
      .replace(
        '#include <map_fragment>',
        `
        #ifdef USE_MAP
        {
          // Every real grass photo in the asset library is dry/brown-dominant
          // (leaf litter, dry turf, sparse moss on dirt) — none of them is a
          // lush green lawn, because "lush mown lawn" photographically reads
          // as flat and featureless and nobody scans it. But CLAUDE.md's
          // palette wants green ground (#3fa33a mid, #1e7a3a dark), so each
          // zone is recoloured from its own *luminance* onto a palette hue at
          // strength uTintK. That keeps all of the photographic detail,
          // grain and tonal variation of the source texture while landing the
          // colour on the palette — a flat tint multiply cannot, because the
          // source has almost no green channel to lift.
          vec3 zw = vZone / max( vZone.x + vZone.y + vZone.z, 1e-4 );

          // Broad, low-frequency colour blocking, so the meadow reads as
          // several large zones like the diorama reference rather than one
          // uniform green field (CLAUDE.md: "clean, color-blocked terrain").
          // Two noise octaves at very different scales: a big region tint and
          // a finer patchiness, both applied only to the grass zone.
          vec2 gp = vWorldPos.xz;
          float macroA = fract( sin( dot( floor( gp * 0.28 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
          float macroB = sin( gp.x * 0.55 + gp.y * 0.42 ) * 0.5 + 0.5;
          vec3 grassHue = mix( uGrassHue, uMossHue, smoothstep( 0.35, 0.75, macroB ) * 0.55 );
          // on snow the hash-per-3.5-unit-cell blocks would show as a grid of tiles: fade them out with the profile's smoothness.
          // Blended, not scaled: at uSmooth 0.85 the old "mix( macroA, 0.5, uSmooth )" still kept 15% of a +-14% cell-to-cell
          // step, and macroA is a CONSTANT per 3.57 m cell (floor + hash, no interpolation), so what survived was a hard-edged
          // checkerboard of tiles across the snowfield. Once the profile asks for meaningfully smooth ground the blocking is
          // not "reduced", it is gone; grass (uSmooth = 0) keeps every bit of it.
          macroA = mix( macroA, 0.5, smoothstep( 0.2, 0.6, uSmooth ) );
          grassHue *= mix( 0.86, 1.14, macroA );
          // Warm sunlit patches: the reference island's grass is not one green, it goes olive-yellow where
          // the sun is on it, and those warm patches are most of what makes the ground look lit.
          grassHue = mix( grassHue, vec3( 0.52, 0.55, 0.20 ), smoothstep( 0.62, 0.98, macroB ) * 0.38 );

          vec4 ta = texture2D( map, vMapUv );
          float la = dot( ta.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
          // smooth ground (snow): flatten the photo's own contrast, then lay broad soft drifts over it instead
          la = mix( la, 0.62, uSmooth );
          ta.rgb = mix( ta.rgb, vec3( la ), uSmooth );
          float drift = sin( gp.x * 1.3 + sin( gp.y * 0.7 ) * 2.2 ) * 0.5 + sin( gp.y * 0.9 - gp.x * 0.35 ) * 0.5;
          la *= 1.0 + uSmooth * 0.07 * drift;
          // the carved ridges read as tone as well as shape: troughs sit a little darker and bluer
          float sh = snowH( gp );
          la *= 1.0 + uSmooth * ( sh - 0.45 ) * 0.5;
          ta.rgb = mix( ta.rgb, grassHue * ( la * uGrassGain ), uTintK );

          vec4 tb = texture2D( mapB, vMapUv );
          float lb = dot( tb.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
          tb.rgb = mix( tb.rgb, uMossHue * ( lb * uMossGain ), uTintK );

          vec4 tc = texture2D( mapC, vMapUv );
          float lc = dot( tc.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
          tc.rgb = mix( tc.rgb, uRockHue * ( lc * uRockGain ), uRockTintK );

          // Beach: derived from world height instead of being a separate flat
          // sand disc. A disc cannot follow an irregular coastline — it either
          // pokes out of the hillside or leaves a bare band of terrain where
          // its circle falls short of the shore. Blending by height means the
          // sand band hugs the actual waterline by construction.
          vec4 td = texture2D( mapSand, vMapUv * 0.6 );
          td.rgb = mix( td.rgb, vec3( 0.62 ), uSmooth * 0.8 );
          // a named sand colour: pull the source photo (river silt / brown beach) toward that colour, so the shore reads
          // as the pale mineral sand of the tropical references rather than a mud flat
          td.rgb = mix( td.rgb * uSandTint, uSandTint, 0.35 * uSandClean );
          // wet sand just above the waterline: darker and a touch cooler, so the beach meets the sea instead of ending at it.
          // On a profile that owns its beach (uSandClean) the damp strip's top edge is broken up by noise, so the waterline
          // is not one clean arc drawn round the island.
          float wetTop = mix( 0.08, 0.10 + ( snN( vWorldPos.xz * 4.3 ) - 0.5 ) * 0.07, uSandClean );
          float wet = 1.0 - smoothstep( -0.01, wetTop, vWorldPos.y );
          td.rgb *= mix( vec3( 1.0 ), vec3( 0.80, 0.84, 0.84 ), wet * 0.75 );
          float sandW = 1.0 - smoothstep( uSandBand.x, uSandBand.y, vWorldPos.y );
          // A little noise so the sand/grass boundary is ragged, not a clean
          // elevation contour line. A named-sand profile gets a wider, smoother-grained break so the beach edge wanders.
          float edgeN = mix( sin( vWorldPos.x * 2.1 ) * sin( vWorldPos.z * 1.7 ) * 0.18,
                             ( snN( vWorldPos.xz * 2.6 ) - 0.5 ) * 0.55,
                             uSandClean );
          sandW = clamp( sandW + edgeN, 0.0, 1.0 );

          vec4 mixed = ta * zw.x + tb * zw.y + tc * zw.z;
          // the panorama's colour-blocking: a broad tint by compass direction (world/panorama.ts), so the forest side
          // reads deeper green and the pond side cooler, with no hard seam. It is a LAND tint: on a profile that owns its
          // beach colour, the sand keeps its own hue (otherwise the green sector paints the beach khaki).
          vec3 tint = mix( vPanoTint, vec3( 1.0 ), uSandClean * sandW );
          vec4 sampledDiffuseColor = mix( mixed, td, sandW );
          sampledDiffuseColor.rgb *= tint;
          // a dry place's exposed rock is red earth, not bleached stone: lay the second texture (the earth one) over
          // the rock zone only, keeping the zone's own shading and keeping the grass zone clear of it
          if ( uRedSoil > 0.001 && zw.z > 0.001 ) sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, tb.rgb, uRedSoil * zw.z );
          // A snowfield meets the Surround disc (world/Surround.tsx) at the terrain square's edge (ISLAND_GRID = 5). The two
          // surfaces light differently, so the boundary used to read as a straight line: within ~1.2 m of the edge this ground
          // takes the disc's own snow albedo (the same snowH ridges), and the line disappears.
          if ( uSmooth > 0.5 ) {
            float dEdge = min( 5.0 - abs( vWorldPos.x ), 5.0 - abs( vWorldPos.z ) );
            float tSeam = smoothstep( 0.0, 1.2, dEdge );
            vec3 cSnow = vec3( 0.62 ) * ( 1.0 + ( snowH( vWorldPos.xz ) - 0.45 ) * 0.5 );
            sampledDiffuseColor.rgb = mix( cSnow, sampledDiffuseColor.rgb, tSeam );
          }
          // and the session's light: warm ground under a sunset, blue ground under the moon
          sampledDiffuseColor.rgb *= uGradeTint;
          diffuseColor *= sampledDiffuseColor;
        }
        #endif
        `
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
        #ifdef USE_NORMALMAP_OBJECTSPACE
          normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
          #ifdef FLIP_SIDED
            normal = - normal;
          #endif
          #ifdef DOUBLE_SIDED
            normal = normal * faceDirection;
          #endif
          normal = normalize( normalMatrix * normal );
        #elif defined( USE_NORMALMAP_TANGENTSPACE )
          vec3 zw = vZone / max( vZone.x + vZone.y + vZone.z, 1e-4 );
          vec3 na = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
          vec3 nb = texture2D( normalMapB, vNormalMapUv ).xyz * 2.0 - 1.0;
          vec3 nc = texture2D( normalMapC, vNormalMapUv ).xyz * 2.0 - 1.0;
          vec3 mapN = normalize( na * zw.x + nb * zw.y + nc * zw.z );
          mapN.xy *= normalScale * mix( 1.0, 0.2, uSmooth );
          normal = normalize( tbn * mapN );
          if ( uSmooth > 0.001 ) {
            // height gradient of the snow ridges, taken in world space and brought into view space
            vec2 sp = vWorldPos.xz; float e = 0.03;
            float s0 = snowH( sp );
            vec2 sg = vec2( snowH( sp + vec2( e, 0.0 ) ) - s0, snowH( sp + vec2( 0.0, e ) ) - s0 ) / e;
            vec3 swn = normalize( ( viewMatrix * vec4( -sg.x, 0.0, -sg.y, 0.0 ) ).xyz );
            normal = normalize( normal + swn * min( length( sg ), 3.0 ) * 0.2 * uSmooth );
          }
        #elif defined( USE_BUMPMAP )
          normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
        #endif

        // The round outer edge for places with no sea (uEdge set from RealIsland). Albedo blends to the plain's own
        // albedo so the ground dissolves into the land around it; nothing is discarded any more (see uEdgeColor).
        if ( uEdge.x > 0.0 ) {
          float keepEdge = 1.0 - smoothstep( uEdge.x, uEdge.y, length( vObjXZ ) );
          diffuseColor.rgb = mix( uEdgeColor, diffuseColor.rgb, keepEdge );
        }
        `
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>`
      )
  }

  // Distinct cache key: two instances of this factory (if ever created with
  // different texture sets) must not share a compiled program.
  material.customProgramCacheKey = () => 'terrain-splat-v7'

  return material
}
