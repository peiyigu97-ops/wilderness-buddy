import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useLoader } from '@react-three/fiber'
import { Environment, useEnvironment } from '@react-three/drei'
import SkyDome from './SkyDome'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { fbm2D } from '../lib/noise'
import { streamFor } from '../lib/rng'
import { cached } from '../lib/islandCache'
import { blendAt, inOutingClearing } from './panorama'
import { profileKey, getCountScale, getGroundMix, getGroundLook, getSurroundLook, getSpecies, getGrassReach, getGrassLook, getFoliageLook, getFoliageTint, getRockTint, getGradeTint, getBounce } from './islandProfile'
import { useStore } from '../store'
import { TIERS } from '../lib/quality'
import { createTerrainSplatMaterial } from '../materials/TerrainSplatMaterial'
import { applyFoliageWind, foliageLight } from '../materials/foliageWind'
import { updateWind } from '../lib/wind'
import GrassField from './GrassField'
import Water from './Water'
import Surround from './Surround'
import Peaks from './Peaks'
import { LightGradeKey, lightGradeSettings } from '../shaders/paletteTypes'
import { RADIUS, SEGMENTS, ISLAND_GRID, heightAt, isLand } from './islandShape'

// The terrain shape lives in ./islandShape so Water.tsx can bake its shore
// distance from the very same heightAt without importing this module (which
// imports Water — a cycle). Re-exported here because the scenes and the grass
// field already reach for them at this path.
export { heightAt, isLand }

function buildGridIsland() {
  const size = ISLAND_GRID * 2
  const geo = new THREE.PlaneGeometry(size, size, SEGMENTS, SEGMENTS)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position as THREE.BufferAttribute
  const uv = geo.attributes.uv as THREE.BufferAttribute
  // UV density is tied to world size, so the ground textures keep the same
  // texel-per-metre scale they had on the old ±3.96 grid.
  const UV_SCALE = 7 * (size / (RADIUS * 2.2))
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const y = heightAt(x, z)
    pos.setY(i, y)
    // tile the real grass texture several times across the island instead of
    // stretching one repeat across the whole mesh
    uv.setXY(i, uv.getX(i) * UV_SCALE, uv.getY(i) * UV_SCALE)
  }
  geo.computeVertexNormals()
  geo.computeTangents()

  // Colour-blocked terrain zones (CLAUDE.md: "clean, color-blocked terrain"
  // like the diorama reference). Baked once per vertex from height + slope +
  // a broad low-frequency noise field, rather than per-fragment, so the
  // zones read as clean regions instead of a fine procedural scatter:
  //   x = open grass, y = mossy/shaded hollow, z = exposed rock.
  // Consumed by TerrainSplatMaterial's onBeforeCompile blend.
  const normal = geo.attributes.normal as THREE.BufferAttribute
  const zoneWeight = new Float32Array(pos.count * 3)
  const gm = getGroundMix() // per-place ground: how dry / how mossy (islandProfile.ts); the defaults change nothing
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const d = Math.hypot(x, z)
    const slope = 1 - THREE.MathUtils.clamp(normal.getY(i), 0, 1)

    const rockEdgeNoise = fbm2D(x * 0.5 - 40, z * 0.5 - 40, 3)
    // Slope thresholds have to be high: the height field is smoothly random,
    // so most of the island already sits at 0.1-0.2 slope. At the old
    // 0.1-0.34 window more than half the island came out as "exposed rock",
    // which is what turned the ground khaki. Rock should be the exception:
    // steep banks only.
    const wRockSlope = THREE.MathUtils.smoothstep(slope, 0.26, 0.62)
    const wRockEdge = THREE.MathUtils.smoothstep(d, RADIUS * 0.93, RADIUS * 1.06) * (0.3 + rockEdgeNoise * 0.25)
    const wRock = Math.min(1, Math.max(wRockSlope, Math.max(0, wRockEdge), gm.dry * (0.4 + rockEdgeNoise * 0.4)))

    // The clearing right around the origin is where the creature stands and
    // first appears — keep it clean open grass regardless of the noise mask,
    // never the mossy/dirt zone, so the arrival shot isn't a patch of dull
    // khaki underfoot.
    const clearing = THREE.MathUtils.smoothstep(d, 0.9, 1.5)
    const mossNoise = fbm2D(x * 0.8 + 77, z * 0.8 + 77, 4)
    // Capped at 0.7 so the duller moss texture never fully replaces the
    // brighter grass — it reads as a shaded undertone, not a dead patch.
    const wMoss = THREE.MathUtils.smoothstep(mossNoise, 0.08, 0.32) * (1 - wRock) * gm.moss * clearing

    const wGrass = Math.max(0, 1 - wRock - wMoss)
    const sum = wGrass + wMoss + wRock || 1
    zoneWeight[i * 3 + 0] = wGrass / sum
    zoneWeight[i * 3 + 1] = wMoss / sum
    zoneWeight[i * 3 + 2] = wRock / sum
  }
  geo.setAttribute('zoneWeight', new THREE.BufferAttribute(zoneWeight, 3))

  // The panorama's ground colour, baked per vertex (see world/panorama.ts)
  const panoTint = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const t = blendAt(pos.getX(i), pos.getZ(i)).tint
    panoTint[i * 3] = t[0]
    panoTint[i * 3 + 1] = t[1]
    panoTint[i * 3 + 2] = t[2]
  }
  geo.setAttribute('panoTint', new THREE.BufferAttribute(panoTint, 3))

  return geo
}

const HDRI_BY_GRADE: Record<LightGradeKey, string> = {
  day: '/assets/polyhaven/hdri/citrus_orchard_puresky_2k.hdr',
  sunset: '/assets/polyhaven/hdri/belfast_sunset_puresky_2k.hdr',
  night: '/assets/polyhaven/hdri/dikhololo_night_2k.hdr'
}
export const BACKGROUND_INTENSITY: Record<LightGradeKey, number> = {
  day: lightGradeSettings.day.background,
  sunset: lightGradeSettings.sunset.background,
  night: lightGradeSettings.night.background
}
// Image-based light used to sit at 1.0/0.9/0.5 and the key light at 2.4, which
// left the frame flat: the HDRI filled every shadow back up, so the scene had
// no readable cast shadows even after they were correctly enabled. Games that
// look like the reference run a hard key against a much dimmer ambient, which
// is what gives the terrain its long, readable shadows.
const ENV_INTENSITY: Record<LightGradeKey, number> = {
  day: lightGradeSettings.day.env,
  sunset: lightGradeSettings.sunset.env,
  night: lightGradeSettings.night.env
}
// Dev only: `?sun=x,y,z` swaps the DAY key light's direction for an A/B capture (same family as ?rays=0 / ?lut=0).
const SUN_OVERRIDE: [number, number, number] | null = (() => {
  try {
    const raw = new URLSearchParams(window.location.search).get('sun')
    const v = raw ? raw.split(',').map(Number) : []
    return v.length === 3 && v.every(Number.isFinite) ? (v as [number, number, number]) : null
  } catch {
    return null
  }
})()

const SUN_BY_GRADE: Record<LightGradeKey, [number, number, number]> = {
  // About 40 degrees up, from the LEFT and a little behind the island (as the arrival camera sees it). It used to sit
  // behind the camera's right shoulder ([0.55, 0.62, 0.35]): a front light, so every face the camera saw was a lit face and
  // every shadow fell away behind the thing that cast it — bright, and flat, in all four places. From the side each crown,
  // rock and tussock has a lit half and a shade half, and the trees' shadows run across the lawn toward the lens
  // (演示视频/岛形预览/光向对照-第1轮: front / side-front / side-back, same frame). Elevation kept near 40 so the lawn keeps
  // its brightness: ground irradiance depends on elevation only.
  day: SUN_OVERRIDE ?? [-0.78, 0.66, -0.12],
  // sunset sits about 17 degrees up, so shadows run several times the height of what casts them:
  // long soft shadows are half of what makes the reference diorama read as evening.
  sunset: [0.62, 0.24, -0.55],
  night: [0.3, 0.55, 0.45]
}

