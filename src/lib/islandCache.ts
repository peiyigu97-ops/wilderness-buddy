/**
 * Module-level memo for the island's CPU-side build products.
 *
 * Why it exists. The island is built TWICE per session: once inside the descent (mounted early, drawn once
 * behind the loading screen — scenes/DescentScene.tsx) and once more when the descent hands over to the
 * arrival (scenes/SessionStage.tsx). Everything below is a pure function of the island seed (the height field
 * itself is seed-independent), so the second build recomputed exactly what the first had already produced.
 * Profiled on the RTX 4070 (diagnosis/lighting/hitch-profile.mjs) that was ~640 ms of main-thread work at the
 * 22 s seam: heightAt over the grass sites (~230 ms), the water's shore-distance bake (~170 ms), the terrain
 * mesh (~115 ms) and the tree/rock/flower placements (~120 ms). With this the second build is a lookup.
 *
 * Only DATA is cached (arrays, typed arrays, geometry that nobody mutates after build). Anything holding GPU
 * state that a component disposes on unmount (DataTexture, materials) is rebuilt from the cached data.
 * `?islandcache=0` turns it off for A/B captures.
 */
const MAX_ENTRIES = 96
const store = new Map<string, unknown>()

const params = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search)
const ENABLED = !params || params.get('islandcache') !== '0'
/** `?nocache=grass-matrices,scatter` switches off single entries by key prefix (bisecting a difference) */
const OFF_PREFIXES = (params?.get('nocache') ?? '').split(',').filter(Boolean)

export function cached<T>(key: string, make: () => T): T {
  if (!ENABLED || OFF_PREFIXES.some((p) => key.startsWith(p))) return make()
  if (store.has(key)) return store.get(key) as T
  const value = make()
  // a session only ever needs the current seed's entries; drop the oldest rather than grow for ever
  if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string)
  store.set(key, value)
  return value
}
