import * as THREE from 'three'
import { getProfileSectors } from './islandProfile'

/**
 * The panorama: what is in each DIRECTION from where the creature stands.
 *
 * Seen from its standing spot the island used to be the same in every direction — a ring of
 * grass, then water — so turning your head showed nothing new. The product is for Vision Pro, a
 * panoramic world, so the island needs a composition: a different thing off to each side. This
 * module is that composition, as data and pure functions, so the terrain, the vegetation and the
 * ground colour all agree on it from one source.
 *
 * Bearings are compass-style about the +Y axis, measured at the creature's standing spot: 0 is
 * straight ahead of the camera (away from the lens, -Z), 90 is to the user's RIGHT (+X), 180 is
 * behind the user, 270 is to the LEFT (-X). "Left has trees, right has water" is therefore
 * `left` = forest and `right` = pond, which is exactly how the brief put it.
 *
 * It is a composition of SECTORS with smooth blends between them (a von-Mises-like bump per
 * sector), not four hard wedges: the seams must not read as seams.
 */

export type SectorId = 'meadow' | 'forest' | 'pond' | 'rise'

export interface Sector {
  id: SectorId
  /** centre bearing, degrees (0 = ahead, 90 = right, 270 = left) */
  bearing: number
  /** how wide it is (half-width at which its influence has fallen to ~1/e), degrees */
  spread: number
  /** terrain: height added at full influence, in world units (negative = a hollow that can hold water) */
  lift: number
  /** how much of this sector's area is covered in trees, 0..1 */
  trees: number
  /** how much is shrub / understorey */
  shrubs: number
  /** how much is open flowering meadow */
  flowers: number
  /** how much is rock */
  rocks: number
  /** ground tint multiplier (r,g,b) at full influence: the colour-blocking */
  tint: [number, number, number]
  /**
   * A local hollow, for ponds. `lift` is a broad, sector-wide change in level; a pond needs a
   * basin that is deep enough to go below the waterline and has a bank around it. It sits `r`
   * units from the standing spot along the sector's bearing, `radius` wide (1 sigma), `depth` deep.
   */
  basin?: { r: number; radius: number; depth: number }
}

/**
 * The default composition, tuned for a diorama seen from the creature's spot:
 *
 *   ahead (0)     open meadow with a gentle rise far off — the opening shot, kept as it was
 *   right (90)    a pond: a basin deep enough to hold water, stones at its rim
 *   behind (180)  a wooded rise — the dense canopy that frames the back of the panorama
 *   left (270)    forest: trees, shrubs and ferns close in on that side
 */
export const SECTORS: Sector[] = [
  { id: 'meadow', bearing: 0, spread: 62, lift: 0.0, trees: 0.12, shrubs: 0.25, flowers: 1.0, rocks: 0.15, tint: [1.0, 1.0, 1.0] },
  { id: 'pond', bearing: 95, spread: 52, lift: -0.12, trees: 0.04, shrubs: 0.35, flowers: 0.4, rocks: 0.9, tint: [0.88, 1.0, 1.05], basin: { r: 1.6, radius: 0.95, depth: 0.8 } },
  { id: 'rise', bearing: 185, spread: 58, lift: 0.5, trees: 0.7, shrubs: 0.5, flowers: 0.15, rocks: 0.55, tint: [0.92, 0.96, 0.9] },
  { id: 'forest', bearing: 275, spread: 56, lift: 0.1, trees: 1.0, shrubs: 1.0, flowers: 0.2, rocks: 0.3, tint: [0.8, 0.92, 0.78] }
]

const RAD = Math.PI / 180

/**
 * The point the panorama is composed AROUND: where the user stands on an outing
 * (lib/cameraConstants.ts OUTING_SPOT). "Left is forest, right is a pond" means left and right of
 * the person looking out from here, so every bearing below is measured from this point.
 */
export const HUB = { x: -0.2, z: 0.0 }

/** Signed shortest difference between two bearings, in degrees (-180..180). */
const dAngle = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180

/** Influence of one sector at a bearing: 1 at its centre, falling smoothly with angular distance. */
export function influence(s: Sector, bearingDeg: number): number {
  const d = dAngle(bearingDeg, s.bearing) / s.spread
  return Math.exp(-d * d * 1.2)
}

/** Bearing (compass degrees) of a point relative to a centre, with 0 = -Z (ahead of the camera). */
export function bearingOf(x: number, z: number, cx = HUB.x, cz = HUB.z): number {
  return ((Math.atan2(x - cx, -(z - cz)) / RAD) + 360) % 360
}

export interface Blend {
  /** normalised weight of each sector at this point (sums to 1) */
  w: Record<SectorId, number>
  trees: number
  shrubs: number
  flowers: number
  rocks: number
  lift: number
  tint: [number, number, number]
}