/**
 * Where the PAINTED sun sits in the gradient dome — deliberately NOT the key light's direction.
 *
 * The key light's angle is chosen for shadows (long, readable, across the lawn), and the dome inherited it,
 * which tied two unrelated jobs together: the sun disc and its broad cream halo land in the sky wherever the
 * shadows want the light to come from. Moving the light to improve the sky therefore cost the lawn 56 luma
 * (diagnosis/lighting, sun-direction A/B), and vice versa. The dome now gets its own vector: the halo is put
 * where the composition wants a bright patch of sky, and the light stays where the shadows read best.
 * Same idea as SHAFT_SUN in postprocessing/Effects.tsx, one decision up.
 */
export const SKY_SUN: Record<LightGradeKey, [number, number, number]> = {
  // day follows the key light: the creature's fur reads this vector too (scenes/SessionStage.tsx), and it must be lit
  // from the same side as the shadows around it
  day: SUN_BY_GRADE.day,
  sunset: [0.62, 0.24, -0.55],
  night: [0.3, 0.55, 0.45]
}

function useGroundTexture(
  name: string,
  repeat = 1
) {
  const [diff, norm, arm] = useLoader(THREE.TextureLoader, [
    `/assets/polyhaven/textures/${name}/diffuse.jpg`,
    `/assets/polyhaven/textures/${name}/normal.jpg`,
    `/assets/polyhaven/textures/${name}/arm.jpg`
  ])
  return useMemo(() => {
    ;[diff, norm, arm].forEach((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(repeat, repeat)
      t.anisotropy = 4
    })
    diff.colorSpace = THREE.SRGBColorSpace
    return { diff, norm, arm }
  }, [diff, norm, arm, repeat])
}

/**
 * Normalizes materials on an imported glTF clone so foliage reads correctly.
 *
 * Photogrammetry/foliage assets ship leaf cards as double-sided, alpha-cutout
 * planes. Two things go wrong if left alone in three.js: (1) without
 * `alphaTest` the cutout edge is either fully opaque (blocky cards) or sorts
 * badly against itself, and (2) with default FrontSide the backfaces of a
 * card are lit from behind and render near-black — which is why the first
 * scatter pass looked like dark blue spikes rather than grass. Setting
 * `alphaTest` + `DoubleSide` + no shadow casting from the cards themselves
 * fixes both without touching the asset files.
 */
function prepareProps(root: THREE.Object3D, opts: { alphaTest?: number; castShadow?: boolean } = {}) {
  const { alphaTest = 0.45, castShadow = false } = opts
  root.traverse((o: any) => {
    if (!o.isMesh) return
    o.castShadow = castShadow
    o.receiveShadow = true
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    for (const m of mats) {
      if (!m) continue
      // alpha-cutout foliage masks are typically supplied as an alphaMap or
      // baked into the diffuse alpha channel
      if (m.map || m.alphaMap) m.alphaTest = alphaTest
      m.side = THREE.DoubleSide
      if (m.map) m.map.colorSpace = THREE.SRGBColorSpace
      m.needsUpdate = true
    }
  })
  return root
}

/**
 * Scatters a loaded glTF model across the island using instancing.
 *
 * Instancing, not cloning, because a cloned mesh is one draw call per copy:
 * a believable meadow needs hundreds of tufts per species, which as clones
 * would be thousands of draw calls and a slideshow. Each mesh inside the
 * glTF becomes a single InstancedMesh whose per-instance matrix is
 * placement * that mesh's own local transform.
 *
 * Sizing is derived from the model's bounding box against a target world
 * size rather than a hand-guessed multiplier: asset libraries ship wildly
 * inconsistent units (in this set coast_rocks_01 is 59 units wide in its own
 * file while rock_07 is 0.17), so "scale 0.5" means two completely different
 * things. Measuring the box and solving for the target keeps every species
 * in the same scale language. Instances are seated by the model's own min-Y
 * so they rest on the terrain instead of floating or sinking.
 *
 * Foliage materials also get alphaTest + DoubleSide here: leaf cards ship as
 * double-sided alpha cutouts, and without those two flags the backfaces light
 * as shadow and the meadow renders as near-black spikes.
 */
