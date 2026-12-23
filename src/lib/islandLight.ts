import { islandHeightAt } from '../world/islandShape'
import { islandOutline } from './islandOutline'
import { profileKey } from '../world/islandProfile'

/**
 * The time indicator's light, painted with the island's own terrain.
 *
 * The old version slid a horizontal rectangle up through the outline: cheap, but it was a lie — the
 * silhouette was traced from the real height field while the light moving inside it ignored that field
 * completely, so the fill crossed hills and bays as if they were flat. What it should look like is dawn
 * arriving: the shore lights first, the ridge last, and the edge of the light follows the ground.
 *
 * That needs two things this module provides:
 *
 * 1. A **height raster** of the island in the same 100 x 100 box as the outline path, so the painted light
 *    lands exactly on the SVG silhouette (both are sampled from `islandHeightAt`, the coast included).
 * 2. `levelFor(share)`: the height at which `share` of the LAND AREA has lit. Choosing the cut by area, not
 *    by height, keeps it an honest clock — half the time passed is half the island lit — while still letting
 *    the boundary wander along the terrain instead of being a straight scan line.
 *
 * Built once per destination (the island is seeded, so it is the same for the whole session).
 */
export interface IslandLightMap {
  res: number
  /** normalised height 0..1 per cell, -1 where it is sea (outside the coast) */
  height: Float32Array
  /** highest land cell, for colouring */
  peak: number
  /** the height level that lights `share` (0..1) of the land area */
  levelFor(share: number): number
}

const RES = 160

let cached: IslandLightMap | null = null
let cachedKey = ''

export function islandLightMap(): IslandLightMap {
  const key = profileKey() + ':' + RES
  if (cached && cachedKey === key) return cached

  const outline = islandOutline()
  const { minX, minZ, span, size, offX, offY } = outline.box
  const height = new Float32Array(RES * RES)
  const land: number[] = []

  for (let j = 0; j < RES; j++) {
    for (let i = 0; i < RES; i++) {
      // cell centre → box coords → island units (the inverse of what islandOutline() does to each point)
      const bx = ((i + 0.5) / RES) * size
      const by = ((j + 0.5) / RES) * size
      const x = minX + ((bx - offX) / size) * span
      const z = minZ + ((by - offY) / size) * span
      const h = islandHeightAt(x, z)
      const idx = j * RES + i
      if (h > 0) {
        height[idx] = h
        land.push(h)
      } else {
        height[idx] = -1
      }
    }
  }

  // A pond inside the island sits BELOW sea level (panoramaLift carves its basin), so `h > 0` alone marked it
  // as open sea and the clock showed a black hole that never filled — the island has a pond in the middle of it.
  // Flood-fill the outside: water reachable from the border is sea, water that is not is an inland pond, and a
  // pond's surface is the lowest ground there is (it catches the light first).
  const outside = new Uint8Array(RES * RES)
  const queue: number[] = []
  for (let i = 0; i < RES; i++) {
    for (const idx of [i, (RES - 1) * RES + i, i * RES, i * RES + RES - 1]) {
      if (height[idx] < 0 && !outside[idx]) { outside[idx] = 1; queue.push(idx) }
    }
  }
  while (queue.length) {
    const idx = queue.pop()!
    const i = idx % RES
    const j = (idx - i) / RES
    const nb = [
      i > 0 ? idx - 1 : -1,
      i < RES - 1 ? idx + 1 : -1,
      j > 0 ? idx - RES : -1,
      j < RES - 1 ? idx + RES : -1
    ]
    for (const n of nb) if (n >= 0 && height[n] < 0 && !outside[n]) { outside[n] = 1; queue.push(n) }
  }
  for (let idx = 0; idx < RES * RES; idx++) {
    if (height[idx] < 0 && !outside[idx]) {
      height[idx] = 0
      land.push(0)
    }
  }

  // ascending: the level that lights `share` of the land is the share-th order statistic
  land.sort((a, b) => a - b)
  const peak = land.length ? land[land.length - 1] : 1
  const levels = new Float32Array(land.length + 1)
  for (let i = 0; i < land.length; i++) levels[i] = land[i] / peak
  levels[land.length] = 1

  cached = {
    res: RES,
    height,
    peak,
    levelFor(share: number) {
      if (land.length === 0) return 1
      const s = Math.min(1, Math.max(0, share))
      // interpolate between neighbouring order statistics so the edge glides instead of stepping through cells
      const t = s * (land.length - 1)
      const i = Math.floor(t)
      const f = t - i
      const a = levels[i]
      const b = levels[Math.min(land.length, i + 1)]
      return a + (b - a) * f
    }
  }
  cachedKey = key
  return cached
}
