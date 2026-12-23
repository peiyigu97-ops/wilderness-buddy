import { useMemo } from 'react'
import { useFrame, useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { getSurroundLook, getGradeTint, profileKey } from './islandProfile'
import { lightGradeSettings, LightGradeKey } from '../shaders/paletteTypes'
import { SNOW_GLSL } from '../materials/TerrainSplatMaterial'

/**
 * The land that surrounds the island where the island does not sit in the sea (a plain, a snowfield):
 * islandProfile.ts `surround`. A big disc with a square hole the size of the terrain mesh, flat at the profile's
 * `floor`, which is also where islandShape.ts lifts the terrain by its edge — so the two meet without a step.
 *
 * It replaces the sea, not the pond: the water disc stays (shrunk to just cover the terrain square, see Water.tsx)
 * and shows through the hole wherever the terrain dips below the waterline.
 *
 * During the descent it follows the sea's own fade (`fadeRef`, RealIsland's seaFadeRef): held at 0 until the cloud
 * deck covers the view, then faded in under the clouds, exactly as the sea is. Nothing about the handover changes.
 *
 * Why it is not just a textured plane: a photographic texture repeated over 150 m shows its repeat as stripes, and a
 * flat colour next to grass that has its own colour reads as two different worlds. So the texture is sampled at two
 * scales and multiplied (the repeat disappears), broad patches of dryness are laid over it, and its tint is the
 * profile's `color`, chosen to continue the grass and soil of the island. The fog takes it into the horizon: the disc is
 * wider than the fog's far distance (shaders/palette.ts), so its rim is never seen.
 */
const OUTER = 75
/**
 * Radius of the hole the terrain sits in. It must sit where the terrain has ALREADY reached the surround's `floor`
 * height, i.e. out at the end of its dither band (TerrainSplatMaterial `uEdge` fades 4.15 -> 4.9).
 *
 * It used to be 4.2, and that cut a bright ring right round the snowfield: inside ~4.2 the ground has not been lifted
 * to `floor` yet (islandShape.heightAt lifts over 0.75..1.25 * RADIUS), so the flat surround disc stood a few
 * centimetres ABOVE the ground at its own inner edge and caught the key light as a lit step — the ring seen in the
 * 12-09 takes, absent from the 12-05 clean plates. 4.85 keeps 0.05 of overlap with the dither so no hairline shows.
 */
const HOLE_R = 4.15
/** world units per texture repeat of the fine scale; the coarse scale is ~3.4x this */
const TILE = 1.4

function buildGeometry() {
  const shape = new THREE.Shape()
  shape.absarc(0, 0, OUTER, 0, Math.PI * 2, false)
  // A ROUND hole, not the terrain square's own shape. The terrain's outer ~0.75 m is dithered away on these places
  // (TerrainSplatMaterial `uEdge`, 4.15..4.9 m), because a square edge against an open plain or snowfield is visible as
  // a straight line. So the two circles are made to lap: the hole is cut inside the dither band, and the disc's own
  // colour continues under the last of the island's ground. 0.03 of overlap, as before, so no hairline crack.
  const h = Number(new URLSearchParams(location.search).get('hole') || HOLE_R)  // ?hole=6 widens it (A/B for the rim)
  const hole = new THREE.Path()
  hole.absarc(0, 0, h, 0, Math.PI * 2, true)
  shape.holes.push(hole)
  return new THREE.ShapeGeometry(shape, 128)
}

export default function Surround({ grade, fadeRef }: { grade: LightGradeKey; fadeRef?: { current: number } }) {
  const look = getSurroundLook()
  // hooks must run unconditionally: for a sea island this loads one texture nobody draws
  const texName = look?.tex ?? 'coast_sand_01'
  const [diff0, norm0] = useLoader(THREE.TextureLoader, [
    `/assets/polyhaven/textures/${texName}/diffuse.jpg`,
    `/assets/polyhaven/textures/${texName}/normal.jpg`
  ])
  // a snowfield gets the carved-ridge treatment (see the shader below); every other surround keeps its photographic texture
  const snowy = texName.startsWith('snow')
  const geo = useMemo(buildGeometry, [])
  const tint = useMemo(() => new THREE.Color(look?.color ?? '#ffffff'), [look?.color])
  const material = useMemo(() => {
    // clones: the terrain shares the loaded textures and sets its own repeat on them
    const diff = diff0.clone()
    const norm = norm0.clone()
    for (const t of [diff, norm]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(1 / TILE, 1 / TILE)
      t.anisotropy = 16
      t.needsUpdate = true
    }
    diff.colorSpace = THREE.SRGBColorSpace
    const m = new THREE.MeshStandardMaterial({
      map: diff,
      // a snowfield's relief is procedural (snowH below); the scan's own normal map repeated every 1.4 m moiré'd into
      // corduroy bands across the whole far field, so it is dropped there and kept for the other surrounds
      normalMap: snowy ? null : norm,
      roughness: 1,
      metalness: 0,
      // a flat snowfield at a grazing angle mirrored the sky into long horizontal streaks at sunset; matte it down
      envMapIntensity: snowy ? 0.45 : 1
    })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uSnow = { value: snowy ? 1 : 0 }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', 'varying vec3 vWp;\n#include <common>')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = ( modelMatrix * vec4( position, 1.0 ) ).xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `varying vec3 vWp;\nuniform float uSnow;\n${SNOW_GLSL}\n#include <common>`)
        // a snowfield: the same carved ridges as the island's own ground (continuing them past its edge), fading out with distance
        // so they never alias into shimmer; the cracked photo texture stays as the far, faint variation
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          if ( uSnow > 0.5 ) {
            // the fine ridges must die out close to the camera: at a grazing angle their 1/17-metre detail cannot be resolved
            // and it moiré'd into horizontal bands right out to the horizon
            float dFar = 1.0 - smoothstep( 3.0, 9.0, length( vWp.xz ) );
            vec2 sp = vWp.xz; float e = 0.03; float s0 = snowH( sp );
            vec2 sg = vec2( snowH( sp + vec2( e, 0.0 ) ) - s0, snowH( sp + vec2( 0.0, e ) ) - s0 ) / e;
            vec3 swn = normalize( ( viewMatrix * vec4( -sg.x, 0.0, -sg.y, 0.0 ) ).xyz );
            normal = normalize( normal + swn * min( length( sg ), 3.0 ) * 0.2 * dFar );
          }`
        )
        .replace(
          '#include <map_fragment>',
          `
          #ifdef USE_MAP
          if ( uSnow > 0.5 ) {
            // traced out to 14 m, because the terrain square ends at 5 m: at the seam the ridges must still be at full strength on
            // BOTH sides or the boundary shows as a line
            float dFar = 1.0 - smoothstep( 5.0, 14.0, length( vWp.xz ) );
            float sh = snowH( vWp.xz );
            // The island's own snow is a flat ~0.62 grey-white lit up by its ridges. Near the island this continues those
            // ridges; far out there is no repeating texture contribution (it moiré'd into corduroy bands), only two very broad
            // world-space waves, and the fog takes it from there.
            float broad = sin( vWp.x * 0.043 + vWp.z * 0.031 ) * 0.5 + sin( vWp.z * 0.067 - vWp.x * 0.019 + 1.7 ) * 0.5;
            float nearL = 0.62 * ( 1.0 + ( sh - 0.45 ) * 0.5 );
            float farL = 0.62 * ( 1.0 + broad * 0.05 );
            float la = mix( farL, nearL, dFar );
            // exactly the terrain's own snow albedo (TerrainSplatMaterial: CSnow), no extra tint: the seam is then invisible
            diffuseColor.rgb *= vec3( la );
          } else
          {
            // two scales multiplied: the fine grain at the tile size and a coarse pass at ~3.4x, offset, so the
            // repeat never lines up into stripes
            vec4 sa = texture2D( map, vMapUv );
            vec4 sb = texture2D( map, vMapUv * 0.29 + vec2( 0.37, 0.11 ) );
            vec3 col = sa.rgb * sb.rgb * 2.2;
            // broad patches (tens of metres) of drier / greener ground
            float n = sin( vWp.x * 0.21 + 1.0 ) * sin( vWp.z * 0.17 + 2.0 ) * 0.5 + sin( vWp.x * 0.07 + vWp.z * 0.11 ) * 0.5;
            col *= mix( vec3( 0.84, 0.9, 0.74 ), vec3( 1.14, 1.07, 0.92 ), n * 0.5 + 0.5 );
            diffuseColor.rgb *= col;
          }
          #endif
          `
        )
    }
    m.customProgramCacheKey = () => 'surround-v3'
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diff0, norm0, snowy, profileKey()])

  useFrame(() => {
    const f = fadeRef ? fadeRef.current : 1
    // fully faded out = not drawn at all (a transparent disc still writes depth and would hide the planet behind it)
    material.visible = f > 0.002
    const wantTransparent = f < 0.999
    if (material.transparent !== wantTransparent) {
      material.transparent = wantTransparent
      material.needsUpdate = true
    }
    material.opacity = f
    // the ground takes the session's light, like the terrain (shaders/palette.ts), and the profile's own tint
    material.color.set(getGradeTint(grade, lightGradeSettings[grade].terrainTint)).multiply(tint)
  })

  if (!look) return null
  return <mesh geometry={geo} material={material} rotation={[-Math.PI / 2, 0, 0]} position={[0, look.floor - 0.002, 0]} receiveShadow />
}