function Scatter({
  url,
  count,
  targetSize,
  sizeAxis = 'height',
  sizeJitter = 0.22,
  minRadius,
  maxRadius,
  avoidFrontZ,
  avoidFrontHalfWidth = 1.6,
  castShadow = false,
  kind = 'none',
  seedUrl,
  sizeFrom
}: {
  url: string
  count: number
  /** desired world-space size of one instance */
  targetSize: number
  /** which dimension of the model should equal targetSize */
  sizeAxis?: 'height' | 'width'
  sizeJitter?: number
  minRadius: number
  maxRadius: number
  /** keep a clearing where z > avoidFrontZ and |x| < avoidFrontHalfWidth (the camera/creature approach corridor), so nothing spawns in the camera's face */
  avoidFrontZ?: number
  avoidFrontHalfWidth?: number
  castShadow?: boolean
  /**
   * Which panorama quantity decides where this species grows (world/panorama.ts): a candidate
   * spot is kept with probability equal to that quantity there, so trees crowd the forest side
   * and thin out toward the meadow and the pond, flowers fill the meadow, rocks ring the pond.
   * 'none' keeps the old behaviour (even scatter) for things that should not follow the panorama.
   */
  kind?: 'trees' | 'shrubs' | 'flowers' | 'rocks' | 'none'
  /**
   * Place the instances exactly where ANOTHER model's instances are: use that model's url as the seed.
   * This is how a `_dense` leaf companion lands on the very same trees as its base model (same spots,
   * rotations and sizes), instead of floating beside them.
   */
  seedUrl?: string
  /**
   * Take the size from ANOTHER model's bounding box. A leaf-only companion has no trunk, so its own box is
   * smaller and would be scaled up to the target; sizing from the base model keeps the two identical.
   */
  sizeFrom?: string
}) {
  const gltf = useLoader(GLTFLoader, url, (loader) => {
    // Models compressed with `gltf-transform optimize` (CLAUDE.md: "Compress
    // and optimize assets ... Meshopt") need this decoder registered before
    // load or GLTFLoader throws. Harmless no-op on models that aren't
    // Meshopt-compressed.
    loader.setMeshoptDecoder(MeshoptDecoder)
  })
  // the base model, when this one is a companion (same URL as `url` otherwise, so the cache is shared)
  const sizeGltf = useLoader(GLTFLoader, sizeFrom ?? url, (loader) => {
    loader.setMeshoptDecoder(MeshoptDecoder)
  })
  const refs = useRef<(THREE.InstancedMesh | null)[]>([])

  const model = useMemo(() => {
    const root = gltf.scene
    root.updateMatrixWorld(true)
    sizeGltf.scene.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(sizeGltf.scene)
    const size = new THREE.Vector3()
    box.getSize(size)
    const measured = sizeAxis === 'height' ? size.y : Math.max(size.x, size.z)
    const scale = measured > 1e-4 ? targetSize / measured : 1

    const parts: { geometry: THREE.BufferGeometry; material: any; local: THREE.Matrix4 }[] = []
    root.traverse((o: any) => {
      if (!o.isMesh) return
      // the crown's middle, in this mesh's own space: the anchor the leaf normals are bent toward, so a
      // tree has a lit side and a shaded side instead of every leaf card facing the same way
      o.geometry.computeBoundingBox()
      const crownCentre = new THREE.Vector3()
      o.geometry.boundingBox?.getCenter(crownCentre)
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      for (const m of mats) {
        if (!m) continue
        if (m.map) m.map.colorSpace = THREE.SRGBColorSpace
        // The tropical scans (pachira, anthurium, calathea) ship near-glossy leaf cards (low roughness): fine under a
        // soft studio HDRI, but a grazing sunset key light (intensity 5.6, same order as midday) blew a hard specular
        // highlight across almost every leaf, which is the "bleached driftwood" look at sunset/oblique — not a tint
        // problem, the leaf colour underneath is untouched. Only the tropical set's leaves get this; the other places'
        // scans do not show it (their leaf textures are already matte).
        // (Setting m.roughness was a no-op: the glTF's ARM map multiplies that factor, which is already 1, so the glossy
        // per-texel roughness survived. The floor now goes into the shader after the map is sampled: foliageWind.ts uRoughMin.
        // It also applies to calathea / anthurium, whose material names do not contain "leav".)
        if (getSpecies() === 'tropical') {
          m.userData.roughMin = 0.85
          if (m.metalness !== undefined) m.metalness = 0
          // The tropical scans' leaf albedo is dark olive (avg 69,95,34). The scene's sky fill is pink-tinted, so a shadowed
          // face sat at "dark green x pink" and read as plum/maroon. Lifting the albedo a little and pulling it green makes
          // the fill read as shade rather than a colour of its own.
          if (/leav/i.test(m.name ?? '') && m.color) {
            m.color.multiply(new THREE.Color(1.18, 1.32, 1.12))
            m.userData.underLift = 1
          } else if (m.color) {
            // the understory scans (calathea, anthurium, ferns) are shrubs with no "leaves" in the name: lift their albedo a
            // little too, or they stay near-black under the pink sky fill while the trees read green
            m.color.multiply(new THREE.Color(1.14, 1.24, 1.10))
            m.userData.underLift = 1
          }
        }
        // a dry place's boulders are warm stone, not bleached chalk
        if (kind === 'rocks' && m.color) m.color.multiply(new THREE.Color(getRockTint()))
        // an alpine place's boulders carry settled snow on every upward face
        if (kind === 'rocks' && getSpecies() === 'alpine') m.userData.snowCap = 1
        m.side = THREE.DoubleSide
        // Alpha cut-off has to follow how the asset declares its leaves. All
        // three island trees ship their leaf cards as alphaMode BLEND with
        // soft-edged alpha, and a flat 0.42 cut on those discarded most of the
        // foliage: the trees rendered as bare branch skeletons, which is what
        // read as "dead trees" in the arrival shot. A BLEND material only needs
        // the nearly-transparent border gone, so cut low; an OPAQUE/MASK card
        // is a hard-edged cutout and wants the usual mid threshold.
        if (m.map || m.alphaMap) m.alphaTest = m.transparent ? 0.08 : 0.5
        // Cutout foliage must write depth, or the depth test can never reject a leaf that is already behind
        // another leaf: a glTF BLEND material loads with depthWrite = false, so every card in a crown was shaded
        // and blended even when six other cards covered it. Measured on Kyoto at 1080p/ultra, arrival framing
        // (diagnosis/lighting/_leafprobe.mjs): 55.2 fps with the glTF default, 82.0 fps with depthWrite on —
        // the whole 12 ms of the island's cost, and turning `transparent` off without this changed nothing.
        // alphaTest already discards the near-transparent border (0.08), so nothing writes depth where the
        // texture is effectively empty; the blended edge that remains is a tenth of a pixel wide at this size.
        if (m.map || m.alphaMap) m.depthWrite = true
        // Leaf cards present mostly side-on normals, so a single key light
        // leaves them near-black. 2.6 was compensating for that with brute
        // ambient lift, which also erased the shading inside the canopy; 1.1
        // keeps the cards readable while letting the key light model them.
        // A transparent + double-sided material is drawn TWICE by three (back faces, then front faces).
        // The leaf cards are exactly that, and they are the heaviest geometry on the island, so every
        // leaf was being rasterised two times a frame (seen as two back-to-back identical draws in
        // scripts/tmp-passes.mjs). The near-transparent border is already cut by alphaTest above, so a
        // single pass looks the same and costs half.
        if (m.transparent) m.forceSinglePass = true
        // Wind (lib/wind.ts). On a tree only the leaf cards move freely; the branch and trunk
        // materials get a fraction, so the crown sways on a stiff trunk. Shrubs, ferns and
        // flowers are all soft growth.
        const leaves = /leav/i.test(m.name)
        applyFoliageWind(m, kind === 'trees' ? (leaves ? 1 : 0.2) : kind === 'flowers' ? 0.8 : 1, {
          centre: crownCentre,
          // leaves become a soft volume; a trunk keeps its own shape (it already has real curvature). A tropical crown is built
          // from few, very large leaf cards: bending them all radial flattened the whole canopy into one even green, so they
          // keep more of their own orientation and the sun models them.
          mix: kind === 'trees' ? (leaves ? (getSpecies() === 'tropical' ? 0.55 : 0.85) : 0.18) : 0.6
        })
        m.needsUpdate = true
      }
      parts.push({ geometry: o.geometry, material: o.material, local: o.matrixWorld.clone() })
    })
    return { parts, scale, minY: box.min.y }
  }, [gltf, targetSize, sizeAxis, kind])

  const islandSeed = useStore((s) => s.islandSeed)
  // how many of this kind the place has: Scatter keeps trying until it has placed `count`, so a sparse place has to
  // lower the count itself (islandProfile.ts), not just the density
  const want = kind === 'none' ? count : Math.max(0, Math.round(count * (getCountScale()[kind] ?? 1)))
  const placements = useMemo(() => cached(
    `scatter|${islandSeed}|${profileKey()}|${url}|${seedUrl ?? ''}|${want}|${minRadius}|${maxRadius}|${avoidFrontZ ?? ''}|${avoidFrontHalfWidth}|${kind}|${sizeJitter}|${model.scale}|${model.minY}`,
    () => {
    // one stream per species (keyed by its model path), so the island is the same
    // every time it is built for a given place — see lib/rng.ts
    const rand = streamFor(islandSeed, seedUrl ?? url)
    const pts: { x: number; z: number; s: number; r: number; y: number }[] = []
    let tries = 0
    while (pts.length < want && tries < want * 12) {
      tries++
      const a = rand() * Math.PI * 2
      const dist = minRadius + rand() * (maxRadius - minRadius)
      const x = Math.cos(a) * dist
      const z = Math.sin(a) * dist
      // A stretched island (islandProfile.ts shape) has panorama lift out past its own coast, which raised shoals a hand's
      // breadth under the sea that trees were planted on. Trees therefore need real ground under them; the original island
      // keeps its exact rule (Kyoto must stay bit for bit).
      if (getSpecies() === 'default') {
        if (heightAt(x, z) <= 0.01) continue
      } else {
        // a plant needs ground under its whole footprint, not just its root: a tree on the edge of a shoal puts its crown out
        // over the sea. Four more probes round the root, a trunk's width for a shrub and a crown's for a tree.
        const reach = kind === 'trees' ? 0.4 : 0.12
        const floorH = kind === 'trees' ? 0.1 : 0.03
        if (heightAt(x, z) <= floorH || heightAt(x + reach, z) <= floorH || heightAt(x - reach, z) <= floorH || heightAt(x, z + reach) <= floorH || heightAt(x, z - reach) <= floorH) continue
      }
      // keep the creature's outing clearing and the sight line to it free of tall plants
      if (kind !== 'flowers' && inOutingClearing(x, z)) continue
      if (kind !== 'none') {
        // the stream is consumed whether or not the spot is kept, so the island stays stable
        const keep = rand()
        if (keep > Math.pow(blendAt(x, z)[kind], 0.85) * 1.15) continue
      }
      if (avoidFrontZ !== undefined && z > avoidFrontZ && Math.abs(x) < avoidFrontHalfWidth) continue
      const jitter = 1 + (rand() * 2 - 1) * sizeJitter
      const s = model.scale * jitter
      const r = rand() * Math.PI * 2
      pts.push({ x, z, s, r, y: heightAt(x, z) - model.minY * s })
    }
    return pts
    }
  ), [want, minRadius, maxRadius, avoidFrontZ, avoidFrontHalfWidth, model, islandSeed, url, seedUrl, kind, sizeJitter])

  useLayoutEffect(() => {
    if (!placements.length) return
    const dummy = new THREE.Object3D()
    const m = new THREE.Matrix4()
    model.parts.forEach((part, mi) => {
      const im = refs.current[mi]
      if (!im) return
      for (let i = 0; i < placements.length; i++) {
        const p = placements[i]
        dummy.position.set(p.x, p.y, p.z)
        dummy.rotation.set(0, p.r, 0)
        dummy.scale.setScalar(p.s)
        dummy.updateMatrix()
        m.multiplyMatrices(dummy.matrix, part.local)
        im.setMatrixAt(i, m)
      }
      im.instanceMatrix.needsUpdate = true
      im.computeBoundingSphere()
    })
  }, [placements, model])

  return (
    <>
      {model.parts.map((part, mi) => (
        <instancedMesh
          key={mi}
          ref={(r) => {
            refs.current[mi] = r
          }}
          args={[part.geometry, part.material, placements.length]}
          // glTF BLEND materials (the leaf cards) are loaded with depthWrite = false, so anything drawn AFTER them
          // paints straight over them. The sea is transparent too and shares the island's origin, so which of the
          // two went first came down to a 4 mm difference in sort depth: with the camera low and deep water behind
          // a tree, the sea (alpha ~1 there) wiped the canopy and left bare branches (the trees "disappearing"
          // during the descent, p ~0.64-0.70). Tree leaves therefore draw after the sea.
          // ONLY trees: grass_medium_* and the flowers are big PATCH models whose edges hang out over the water
          // (up to 1.5 m past where they are planted); the sea painting over those is what keeps them looking
          // like they are on the shore. Drawing them after the sea made them float on it (checked: ~25 tufts).
          renderOrder={kind === 'trees' && (part.material as THREE.Material)?.transparent ? 2 : 0}
          castShadow={castShadow}
          // leaf cards must not be shadowed by their own crown: that alone costs the canopy ~17 luma
          // (diagnosis/lighting). Trunks and branches still receive.
          receiveShadow={!/leav/i.test(String((part.material as THREE.Material)?.name ?? ''))}
          frustumCulled={false}
        />
      ))}
    </>
  )
}

