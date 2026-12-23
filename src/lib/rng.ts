/**
 * Seeded randomness for the island.
 *
 * Everything that scatters on the island (trees, shrubs, rocks, flowers, grass
 * blades, dust) used to call Math.random, so every time the island was built it was
 * a DIFFERENT island. That mattered twice over:
 *
 *  - the descent and the arrival are separate stages, and the island is built once
 *    in each. With Math.random the trees, rocks and flowers visibly reshuffled at the
 *    very end of the take — a hard cut inside what is meant to be one unbroken shot
 *    (measured: mean pixel difference 33 across the seam, full frame);
 *  - "spin the map" needs a place to be repeatable, so the same place always grows the
 *    same island and a screenshot can be reproduced.
 *
 * Each consumer derives its own stream from the destination's seed and its own name,
 * so adding or reordering one species never shifts the placement of another.
 */

/** A small, fast, seedable PRNG (mulberry32). */
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 32-bit string hash (FNV-1a), so a name always maps to the same stream. */
export function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** An independent stream for (island seed, consumer name). */
export const streamFor = (seed: number, name: string) => mulberry32((seed ^ hashString(name)) >>> 0)
