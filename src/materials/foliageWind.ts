import * as THREE from 'three'
import { WIND_GLSL, windUniforms } from '../lib/wind'

/**
 * Wind and volume shading for the glTF foliage (trees, shrubs, ferns, flowers).
 *
 * WIND — the same gust field as the grass and the sea (lib/wind.ts), weighted by height above the plant's
 * own root so the trunk stays planted and the top moves most: a whole-crown lean while a gust passes, a
 * slow per-plant rock, and a quick shimmer of the leaf cards in strong wind.
 *
 * VOLUME — an imported plant is a pile of flat leaf cards, and every card's normal points the same way, so
 * one key light lights the whole crown identically: the tree reads as a flat decal, with no lit side and
 * no shaded side. Foliage shaders solve this by bending each card's normal toward the crown's own outward
 * direction, so the canopy behaves like a soft volume — the sunward half catches light, the far half falls
 * into shade. That is what `canopy` here does, and it is the single biggest reason a real tree looks
 * round. On top of it, each planted instance gets a small brightness/hue variation, so a stand of trees is
 * not fifty copies of one colour.
 *
 * `sway` scales the wind per material: leaves 1, branches a fraction, trunk almost nothing.
 */
/**
 * The sun, for foliage translucency. One shared uniform object, written once a frame from RealIsland
 * (the leaves of every plant read the same sun), so Scatter calls do not have to thread it through.
 */
export const foliageLight = {
  uSunDir: { value: new THREE.Vector3(0.5, 0.62, 0.35) },
  /**
   * How far a TREE leaf is pulled from the atlas's dark olive toward fresh green, 0..1. Written once a frame
   * from RealIsland per light grade: 0 at night (the grade's blue must not be fought), most by day.
   */
  uGreen: { value: 0.65 },
  /** the colour uGreen pulls a tree leaf toward (islandProfile.ts `leafGreen`); the original fresh green */
  uGreenTarget: { value: new THREE.Color(0.3, 0.62, 0.24) },
  /** the warm glow of a backlit leaf (islandProfile.ts `backlit`); pale sage on a dry savanna */
  uBacklitCol: { value: new THREE.Color(0.95, 0.82, 0.42) },
  /** multiplied over every planted plant's albedo (islandProfile.ts `foliageTint`): a dry place's dusty cast */
  uFoliageTint: { value: new THREE.Color('#ffffff') },
  /**
   * Irradiance the sunlit ground throws back up (islandProfile.ts `bounce` x the key light's colour x the grade), written
   * once a frame from RealIsland. The image-based light is a pure sky: it has nothing below the horizon, so a face turned
   * away from the sun and down from the sky went black. This is the missing half of the light.
   */
  uBounce: { value: new THREE.Color(0, 0, 0) }
}

export interface CanopyGuide {
  /** centre of the plant in geometry space (the crown's middle) */
  centre: THREE.Vector3
  /** 0 = keep the card normals as they are, 1 = fully radial (a soft volume) */
  mix: number
}

