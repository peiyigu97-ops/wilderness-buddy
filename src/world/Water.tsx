import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { bakeShoreField } from '../lib/coastline'
import { windUniforms } from '../lib/wind'
import { cached } from '../lib/islandCache'
// Side-effect import on purpose: this module registers the <waterMaterial>
// JSX element. A default import that is never referenced gets tree-shaken away
// by esbuild, taking extend() with it (HANDOFF §140).
import '../materials/WaterMaterial'
import { heightAt, ISLAND_GRID } from './islandShape'
import { profileKey, getSurroundFloor, getWaterColors } from './islandProfile'
import { lightGradeSettings, LightGradeKey } from '../shaders/paletteTypes'

/** The sea disc. Big enough that fog + the rim fade retire it before its edge. */
const WATER_RADIUS = 26
/**
 * 4 mm above the waterline. The terrain crosses this plane transversally (it
 * has a real seabed slope now), so there is no coplanarity and therefore no
 * z-fighting — the point that matters is only that the water sits *above* the
 * flat shelf, otherwise the shelf shows through the shallows.
 */
const WATER_Y = 0.004
/** half-width of the baked shore-distance square, in world units */
const SHORE_EXTENT = 5.2
/** 320 texels over 10.4 m = 32 mm per texel: under the thinnest foam band */
const SHORE_RES = 320
const RIM_START = 21
const RIM_END = 27

/**
 * The sea's key-light shadow, as a URL hatch: `?seashadow=0` turns it off (A/B against the old look), `?seashadow=debug`
 * paints the mask instead of the water (white = shadowed). Read once — the page is reloaded for each capture anyway.
 */
let shadowMode: 'on' | 'off' | 'debug' | null = null
function seaShadowMode(): 'on' | 'off' | 'debug' {
  if (shadowMode) return shadowMode
  const v = new URLSearchParams(location.search).get('seashadow')
  shadowMode = v === '0' ? 'off' : v === 'debug' ? 'debug' : 'on'
  return shadowMode
}

/**
 * Per-grade water palette. The shallows must stay pale turquoise in every
 * grade — the water is lit by the sky, and the sky is what changes — but the
 * body colour and the foam tint follow the light. The night grade is the only
 * one where the bright turquoise would read as a light source, so it drops to
 * a moonlit teal.
 */
const WATER_LOOK: Record<LightGradeKey, { shallow: string; mid: string; deep: string; foam: string; sunPower: number }> = {
  // the owner's reference island: a vivid cyan shelf over pale sand, turquoise in the middle,
  // deep navy-blue offshore. The shallow band is the thing that reads as "clear tropical water".
  // Pale and cool, not tropical: this is the default sea (Kyoto and every place without its own palette). Ubud's lagoon now
  // owns the saturated mint/cyan, so the default has to hand over to it — a soft aqua shelf and a washed, lighter navy
  // offshore read as a temperate coast beside the tropics rather than as a second tropical island.
  day: { shallow: '#9fe4dc', mid: '#5fc7cf', deep: '#1e5a95', foam: '#ffffff', sunPower: 1.15 },
  sunset: { shallow: '#63c6b6', mid: '#33b9bd', deep: '#12458c', foam: '#fff4e6', sunPower: 1.3 },
  night: { shallow: '#2b5f70', mid: '#163f56', deep: '#081236', foam: '#9fbedb', sunPower: 0.55 }
}

