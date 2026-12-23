import * as THREE from 'three'
import { fbm2D } from '../lib/noise'
import { panoramaLift } from './panorama'
import { getShape, getSurroundFloor } from './islandProfile'

/**
 * Shape of the diorama island, shared by the terrain mesh, the vegetation
 * scatter, the creature's footing and the baked water shore-distance field.
 *
 * Kept in its own module so the water can import it without importing
 * RealIsland.tsx (which imports Water — that would be a cycle).
 */
export const RADIUS = 3.6
export const SEGMENTS = 140
/** half-width of the terrain mesh: it has to run out past the waterline */
export const ISLAND_GRID = 5.0

/**
 * Terrain height. Positive on land, zero at the waterline, negative offshore.
 *
 * Three things here are load-bearing for the water, and only the first was
 * already right:
 *
 * 1. The quadratic drain. A linear drain only removed 0.054 of height across
 *    the island, so the surface did not reach sea level until r ≈ 6 — well
 *    past RADIUS (3.6) — leaving a bare apron of terrain past the vegetation.
 *    A quadratic term brings the land down to sea level around RADIUS, and
 *    because `base` still carries the fbm the contour where it crosses zero
 *    wobbles with the noise instead of being a circle.
 *
 * 2. No clamp at zero. `Math.max(0, ...)` flattened everything offshore to a
 *    plane at y = 0: the island had no seabed to be shallow over, the water
 *    plane could only meet the land along a contour it was coplanar with, and
 *    the flat shelf showed through the sea. Letting the field go negative is
 *    what gives the shallows their sand floor.
 *
 * 3. The mesh has to be big enough to contain the coast: the drain makes the
 *    crossing radius swing between ~2.5 and ~4.2, so a ±3.96 grid would slice
 *    the land off on the long side.
 */
export function islandHeightAt(x: number, z: number): number {
  const sh = getShape()
  // plain (Kyoto, and every place without a profile): exactly the original arithmetic. Otherwise the distance is
  // measured in a rotated, stretched frame, which is what turns the round island into an oblong one.
  const d = sh.plain ? Math.hypot(x, z) : Math.hypot((x * sh.cos + z * sh.sin) / sh.sx, (-x * sh.sin + z * sh.cos) / sh.sz)
  const islandMask = THREE.MathUtils.smoothstep(RADIUS, RADIUS * 0.35, d)
  const n = fbm2D(x * 0.35 + sh.nx, z * 0.35 + sh.nz, 5)
  // `relief` < 1 keeps the landform's average height but flattens its hills (a drifted snowfield, not a dome)
  const relief = sh.relief ?? 1
  const base = relief === 1 ? (n * 0.5 + 0.5) * 0.9 : (n * 0.5 + 0.5) * 0.9 * relief + (1 - relief) * 0.4
  const drain = d * d * 0.034
  // A finer octave on top of the broad landform: without it the mound reads
  // as one smooth pillow. This is what gives the surface the small undulations
  // that catch the key light in the reference dioramas.
  const fine = fbm2D(x * 1.3 + 50, z * 1.3 + 50, 3) * 0.055
  // The panorama reshapes the INTERIOR (a pond's basin, the rise behind) and is faded to zero
  // at the coast, so the shoreline the water and the foam were baked against stays put.
  const h = base * islandMask - drain + fine * islandMask + panoramaLift(x, z, RADIUS)
  if (!sh.bay) return h
  // A bay bitten out of one side (Santorini's caldera). The radius wobbles with noise so the edge is not a
  // circle, and the slope is wide so the bank shelves into the water instead of dropping off a cliff.
  const wob = 1 + 0.16 * fbm2D(x * 0.9 + 7, z * 0.9 + 3, 3)
  const q = Math.hypot(x - sh.bay.cx, z - sh.bay.cz) / (sh.bay.r * wob)
  return h - sh.bay.depth * (1 - THREE.MathUtils.smoothstep(q, 0.3, 1.1))
}

/** True when a point is above the waterline — vegetation/rocks must not spawn in the sea. */
export function isLand(x: number, z: number): boolean {
  return heightAt(x, z) > 0.012
}

/**
 * The ground: what the terrain mesh, the plants, the grass and the creature stand on.
 *
 * For an island in the sea this IS the island's height field (islandHeightAt), bit for bit. For a place whose
 * surroundings are land (a plain, a snowfield: islandProfile.ts `surround`) the island's seabed is lifted to a
 * flat `floor` beyond the coast, so the ground runs on past the island instead of dropping into water. Inside
 * 0.75 * RADIUS nothing changes (the pond's basin stays a basin); by 1.25 * RADIUS it is the flat floor, which is
 * also the height of the Surround layer that continues it past the terrain mesh's edge.
 *
 * The island's own outline (the time terrain) keeps reading islandHeightAt: a plain has no coast, but "your patch of
 * land" still needs a silhouette.
 */
export function heightAt(x: number, z: number): number {
  const h = islandHeightAt(x, z)
  const floor = getSurroundFloor()
  if (floor === null) return h
  const t = THREE.MathUtils.smoothstep(Math.hypot(x, z), RADIUS * 0.75, RADIUS * 1.25)
  return THREE.MathUtils.lerp(h, Math.max(h, floor), t)
}