export function applyFoliageWind(material: THREE.Material, sway: number, canopy?: CanopyGuide): void {
  const m = material as THREE.MeshStandardMaterial
  const centre = canopy?.centre.clone() ?? new THREE.Vector3()
  const mix = canopy?.mix ?? 0
  m.userData.windSway = sway
  // optional floor under the per-texel roughness (userData.roughMin, set by the caller before this call); 0 = untouched
  const roughMin = (m.userData.roughMin as number | undefined) ?? 0
  // optional snow settled on the upward faces (userData.snowCap, 0..1; only the alpine place's rocks set it)
  const snowCap = (m.userData.snowCap as number | undefined) ?? 0
  // how much a leaf's UNDERSIDE is lifted (userData.underLift; 0 = untouched). A real leaf seen from below is lighter and
  // slightly translucent, not a dark card; the tropical scans are large enough for that back to fill the frame.
  const underLift = (m.userData.underLift as number | undefined) ?? 0
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRoughMin = { value: roughMin }
    shader.uniforms.uSnowCap = { value: snowCap }
    shader.uniforms.uUnderLift = { value: underLift }
    shader.uniforms.uWindTime = windUniforms.uWindTime
    shader.uniforms.uWindBase = windUniforms.uWindBase
    shader.uniforms.uWindDir = windUniforms.uWindDir
    shader.uniforms.uSway = { value: sway }
    shader.uniforms.uCanopyCentre = { value: centre }
    shader.uniforms.uCanopyMix = { value: mix }
    shader.uniforms.uSunDirV = foliageLight.uSunDir
    shader.uniforms.uGreen = foliageLight.uGreen
    shader.uniforms.uGreenTarget = foliageLight.uGreenTarget
    shader.uniforms.uBacklitCol = foliageLight.uBacklitCol
    shader.uniforms.uFoliageTint = foliageLight.uFoliageTint
    shader.uniforms.uBounce = foliageLight.uBounce

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `uniform float uSway;
        uniform vec3 uCanopyCentre;
        uniform float uCanopyMix;
        varying vec3 vInstTint;
        varying vec3 vWPos;
        ${WIND_GLSL}
        #include <common>`
      )
      // the crown as a volume: bend the card normal toward the direction from the crown's centre
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        if ( uCanopyMix > 0.001 ) {
          vec3 rel = position - uCanopyCentre;
          vec3 radial = normalize( vec3( rel.x, rel.y * 0.55 + 0.22, rel.z ) + vec3( 1e-4 ) );
          objectNormal = normalize( mix( objectNormal, radial, uCanopyMix ) );
        }`
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        {
          float sc = max( length( modelMatrix[0].xyz ), 1e-4 );
          vec4 wp = modelMatrix * mvPosition;
          #ifdef USE_INSTANCING
            vec3 root = ( modelMatrix * ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ) ).xyz;
            // per-plant colour variation: a stand of trees is not fifty copies of one green
            vec3 io = ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
            float ih = fract( sin( dot( io.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
            vInstTint = vec3( 0.88 + 0.26 * ih, 0.94 + 0.12 * fract( ih * 7.31 ), 0.86 + 0.22 * fract( ih * 3.17 ) );
          #else
            vec3 root = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
            vInstTint = vec3( 1.0 );
          #endif
          vWPos = wp.xyz;
          vec2 ip = ( root.xz - modelMatrix[3].xz ) / sc;
          float gust = windGust( ip );
          float h = ( wp.y - root.y ) / sc;
          float w = smoothstep( 0.08, 1.5, h );
          w *= w;

          float plantHash = fract( sin( dot( ip, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
          vec2 across = vec2( -uWindDir.y, uWindDir.x );

          vec2 off = uWindDir * ( 0.006 + 0.075 * gust );
          off += ( across * sin( uWindTime * ( 0.9 + plantHash * 0.6 ) + plantHash * 6.2831 )
                 + uWindDir * sin( uWindTime * ( 0.7 + plantHash * 0.5 ) + plantHash * 9.0 ) * 0.6 )
                 * ( 0.004 + 0.022 * gust );
          off *= w * uSway;

          float fph = dot( wp.xyz, vec3( 9.1, 7.3, 8.2 ) );
          vec3 fl = vec3( sin( uWindTime * 6.0 + fph ), sin( uWindTime * 7.3 + fph * 1.3 ), sin( uWindTime * 5.1 + fph * 0.7 ) );
          fl *= 0.014 * gust * gust * uSway * smoothstep( 0.2, 1.0, h );

          wp.xyz += vec3( off.x, 0.0, off.y ) * sc + fl * sc;
          mvPosition = viewMatrix * wp;
        }
        gl_Position = projectionMatrix * mvPosition;
        `
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `varying vec3 vInstTint;
        varying vec3 vWPos;
        uniform vec3 uSunDirV;
        uniform float uGreen;
        uniform vec3 uGreenTarget;
        uniform vec3 uBacklitCol;
        uniform vec3 uFoliageTint;
        uniform float uCanopyMix;
        uniform float uRoughMin;
        uniform float uSnowCap;
        uniform float uUnderLift;
        uniform vec3 uBounce;
        #include <common>`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 wnl = inverseTransformDirection( normal, viewMatrix );
          // GROUND BOUNCE, every plant and rock: the lit ground is a second, coloured light from below. A face gets none of
          // it looking straight up, half of it standing vertical, all of it facing down (the same hemisphere weighting a
          // hemisphere light uses), as Lambert diffuse. It is what makes a shade side read as a COLOUR instead of black.
          totalEmissiveRadiance += diffuseColor.rgb * uBounce * ( ( 0.5 - 0.5 * wnl.y ) * RECIPROCAL_PI );
          // Tropical foliage only: real leaves also TRANSMIT the bright sky, so the crown's far side is a dark green,
          // never a hole in the tree. A small normal-aware term stands in for that transmission.
          if ( uUnderLift > 0.001 ) totalEmissiveRadiance += uGreenTarget * ( 0.055 + 0.115 * clamp( -wnl.y, 0.0, 1.0 ) );
        }`
      )
      // snow on whatever faces up (after the normal is final, before the lights read diffuseColor); the edge is broken by noise
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if ( uSnowCap > 0.001 ) {
          vec3 wn = inverseTransformDirection( normal, viewMatrix );
          float nz = fract( sin( dot( floor( vWPos * 14.0 ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
          float capK = smoothstep( 0.45, 0.8, wn.y + ( nz - 0.5 ) * 0.35 ) * uSnowCap;
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.82, 0.87, 0.96 ), capK );
        }`
      )
      // The glTF's metallicRoughnessTexture (the ARM map) multiplies the material's roughness FACTOR, which is 1 by default,
      // so a factor clamp is a no-op: the per-texel roughness in the map's green channel is what makes a leaf glossy.
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = max( roughnessFactor, uRoughMin );`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // the plant's own tint, plus a little warm/cool drift so a canopy is never one flat colour
        diffuseColor.rgb *= vInstTint * uFoliageTint;
        // The tree-leaf atlas is dark olive-yellow (HSV ~68deg, V 0.40) where the references' canopies are
        // fresh green. Pull it toward green, keeping its own brightness. Gated to tree leaves (the only
        // materials with a crown-normal mix above 0.8) so rocks, flowers and shrubs keep their colour.
        if ( uCanopyMix > 0.8 ) {
          float ll = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, uGreenTarget * ll * 2.4, uGreen );
        }
        // a leaf seen from below is lighter and a little translucent, not a dark card (tropical leaves only: uUnderLift)
        if ( uUnderLift > 0.001 && !gl_FrontFacing ) {
          float lu = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, uGreenTarget * lu * 2.2, 0.45 );
          diffuseColor.rgb *= 1.0 + uUnderLift * 0.35;
        }
        if ( uUnderLift > 0.001 ) {
          // the tropical scans carry a few old/red-brown leaves and near-black shadow texels; against a bright sky these
          // read as burnt cards at the crown's silhouette. Pull the darkest texels up toward the leaf green.
          float ld = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
          float darkK = ( 1.0 - smoothstep( 0.05, 0.20, ld ) ) * 0.85;
          diffuseColor.rgb = mix( diffuseColor.rgb, uGreenTarget * max( ld, 0.18 ) * 1.7, darkK );
        }
        {
          // Translucent leaves. A leaf card's normal says nothing about where the sun is, but real foliage
          // glows when the sun is behind it — that backlit halo is a big part of why a tree in sunlight
          // reads as alive. Cheap approximation: view against sun, independent of the normal.
          vec3 viewDir = normalize( cameraPosition - vWPos );
          float back = pow( max( dot( viewDir, -normalize( uSunDirV ) ), 0.0 ), 2.5 );
          float leafiness = smoothstep( 0.2, 0.6, vInstTint.g ) * 0.5 + 0.5;
          diffuseColor.rgb += uBacklitCol * back * 0.42 * leafiness * diffuseColor.g;
        }`
      )
  }
  m.customProgramCacheKey = () => 'foliage-wind-v8'
  m.needsUpdate = true
}