export default function Water({
  grade,
  sunDir,
  shrinkRef,
  fadeRef,
  lightRef
}: {
  grade: LightGradeKey
  sunDir: THREE.Vector3
  /**
   * The uniform scale of whatever group this sea sits inside. The shader needs
   * it to undo the scale on its world-space shore lookups — see uShrink in
   * WaterMaterial for why a shrunk sea otherwise renders as a white plate.
   */
  shrinkRef?: { current: number }
  /** 0..1 opacity of the whole sea; omitted means fully shown. */
  fadeRef?: { current: number }
  /**
   * The scene's key light, for its shadow map: the sea is a hand-written
   * shader, so it does not receive three's shadows unless it samples the map
   * itself (see uShadowMap in WaterMaterial). The map is read every frame
   * because three reallocates it when the shadow-camera size changes.
   */
  lightRef?: React.RefObject<THREE.DirectionalLight | null>
}) {
  const matRef = useRef<any>(null)

  /**
   * Baked once. 288² over 9.2 m from the same heightAt the terrain mesh is
   * displaced with, so the foam sits on the actual beach; ~110 ms, on stage
   * entry, behind the scene fade.
   */
  const shoreTex = useMemo(() => {
    // The bake is ~170 ms and a pure function of heightAt, so the second sea of a session (the arrival's, after
    // the descent's) reuses the first one's half-float data. The TEXTURE is rebuilt: this component disposes it.
    const { half, size } = cached(`shore-field|${profileKey()}`, () => {
      const field = bakeShoreField(heightAt, { extent: SHORE_EXTENT, size: SHORE_RES, coastRes: 192 })
      // Half-float: filterable in core WebGL2 (unlike R32F, which needs an
      // extension), and 0.1% relative precision is far finer than the foam band.
      const h = new Uint16Array(field.size * field.size)
      for (let i = 0; i < field.data.length; i++) h[i] = THREE.DataUtils.toHalfFloat(field.data[i])
      return { half: h, size: field.size }
    })
    const tex = new THREE.DataTexture(half, size, size, THREE.RedFormat, THREE.HalfFloatType)
    tex.minFilter = THREE.LinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.needsUpdate = true
    return tex
  }, [profileKey()])

  useEffect(() => () => shoreTex.dispose(), [shoreTex])

  const look = WATER_LOOK[grade]
  // a place can have its own water (a muddy savanna waterhole, a lake); null = the sea's palette. Only the body colours
  // change — the sun/foam/horizon handling stays the same, so the water keeps its lighting.
  const pc = getWaterColors()
  const sky = lightGradeSettings[grade].sky
  const colors = useMemo(
    () => ({
      shallow: new THREE.Color(pc?.shallow ?? look.shallow),
      mid: new THREE.Color(pc?.mid ?? look.mid),
      deep: new THREE.Color(pc?.deep ?? look.deep),
      foam: new THREE.Color(pc?.foam ?? look.foam),
      // sky[0] is the horizon band, sky[1] the zenith (src/shaders/palette.ts)
      horizon: new THREE.Color(sky[0]),
      zenith: new THREE.Color(sky[1]),
      sun: new THREE.Color(lightGradeSettings[grade].keyColor)
    }),
    [look, sky, grade, pc?.shallow, pc?.mid, pc?.deep, pc?.foam]
  )

  useFrame((state) => {
    const m = matRef.current
    if (!m) return
    m.uTime = state.clock.elapsedTime
    // the island's one wind (lib/wind.ts); RealIsland advances it, this only reads it
    m.uWindTime = windUniforms.uWindTime.value
    m.uTint.set(lightGradeSettings[grade].waterTint)
    m.uWindBase = windUniforms.uWindBase.value
    m.uWindDir.copy(windUniforms.uWindDir.value)
    const shrink = shrinkRef ? shrinkRef.current : 1
    m.uShrink = shrink
    m.uFade = fadeRef ? fadeRef.current : 1
    // Fully faded out = not drawn at all. The disc is `transparent` but still writes depth, and at alpha 0 it was hiding the
    // planet's own cloud layers behind it (they vanished in one frame when the island mounted, y = 23.5).
    m.visible = m.uFade > 0.002
    // The sea disc is 26 units across against an island 3.6 across, so scaled
    // down together they read as a planet, not as a small island. Pulling the
    // rim fade in as the world shrinks leaves just a pool of water around the
    // island that dissolves into nothing at its edge. The rim is evaluated in
    // authored coordinates (the shader divides out uShrink), so these are the
    // island's own units.
    const gone = THREE.MathUtils.smoothstep(1 - shrink, 0.0, 0.6)
    m.uRimStart = THREE.MathUtils.lerp(RIM_START, 4.3, gone)
    m.uRimEnd = THREE.MathUtils.lerp(RIM_END, 6.8, gone)
    // Read the scene's own fog every frame: one source of truth for the
    // fog colour and range, and it stays correct when the light grade swaps
    // the <fog> in App.tsx.
    const fog = state.scene.fog as THREE.Fog | null
    if (fog && (fog as any).isFog) {
      m.uFogColor = fog.color
      m.uFogNear = fog.near
      m.uFogFar = fog.far
    }
    // The key light's shadow map. Read live every frame: three allocates the map lazily, and a quality change swaps the
    // whole light (`key` on the directive). Until the map exists the sea simply stays unshadowed.
    // ?seashadow=0 forces it off, ?seashadow=debug paints the mask, both for A/B screenshots.
    const light = lightRef?.current
    const mode = seaShadowMode()
    m.uShadowDebug = mode === 'debug' ? 1 : 0
    if (mode !== 'off' && light && light.castShadow && light.shadow && light.shadow.map) {
      m.uShadowMap = light.shadow.map.texture
      m.uShadowMatrix = light.shadow.matrix
      m.uShadowOn = 1
    } else {
      m.uShadowOn = 0
    }
  })

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, WATER_Y, 0]}>
      {/* with land all round (islandProfile.ts `surround`) the water is only the ponds: the terrain's own outer ring is
          dithered away at 4.15..4.9 m (TerrainSplatMaterial `uEdge`), so a disc any wider than that showed as a blue
          moat ringing the snowfield. 4.0 sits just inside the island's solid ground, so the disc ends under it. */}
      <circleGeometry args={[getSurroundFloor() === null ? WATER_RADIUS : 4.0, 192]} />
      {/* @ts-ignore */}
      <waterMaterial
        ref={matRef}
        transparent
        uShore={shoreTex}
        uShoreExtent={SHORE_EXTENT}
        uSeabedHalf={ISLAND_GRID}
        uShallow={colors.shallow}
        uMid={colors.mid}
        uDeep={colors.deep}
        uFoam={colors.foam}
        uHorizon={colors.horizon}
        uZenith={colors.zenith}
        uSunColor={colors.sun}
        uSunDir={sunDir}
        uSunPower={look.sunPower}
        uRimStart={RIM_START}
        uRimEnd={RIM_END}
      />
    </mesh>
  )
}