/** Every glTF the island scatters. One list, used by the Scatter calls' URLs and by the preload. */
const MODEL_URL = (n: string) => `/assets/polyhaven/models/${n}/${n}_1k.gltf`

/**
 * The leaf-only companions of the trees, for the tiers with `foliage` = 1. Each entry repeats its base
 * tree's Scatter numbers exactly (count, size, radii, clearings) and borrows its placement and size, so
 * the companion's leaves sit on the base tree's branches. KEEP THIS IN STEP with the tree Scatter calls
 * in RealIsland below: a number changed in one place and not the other makes leaves float.
 */
const DENSE_TREES = [
  { base: 'island_tree_01', count: 10, targetSize: 1.75, minRadius: 1.15, maxRadius: 3.15, avoidFrontZ: 0.4, avoidFrontHalfWidth: 3.0 },
  { base: 'island_tree_02', count: 7, targetSize: 1.55, minRadius: 1.2, maxRadius: 3.1, avoidFrontZ: 0.4, avoidFrontHalfWidth: 3.0 },
  { base: 'island_tree_03', count: 6, targetSize: 1.15, minRadius: 0.95, maxRadius: 2.5, avoidFrontZ: 0.4, avoidFrontHalfWidth: 3.0 },
  { base: 'jacaranda_tree', count: 5, targetSize: 2.6, sizeAxis: 'width' as const, minRadius: 1.0, maxRadius: 3.0, avoidFrontZ: -0.8, avoidFrontHalfWidth: 3.0 }
]

function DenseLeaves() {
  return (
    <>
      {DENSE_TREES.map(({ base, ...p }) => (
        <Scatter key={base} url={MODEL_URL(base + '_dense')} seedUrl={MODEL_URL(base)} sizeFrom={MODEL_URL(base)} kind="trees" {...p} />
      ))}
    </>
  )
}

export const ISLAND_MODELS = [
  'island_tree_01', 'island_tree_02', 'island_tree_03', 'jacaranda_tree',
  'shrub_01', 'shrub_02', 'fern_02',
  'rock_07', 'rock_09', 'coast_rocks_01', 'rock_moss_set_01', 'moss_01', 'sand_rocks_small_01',
  'grass_medium_01', 'grass_medium_02', 'flower_gazania', 'flower_ursinia'
].map((n) => `/assets/polyhaven/models/${n}/${n}_1k.gltf`)

const GROUND_TEXTURES = ['leafy_grass', 'sparse_grass', 'aerial_grass_rock', 'coast_sand_01'] as const

/**
 * Start loading everything the island needs, NOW, instead of when it mounts.
 *
 * Why: the island mounts partway down the descent, and its models and textures are loaded with
 * useLoader, which SUSPENDS. The scene has one Suspense boundary at the app root, so while the island
 * loaded the WHOLE canvas — the Earth, the clouds, everything — went blank (the boundary's fallback
 * is null). On a real machine that is a black flash in the middle of what must be one unbroken take;
 * screenshot scripts that wait a moment per frame had been hiding it. Calling this when the descent
 * begins means the assets are cached long before they are needed, and useLoader returns at once.
 * The arguments must match the component's own calls exactly, or the cache key differs and it loads
 * a second time.
 */
export function preloadIslandAssets(grade: LightGradeKey) {
  // the leaf companions only exist for the tiers that draw them; an integrated GPU never downloads them
  const wantsDense = TIERS[useStore.getState().quality].foliage >= 1
  const urls = wantsDense ? [...ISLAND_MODELS, ...DENSE_TREES.map((t) => MODEL_URL(t.base + '_dense'))] : ISLAND_MODELS
  for (const url of urls) {
    useLoader.preload(GLTFLoader, url, (loader: any) => {
      loader.setMeshoptDecoder(MeshoptDecoder)
    })
  }
  for (const name of GROUND_TEXTURES) {
    useLoader.preload(THREE.TextureLoader, [
      `/assets/polyhaven/textures/${name}/diffuse.jpg`,
      `/assets/polyhaven/textures/${name}/normal.jpg`,
      `/assets/polyhaven/textures/${name}/arm.jpg`
    ])
  }
  // the sky the island's <Environment> loads (drei suspends on this too)
  useEnvironment.preload({ files: HDRI_BY_GRADE[grade] })
}