/**
 * The composition at a point: how much of each sector it belongs to, and the blended
 * quantities that follow. Points near the centre (where the creature stands) belong to no
 * direction in particular, so the blend is faded to neutral inside `CLEARING` — the standing
 * spot stays the clean open lawn the opening shot needs.
 */
export const CLEARING = 1.1

/**
 * Where the creature stands on an outing, and the sight line from the user to it. Nothing tall
 * grows there: the first full capture of an outing showed the creature reduced to a pink smudge
 * behind a shrub in the very direction the user is looking.
 */
export const OUTING_CREATURE = { x: HUB.x, z: HUB.z - 1.5 }

const distToSegment = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax, dz = bz - az
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz))
}

/** True inside the creature's clearing or on the line of sight to it. Used to keep tall plants out. */
export function inOutingClearing(x: number, z: number): boolean {
  if (Math.hypot(x - OUTING_CREATURE.x, z - OUTING_CREATURE.z) < 0.85) return true
  return distToSegment(x, z, HUB.x, HUB.z, OUTING_CREATURE.x, OUTING_CREATURE.z) < 0.42
}

export function blendAt(x: number, z: number, cx = HUB.x, cz = HUB.z): Blend {
  const b = bearingOf(x, z, cx, cz)
  const r = Math.hypot(x - cx, z - cz)
  // how directional this place is: nothing at the centre, full from about 2 units out
  const dir = THREE.MathUtils.smoothstep(r, CLEARING * 0.6, CLEARING + 1.2)

  // the composition belongs to the place (islandProfile.ts); null means the default one above
  const secs = getProfileSectors() ?? SECTORS
  const raw = secs.map((s) => influence(s, b))
  const sum = raw.reduce((a, v) => a + v, 0) || 1
  const w = {} as Record<SectorId, number>
  let trees = 0, shrubs = 0, flowers = 0, rocks = 0, lift = 0
  const tint: [number, number, number] = [0, 0, 0]
  secs.forEach((s, i) => {
    const wi = raw[i] / sum
    w[s.id] = wi
    trees += wi * s.trees
    shrubs += wi * s.shrubs
    flowers += wi * s.flowers
    rocks += wi * s.rocks
    lift += wi * s.lift
    tint[0] += wi * s.tint[0]
    tint[1] += wi * s.tint[1]
    tint[2] += wi * s.tint[2]
  })
  // toward the centre everything relaxes to the open lawn
  const lawn = { trees: 0.1, shrubs: 0.2, flowers: 0.8, rocks: 0.1, lift: 0 }
  return {
    w,
    trees: THREE.MathUtils.lerp(lawn.trees, trees, dir),
    shrubs: THREE.MathUtils.lerp(lawn.shrubs, shrubs, dir),
    flowers: THREE.MathUtils.lerp(lawn.flowers, flowers, dir),
    rocks: THREE.MathUtils.lerp(lawn.rocks, rocks, dir),
    lift: THREE.MathUtils.lerp(lawn.lift, lift, dir),
    tint: [THREE.MathUtils.lerp(1, tint[0], dir), THREE.MathUtils.lerp(1, tint[1], dir), THREE.MathUtils.lerp(1, tint[2], dir)]
  }
}

/**
 * Height the panorama adds to the base landform at a point. Applied only over the land and
 * faded out toward the coast, so it reshapes the interior (a hollow for the pond, a rise
 * behind) without moving the shoreline the water and the foam were baked against.
 */
export function panoramaLift(x: number, z: number, radius: number): number {
  const d = Math.hypot(x, z)
  const interior = 1 - THREE.MathUtils.smoothstep(d, radius * 0.55, radius * 0.98)
  let h = blendAt(x, z).lift
  // local basins (ponds): a gaussian dip. It is NOT weighted by the sector blend, so it is a
  // proper bowl with a bank rather than a broad dent.
  for (const s of getProfileSectors() ?? SECTORS) {
    if (!s.basin) continue
    const a = s.bearing * RAD
    const bx = HUB.x + Math.sin(a) * s.basin.r
    const bz = HUB.z - Math.cos(a) * s.basin.r
    const q = Math.hypot(x - bx, z - bz) / s.basin.radius
    h -= s.basin.depth * Math.exp(-q * q)
  }
  return h * interior
}

/** World position of a sector's basin centre, or null. Lets other code put reeds, stones or a label there. */
export function basinCentre(id: SectorId): { x: number; z: number } | null {
  const s = (getProfileSectors() ?? SECTORS).find((q) => q.id === id)
  if (!s || !s.basin) return null
  const a = s.bearing * RAD
  return { x: HUB.x + Math.sin(a) * s.basin.r, z: HUB.z - Math.cos(a) * s.basin.r }
}