const _keyCol = new THREE.Color()
const _edgeTint = new THREE.Color()
/** how much of the place's ground bounce (islandProfile.ts `bounce`) each grade has: it scales with the sun on the ground */
const BOUNCE_BY_GRADE: Record<LightGradeKey, number> = { day: 1, sunset: 0.6, night: 0.35 }

/** how far tree leaves are pulled toward fresh green per grade (see materials/foliageWind.ts); night keeps its blue */
const CANOPY_GREEN_BY_GRADE: Record<LightGradeKey, number> = { day: 0.65, sunset: 0.4, night: 0 }

/**
 * The Serengeti plant set: Poly Haven's Namaqualand scans (South African karoo scrub), slimmed by scripts/slim-models.mjs.
 * There is no acacia in the library, so the "trees" are the largest dry scrub (searsia) and quiver-tree snags.
 * Radii run out to ~4.4 because the ground does too (the island is a patch of the plain, not an island in a sea).
 */
function SavannaPlants() {
  return (
    <>
      <Scatter url={MODEL_URL('searsia_burchellii')} count={5} targetSize={2.2} sizeAxis="width" minRadius={1.6} maxRadius={4.4} avoidFrontZ={-0.8} avoidFrontHalfWidth={3.0} castShadow kind="trees" />
      <Scatter url={MODEL_URL('searsia_lucida')} count={7} targetSize={1.35} minRadius={1.3} maxRadius={4.3} avoidFrontZ={0.4} avoidFrontHalfWidth={3.0} castShadow kind="trees" />
      <Scatter url={MODEL_URL('othonna_cerarioides')} count={12} targetSize={0.8} minRadius={0.9} maxRadius={4.3} avoidFrontZ={0.4} avoidFrontHalfWidth={2.4} castShadow kind="shrubs" />
      <Scatter url={MODEL_URL('wild_rooibos_bush')} count={46} targetSize={0.5} sizeAxis="width" minRadius={0.7} maxRadius={4.4} avoidFrontZ={-0.6} avoidFrontHalfWidth={1.8} kind="shrubs" />
      <Scatter url={MODEL_URL('namaqualand_boulder_03')} count={8} targetSize={0.95} sizeAxis="width" minRadius={1.4} maxRadius={4.3} avoidFrontZ={-0.3} kind="rocks" />
      <Scatter url={MODEL_URL('namaqualand_boulder_05')} count={24} targetSize={0.5} sizeAxis="width" minRadius={0.9} maxRadius={4.4} avoidFrontZ={-0.3} kind="rocks" />
      <Scatter url={MODEL_URL('grass_medium_01')} count={90} targetSize={0.34} minRadius={1.1} maxRadius={4.4} avoidFrontZ={-1.2} avoidFrontHalfWidth={2.2} kind="flowers" />
      <Scatter url={MODEL_URL('flower_gazania')} count={60} targetSize={0.22} minRadius={1.1} maxRadius={4.2} avoidFrontZ={-1.2} avoidFrontHalfWidth={2.2} kind="flowers" />
    </>
  )
}

/**
 * The Dolomites plant set: Poly Haven's scanned fir and pine sapling (slimmed from ~7M / ~6M triangles to ~80k / ~65k
 * by scripts/slim-models.mjs), grey boulders (the same Namaqualand scans as the savanna, tinted grey), and a little dead alpine tussock. A fir is 18.9 m tall, so it is sized by
 * height. The groves lean on the sector weights (islandProfile.ts DOLOMITES): thick on the left, a few on the open front.
 */
function AlpinePlants() {
  return (
    <>
      <Scatter url={MODEL_URL('fir_tree_01')} count={4} targetSize={2.5} minRadius={1.3} maxRadius={4.3} avoidFrontZ={0.4} avoidFrontHalfWidth={3.0} castShadow kind="trees" />
      <Scatter url={MODEL_URL('fir_tree_01_b')} count={4} targetSize={2.0} minRadius={1.3} maxRadius={4.3} avoidFrontZ={0.4} avoidFrontHalfWidth={3.0} castShadow kind="trees" />
      <Scatter url={MODEL_URL('fir_tree_01_c')} count={3} targetSize={1.5} minRadius={1.3} maxRadius={4.3} avoidFrontZ={0.4} avoidFrontHalfWidth={3.0} castShadow kind="trees" />
      <Scatter url={MODEL_URL('pine_sapling_medium')} count={6} targetSize={1.25} minRadius={0.9} maxRadius={4.3} avoidFrontZ={0.4} avoidFrontHalfWidth={2.6} castShadow kind="shrubs" />
      <Scatter url={MODEL_URL('pine_sapling_medium_b')} count={6} targetSize={1.0} minRadius={0.9} maxRadius={4.3} avoidFrontZ={0.4} avoidFrontHalfWidth={2.6} castShadow kind="shrubs" />
      <Scatter url={MODEL_URL('pine_sapling_medium_c')} count={6} targetSize={0.8} minRadius={0.9} maxRadius={4.3} avoidFrontZ={0.4} avoidFrontHalfWidth={2.6} castShadow kind="shrubs" />
      <Scatter url={MODEL_URL('namaqualand_boulder_03')} count={9} targetSize={0.95} sizeAxis="width" minRadius={1.4} maxRadius={4.3} avoidFrontZ={-0.3} kind="rocks" />
      <Scatter url={MODEL_URL('namaqualand_boulder_05')} count={30} targetSize={0.5} sizeAxis="width" minRadius={0.9} maxRadius={4.4} avoidFrontZ={-0.3} kind="rocks" />
    </>
  )
}

/**
 * The Ubud plant set: Poly Haven's pachira (Malabar chestnut, planted large so its fat leaves read as a rainforest
 * canopy), calathea and anthurium (big-leaf understory), fern and a dense floor of ferns and moss. There is NO palm in the
 * library, so none is drawn (HANDOFF section 7). Everything is light (10-40k triangles each, slim-models.mjs).
 */
function TropicalPlants() {
  return (
    <>
      {/* Poly Haven ships these as a row of variants in one file (scripts/slim-models.mjs splits them out as _b, _c, ...);
          several Scatter calls, each a share of the total count, so the island shows all of them instead of one repeated tree. */}
      <Scatter url={MODEL_URL('pachira_aquatica_01')} count={5} targetSize={2.3} minRadius={1.2} maxRadius={3.2} avoidFrontZ={0.2} avoidFrontHalfWidth={2.6} castShadow kind="trees" />
      <Scatter url={MODEL_URL('pachira_aquatica_01_b')} count={4} targetSize={1.6} minRadius={1.0} maxRadius={3.1} avoidFrontZ={0.3} avoidFrontHalfWidth={2.4} castShadow kind="trees" />
      <Scatter url={MODEL_URL('pachira_aquatica_01_c')} count={5} targetSize={2.0} minRadius={1.2} maxRadius={3.2} avoidFrontZ={0.2} avoidFrontHalfWidth={2.6} castShadow kind="trees" />
      <Scatter url={MODEL_URL('pachira_aquatica_01_d')} count={4} targetSize={2.6} minRadius={1.3} maxRadius={3.1} avoidFrontZ={0.2} avoidFrontHalfWidth={2.8} castShadow kind="trees" />
      <Scatter url={MODEL_URL('island_tree_03')} count={6} targetSize={1.5} minRadius={1.0} maxRadius={3.0} avoidFrontZ={0.4} avoidFrontHalfWidth={3.0} castShadow kind="trees" />
      <Scatter url={MODEL_URL('anthurium_botany_01')} count={16} targetSize={0.75} sizeAxis="width" minRadius={0.8} maxRadius={3.2} avoidFrontZ={0.3} avoidFrontHalfWidth={2.0} castShadow kind="shrubs" />
      <Scatter url={MODEL_URL('anthurium_botany_01_b')} count={15} targetSize={0.68} sizeAxis="width" minRadius={0.8} maxRadius={3.2} avoidFrontZ={0.3} avoidFrontHalfWidth={2.0} castShadow kind="shrubs" />
      <Scatter url={MODEL_URL('anthurium_botany_01_c')} count={15} targetSize={0.6} sizeAxis="width" minRadius={0.8} maxRadius={3.2} avoidFrontZ={0.3} avoidFrontHalfWidth={2.0} castShadow kind="shrubs" />
      <Scatter url={MODEL_URL('calathea_orbifolia_01')} count={20} targetSize={0.55} sizeAxis="width" minRadius={0.7} maxRadius={3.1} avoidFrontZ={0.3} avoidFrontHalfWidth={1.8} kind="shrubs" />
      <Scatter url={MODEL_URL('calathea_orbifolia_01_b')} count={20} targetSize={0.45} sizeAxis="width" minRadius={0.7} maxRadius={3.1} avoidFrontZ={0.3} avoidFrontHalfWidth={1.8} kind="shrubs" />
      <Scatter url={MODEL_URL('calathea_orbifolia_01_c')} count={20} targetSize={0.4} sizeAxis="width" minRadius={0.7} maxRadius={3.1} avoidFrontZ={0.3} avoidFrontHalfWidth={1.8} kind="shrubs" />
      <Scatter url={MODEL_URL('fern_02')} count={120} targetSize={0.48} sizeAxis="width" minRadius={0.6} maxRadius={3.2} avoidFrontZ={-0.8} avoidFrontHalfWidth={1.6} kind="shrubs" />
      <Scatter url={MODEL_URL('shrub_02')} count={30} targetSize={0.5} sizeAxis="width" minRadius={0.7} maxRadius={3.0} avoidFrontZ={0.4} avoidFrontHalfWidth={2.2} kind="shrubs" />
      <Scatter url={MODEL_URL('moss_01')} count={50} targetSize={0.3} sizeAxis="width" minRadius={0.6} maxRadius={3.0} avoidFrontZ={-0.6} avoidFrontHalfWidth={1.6} kind="shrubs" />
      <Scatter url={MODEL_URL('rock_moss_set_01')} count={14} targetSize={0.75} sizeAxis="width" minRadius={1.2} maxRadius={3.2} avoidFrontZ={-0.3} kind="rocks" />
      <Scatter url={MODEL_URL('rock_07')} count={16} targetSize={0.28} sizeAxis="width" minRadius={0.8} maxRadius={3.3} avoidFrontZ={-0.3} kind="rocks" />
      <Scatter url={MODEL_URL('sand_rocks_small_01')} count={40} targetSize={0.3} sizeAxis="width" minRadius={RADIUS * 0.9} maxRadius={RADIUS * 1.16} />
    </>
  )
}

export default function RealIsland({
  grade = 'sunset',
  showSky = true,
  skyAmountRef,
  shrinkRef,
  seaFadeRef,
  vegetationRef
}: {
  grade?: LightGradeKey
  showSky?: boolean
  /** 0..1 brightness of the sky dome (the handover fades it with the island); omitted = full */
  skyAmountRef?: { current: number }
  /** Uniform scale of the group this island is mounted in — see Water's uShrink. */
  shrinkRef?: { current: number }
  /** Opacity of the sea, 0..1 (see Water). */
  seaFadeRef?: { current: number }
  /** Receives the group that holds every instanced plant, so a caller can hide them together. */
  vegetationRef?: React.Ref<THREE.Group>
}) {
  const quality = useStore((s) => s.quality)
  // the key light, so the sea can sample its shadow map (Water does not receive three's shadows on its own — see uShadowMap)
  const keyLightRef = useRef<THREE.DirectionalLight>(null)
  const look = getGroundLook() // the place's ground (islandProfile.ts); null = the original green island
  const grass = useGroundTexture(look?.tex.a ?? 'leafy_grass', look?.repeatA ?? 18)
  const moss = useGroundTexture(look?.tex.b ?? 'sparse_grass', 20)
  const rocky = useGroundTexture(look?.tex.c ?? 'aerial_grass_rock', 12)
  const sand = useGroundTexture(look?.tex.sand ?? 'coast_sand_01', 14)
  // the same mesh the descent's own island already built (lib/islandCache.ts): the height field is seed-independent
  // (the height field now depends on the place's island profile, so the key and the memo both carry it)
  const geo = useMemo(() => cached(`terrain-grid|${profileKey()}`, buildGridIsland), [profileKey()])
  const terrainMat = useMemo(
    () =>
      createTerrainSplatMaterial({
        mapA: grass.diff,
        normA: grass.norm,
        armA: grass.arm,
        mapB: moss.diff,
        normB: moss.norm,
        mapC: rocky.diff,
        normC: rocky.norm,
        mapSand: sand.diff,
        normSand: sand.norm,
        look
      }),
    [grass, moss, rocky, sand, look]
  )

  // The terrain mesh is a 10 x 10 square whose seabed runs out under the water. The
  // sea normally hides its straight edge; when the descent holds the sea transparent
  // (seaFadeRef), that edge would show as a pale rectangular plate on top of the
  // planet. So the terrain fades with the sea. Transparent materials sort and write
  // depth differently, so it is switched on only while actually fading.
  // The land around the island (world/Surround.tsx) and the far mountains (world/Peaks.tsx) belong to the place, not to the
  // island: they follow the sea's fade during the descent, and they must ALSO leave as the island shrinks toward the region
  // card in the handover — otherwise a 75 m snowfield disc shrinks with it and reads as a bevelled plate under the card.
  const landFade = useRef(1)

  useFrame((state) => {
    // one wind for the grass, the foliage and the sea; any number of calls in a frame is fine
    updateWind(state.clock.elapsedTime)
    // the ground takes the session's light (warm at sunset, blue at night): see shaders/palette.ts
    // the one sun every leaf uses for its backlit glow
    foliageLight.uSunDir.value.set(...SUN_BY_GRADE[grade]).normalize()
    foliageLight.uGreen.value = CANOPY_GREEN_BY_GRADE[grade]
    // the ground's bounce light: the ground's colour, lit by this grade's sun
    const bounce = getBounce()
    foliageLight.uBounce.value.set(bounce.color).multiply(_keyCol.set(lightGradeSettings[grade].keyColor)).multiplyScalar(bounce.k * BOUNCE_BY_GRADE[grade])
    // the place's own foliage colour (islandProfile.ts `foliage`): a dry savanna's scrub is dusty grey-green, not fresh
    const fol = getFoliageLook()
    foliageLight.uFoliageTint.value.set(getFoliageTint())
    if (fol) {
      foliageLight.uGreenTarget.value.set(fol.green)
      foliageLight.uBacklitCol.value.set(fol.backlit)
    }
    const gradeTint = (terrainMat as THREE.MeshStandardMaterial).userData.uGradeTint as { value: THREE.Color } | undefined
    if (gradeTint) gradeTint.value.set(getGradeTint(grade, lightGradeSettings[grade].terrainTint))
    // A place with no sea (islandProfile `surround`: plain, snowfield) has nothing to hide the terrain square's straight
    // edges, so the ground's outer ring is cut to a soft circle here (TerrainSplatMaterial `uEdge`, world/Surround's hole).
    // Sea places keep their square: the sea covers it.
    const edge = (terrainMat as THREE.MeshStandardMaterial).userData.uEdge as { value: THREE.Vector2 } | undefined
    const edgeColor = (terrainMat as THREE.MeshStandardMaterial).userData.uEdgeColor as { value: THREE.Color } | undefined
    const surroundLook = getSurroundLook()
    if (edge) {
      // ?edge=0 turns the round cut off (A/B against the square terrain, same hatch idea as ?rays=0 / ?seashadow=0)
      const off = new URLSearchParams(location.search).get('edge') === '0'
      if (surroundLook && !off) edge.value.set(4.15, 4.9)
      else edge.value.set(0, 0)
      // the band fades to the plain's own albedo, so nothing shows between the island and the ground around it
      if (edgeColor) {
        edgeColor.value.copy(gradeTint ? gradeTint.value : new THREE.Color('#ffffff'))
        if (surroundLook) {
          edgeColor.value.multiply(_edgeTint.set(surroundLook.color))
          // a snowfield's surround draws at ~0.62 of its tint (world/Surround.tsx snow path), so the band must land there
          if (surroundLook.tex.startsWith('snow')) edgeColor.value.multiplyScalar(0.62)
        }
      }
      // DEV ONLY: capture scripts read this to prove the cut reached the shader
      if (import.meta.env.DEV) (window as any).__terrainEdge = [edge.value.x, edge.value.y, surroundLook ? 1 : 0]
    }
    // the land fades with the sea during the descent, and with the island's own shrink in the handover
    const fSea = seaFadeRef ? seaFadeRef.current : 1
    const shrink = 1 - (shrinkRef ? shrinkRef.current : 1)
    const k = Math.max(0, Math.min(1, (shrink - 0.12) / 0.5))
    landFade.current = fSea * (1 - k * k * (3 - 2 * k))
    if (!seaFadeRef) return
    const f = seaFadeRef.current
    const m = terrainMat as THREE.MeshStandardMaterial
    const fading = f < 0.999
    if (m.transparent !== fading) {
      m.transparent = fading
      // depth is written even while fading: with it off, the sea (drawn after) covered the whole island until the
      // switch to opaque, and the terrain then appeared in one frame (frame diff 3 -> 13 at y = 12.5)
      m.depthWrite = true
      m.needsUpdate = true
    }
    m.opacity = f
    m.visible = f > 0.002   // same reason as the sea: at opacity 0 it must not write depth over the planet behind it
  })

  return (
    <group>
      <Environment
        files={HDRI_BY_GRADE[grade]}
        // The HDRI is the IMAGE-BASED LIGHT now, not the visible sky: `background` stays off and a designed
        // gradient dome (world/SkyDome.tsx, from the palette's own `sky` colours) is drawn instead. The
        // photographic sunset HDRI is a magenta sky, and behind the descent it turned the whole frame into one
        // flat mauve wash; the dome gives the pastel-to-blue gradient the references have, and it moves with
        // the grade. Lighting is unaffected: environmentIntensity still applies with no background.
        background={false}
        backgroundIntensity={BACKGROUND_INTENSITY[grade]}
        environmentIntensity={ENV_INTENSITY[grade]}
        backgroundRotation={[0, Math.PI * 1.1, 0]}
        environmentRotation={[0, Math.PI * 1.1, 0]}
      />

      {/* No separate sand disc: the beach is blended into the terrain shader
          by world height (see TerrainSplatMaterial's sandW), so it follows the
          real irregular waterline instead of being a perfect circle that
          either pokes out of the hillside or leaves a bare band where its
          circle falls short of the shore. */}

      {/* the grass-covered island mound: three real PBR texture sets
          (open grass / mossy hollow / exposed rock) splatted by a per-vertex
          zone weight baked in buildGridIsland, see TerrainSplatMaterial */}
      <mesh geometry={geo} material={terrainMat} receiveShadow castShadow />

      {/* Water: a large disc whose shallows/foam are driven by a baked
          shore-distance field sampled from the same heightAt the terrain uses,
          so the foam sits on the real irregular beach rather than on a circle. */}
      {/* the sky the camera sees: only where this island's own sky is wanted (not behind the desk) */}
      {showSky && (
        <SkyDome grade={grade} sunDir={new THREE.Vector3(...SKY_SUN[grade]).normalize()} amountRef={skyAmountRef} />
      )}

      {/* normalized: the water's sky reflection raises dot(R, uSunDir) to the 1400th power, so a vector longer than 1
          (the day one is 1.0288 as written) turns into 1e17 and overflows the HDR buffer as Inf — the whole sunward
          half of the sea came back as clipped white with a starry black disc inside it. Every other consumer of
          SUN_BY_GRADE already normalizes (foliage, sky, creature); this one did not. */}
      <Water grade={grade} sunDir={new THREE.Vector3(...SUN_BY_GRADE[grade]).normalize()} shrinkRef={shrinkRef} fadeRef={seaFadeRef} lightRef={keyLightRef} />
      {/* where the island does not sit in the sea, land continues out from it (islandProfile.ts `surround`); null for a sea island */}
      <Surround grade={grade} fadeRef={landFade} />
      {/* and where the place has mountains (islandProfile.ts `peaks`), the ring of massifs behind the plain */}
      <Peaks grade={grade} fadeRef={landFade} />

      <group ref={vegetationRef}>
      {/* Canopy: three tree species, now planted from near the clearing
          outward (minRadius dropped from 1.8) instead of a single outer ring
          — HANDOFF §5.2 "树只围了一圈，中间是空的". island_tree_03 is planted
          smaller and denser further in to read as younger undergrowth trees,
          giving the canopy a near/far height gradient instead of one uniform
          ring of identical trunks. */}
      {/* Heights are deliberately capped relative to the island (radius 3.6):
          at the old 2.6/2.0/1.5 the canopy closed over the camera, which sits
          only 1.5-2 m up, so the whole destination read as the inside of a dark
          forest instead of the miniature diorama the reference shows. Keeping
          the trees under roughly half the island radius leaves sky above the
          ridge, water at the rim and a readable silhouette. castShadow was
          never set before, which is why the ground had no tree shadows at all
          and the light looked flat. */}
      {/* the plant set belongs to the climate (islandProfile.ts `species`): the savanna draws its own, everything
          else draws the original temperate island below, untouched */}
      {getSpecies() === 'savanna' ? <SavannaPlants /> : getSpecies() === 'alpine' ? <AlpinePlants /> : getSpecies() === 'tropical' ? <TropicalPlants /> : (<>
      <Scatter url="/assets/polyhaven/models/island_tree_01/island_tree_01_1k.gltf" count={10} targetSize={1.75} minRadius={1.15} maxRadius={3.15} avoidFrontZ={0.4} avoidFrontHalfWidth={3.0} castShadow kind="trees" />
      <Scatter url="/assets/polyhaven/models/island_tree_02/island_tree_02_1k.gltf" count={7} targetSize={1.55} minRadius={1.2} maxRadius={3.1} avoidFrontZ={0.4} avoidFrontHalfWidth={3.0} castShadow kind="trees" />
      <Scatter url="/assets/polyhaven/models/island_tree_03/island_tree_03_1k.gltf" count={6} targetSize={1.15} minRadius={0.95} maxRadius={2.5} avoidFrontZ={0.4} avoidFrontHalfWidth={3.0} castShadow kind="trees" />
      {/* Extra leaves for the high tiers (scripts/slim-models.mjs DENSE): a leaf-only companion of each
          tree, planted on the SAME spots (seedUrl) at the SAME size (sizeFrom), and never cast into the
          shadow map, so it costs the 4070 some vertex work and the shadow pass nothing. */}
      {TIERS[quality].foliage >= 1 && <DenseLeaves />}
      {/* Dense-canopy tree (Poly Haven jacaranda_tree): a wide umbrella crown close to the ground, so it
          fills the gaps the sparse island trees leave and its crown stays inside the arrival frame.
          Sized by WIDTH: it is as wide as it is tall, and a height target would make it tower. Its crown is
          wide and low, so unlike the other trees it must not stand near the creature: the keep-out starts at
          z = -0.8 (not 0.4) and is 3 wide, so a crown (radius ~1.3) can never reach the creature's arrival
          spot (0, 1.1) or the right-hand spot it steps to (x 1.2). Otherwise leaves hang over its head. */}
      <Scatter url="/assets/polyhaven/models/jacaranda_tree/jacaranda_tree_1k.gltf" count={5} targetSize={2.6} sizeAxis="width" minRadius={1.0} maxRadius={3.0} avoidFrontZ={-0.8} avoidFrontHalfWidth={3.0} castShadow kind="trees" />

      {/* Understory: shrubs + ferns fill the gap between the canopy and the
          grass so the forest has a visible mid layer instead of trunks
          rising straight out of a lawn — HANDOFF §5.2 "林下没有层次". */}
      <Scatter url="/assets/polyhaven/models/shrub_01/shrub_01_1k.gltf" count={38} targetSize={0.55} sizeAxis="width" minRadius={1.0} maxRadius={3.2} avoidFrontZ={0.4} avoidFrontHalfWidth={2.6} kind="shrubs" />
      <Scatter url="/assets/polyhaven/models/shrub_02/shrub_02_1k.gltf" count={34} targetSize={0.5} sizeAxis="width" minRadius={0.65} maxRadius={2.9} avoidFrontZ={0.4} avoidFrontHalfWidth={2.4} kind="shrubs" />
      {/* fern_02's own model is a low, wide-spreading clump (bbox roughly
          2 wide x 0.43 tall) — sizing by height blows its spread up to ~1.5
          units, about half the island's radius. Size by width instead. */}
      <Scatter url="/assets/polyhaven/models/fern_02/fern_02_1k.gltf" count={70} targetSize={0.38} sizeAxis="width" minRadius={0.6} maxRadius={2.8} avoidFrontZ={-0.8} avoidFrontHalfWidth={1.8} kind="shrubs" />

      {/* Rocks + moss clutter, broken into several species so no single
          silhouette repeats across the island. */}
      <Scatter url="/assets/polyhaven/models/rock_07/rock_07_1k.gltf" count={26} targetSize={0.28} sizeAxis="width" minRadius={0.8} maxRadius={3.3} avoidFrontZ={-0.3} kind="rocks" />
      <Scatter url="/assets/polyhaven/models/rock_09/rock_09_1k.gltf" count={20} targetSize={0.32} sizeAxis="width" minRadius={0.7} maxRadius={3.2} avoidFrontZ={-0.3} kind="rocks" />
      <Scatter url="/assets/polyhaven/models/coast_rocks_01/coast_rocks_01_1k.gltf" count={11} targetSize={0.9} sizeAxis="width" minRadius={2.6} maxRadius={3.4} kind="rocks" />
      <Scatter url="/assets/polyhaven/models/rock_moss_set_01/rock_moss_set_01_1k.gltf" count={18} targetSize={0.75} sizeAxis="width" minRadius={1.2} maxRadius={3.2} avoidFrontZ={-0.3} kind="rocks" />
      <Scatter url="/assets/polyhaven/models/moss_01/moss_01_1k.gltf" count={40} targetSize={0.3} sizeAxis="width" minRadius={0.6} maxRadius={3.0} avoidFrontZ={-0.6} avoidFrontHalfWidth={1.6} kind="shrubs" />
      {/* small stones scattered on the sand ring itself, just past the grass
          radius, so the beach isn't a bare flat texture */}
      <Scatter url="/assets/polyhaven/models/sand_rocks_small_01/sand_rocks_small_01_1k.gltf" count={22} targetSize={0.3} sizeAxis="width" minRadius={RADIUS * 0.93} maxRadius={RADIUS * 1.18} />

      <Scatter url="/assets/polyhaven/models/grass_medium_01/grass_medium_01_1k.gltf" count={120} targetSize={0.34} minRadius={1.1} maxRadius={3.3} avoidFrontZ={-1.2} avoidFrontHalfWidth={2.2} kind="flowers" />
      <Scatter url="/assets/polyhaven/models/grass_medium_02/grass_medium_02_1k.gltf" count={100} targetSize={0.30} minRadius={1.1} maxRadius={3.3} avoidFrontZ={-1.2} avoidFrontHalfWidth={2.2} kind="flowers" />
      {/* added variety pass: flowering ground cover, so the island doesn't
          read as "one tree species repeated" at a glance — CLAUDE.md asks
          for "dense instanced vegetation with variation". */}
      <Scatter url="/assets/polyhaven/models/flower_gazania/flower_gazania_1k.gltf" count={140} targetSize={0.22} minRadius={1.1} maxRadius={3.1} avoidFrontZ={-1.2} avoidFrontHalfWidth={2.2} kind="flowers" />
      <Scatter url="/assets/polyhaven/models/flower_ursinia/flower_ursinia_1k.gltf" count={120} targetSize={0.2} minRadius={1.1} maxRadius={3.1} avoidFrontZ={-1.2} avoidFrontHalfWidth={2.2} kind="flowers" />
      </>)}

      {/* Ground cover uses the creature's own fur-strand shading language
          (wrap lighting + Fresnel rim + blue-to-green shadow gradient) rather
          than photogrammetry grass, so the meadow and the creature read as one
          material world — CLAUDE.md's "shared material language". */}
      {/* Tapered instanced blades with geometry-level taper + curl, shaded with
          the creature's wrap/fresnel language — CLAUDE.md's "shared material
          language". Re-enabled 2026-11-22 after the blade geometry rewrite. */}
      <GrassField
        radius={RADIUS * 1.02 * getGrassReach()}
        count={Math.round(30000 * getGrassReach() ** 2 * (getGrassLook()?.density ?? 1))}
        heightAt={heightAt}
        lightDir={new THREE.Vector3(...SUN_BY_GRADE[grade])}
        lightColor={grade === 'sunset' ? '#ffb07a' : grade === 'night' ? '#7fa0ff' : '#fff3d6'}
        ambient={grade === 'night' ? '#1f2a66' : '#5b5aa8'}
        dim={grade === 'night' ? getGrassLook()?.nightDim ?? 1 : 1}
      />

      </group>

      <directionalLight
        ref={keyLightRef}
        // a new shadow-map size only takes effect on a NEW light: three allocates the map once
        key={`key-light-${TIERS[quality].shadowMap}`}
        position={SUN_BY_GRADE[grade].map((v) => v * 6) as unknown as [number, number, number]}
        intensity={lightGradeSettings[grade].keyIntensity}
        color={lightGradeSettings[grade].keyColor}
        // The shadow pass is the single most expensive thing on the island on an integrated GPU
        // (about 18 ms of a 62 ms frame at 720p), so the lowest tier drops it (lib/quality.ts TIERS).
        castShadow={TIERS[quality].shadowMap > 0}
        shadow-mapSize={[TIERS[quality].shadowMap || 1024, TIERS[quality].shadowMap || 1024]}
        // The island is radius 3.6 and the canopy now reaches ~1.8 high; the
        // old +-5 box clipped the far side of the island and left that half
        // without any cast shadow at all.
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-camera-near={0.5}
        shadow-camera-far={24}
        // Foliage is alpha-cut cards: without a little normal bias the cards
        // self-shadow into moiré, and without a small constant bias the
        // trunks get acne on their own lit faces.
        shadow-bias={-0.0006}
        shadow-normalBias={0.02}
      />
    </group>
  )
}
