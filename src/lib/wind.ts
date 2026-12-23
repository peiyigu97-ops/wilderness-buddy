import * as THREE from 'three'

/**
 * One wind for the whole island: the grass, the leaves and the sea all read it, so a gust that bends the
 * meadow is the same gust that ruffles the water and shakes the canopy, and a lull calms all three.
 *
 * Why this exists. The first wind was `sin(time * 1.3 + position)` on every blade: the same period and the
 * same amplitude forever, so the meadow ticked like a metronome. Real wind is not like that. It
 *
 *   1. strengthens and eases over tens of seconds (a lull, a breeze, a blow),
 *   2. arrives as GUSTS: bands of stronger air that travel downwind, so one side of the island is leaning
 *      while the other is still upright, and
 *   3. changes how things move, not only how far: a blade leans and holds in a gust, and flutters faster
 *      the harder it blows.
 *
 * So there are three layers here, all cheap:
 *
 *   - `windStep` (CPU, once a frame) turns elapsed time into a slowly varying BASE strength (0..1), a
 *     slowly veering DIRECTION, and a wind CLOCK whose rate follows the strength (the clock runs faster
 *     in a blow, so flutter speeds up and slows down with the wind instead of ticking at a fixed rate).
 *   - `windGust` (GLSL, per vertex / pixel) is where in the gust pattern a given point is right now, 0..1.
 *   - the materials (grass, foliage, water) turn that number into lean, flutter and ripples.
 *
 * `windGustAt` below is the SAME formula as the GLSL one, built from the same constants, so
 * scripts/test-wind.mjs can check the real thing (gusts travel downwind, lulls and blows both occur).
 */

/** Constants shared by the CPU and GLSL versions of the gust field. */
export const GUST = {
  /** spatial frequency of the gust fronts along the wind (1/units): ~7 units between fronts */
  along: 0.9,
  /** how fast fronts travel, in wind-clock seconds */
  speed: 1.1,
  /** frequency across the wind: bends the fronts so they are not straight lines */
  across: 0.9,
  /** wave mix that makes the fronts irregular: [freq multiplier, phase, weight] */
  mix: [
    [1.0, 0.0, 0.5],
    [2.17, 1.3, 0.3],
    [0.47, 4.1, 0.2]
  ] as [number, number, number][],
  /** how far the fronts wobble sideways, and how slowly the pattern drifts */
  bend: 0.25,
  drift: 0.13,
  /** a lull never goes fully calm, a gust adds this much on top of the base wind */
  floor: 0.25,
  gain: 0.95,
  /** where the sharpening smoothstep starts and ends: calmer lulls, more defined gust fronts */
  lo: 0.15,
  hi: 0.95
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** What the CPU hands the shaders each frame. */
export interface WindState {
  /** accumulated wind clock (s); advances faster in stronger wind */
  clock: number
  /** base strength 0..1: the slow lulls and blows */
  base: number
  /** unit direction on the island's xz plane */
  dirX: number
  dirZ: number
  /** the last elapsed time seen, so `windStep` can be called more than once per frame safely */
  last: number
}

/** Slow strength of the breeze at time t (s): never periodic over a short session. Range 0.12..1. */
export function windBase(t: number): number {
  // incommensurate periods (48 s, 17 s, 6.9 s) so the pattern does not repeat inside a work session
  const s = 0.5 + 0.28 * Math.sin(0.131 * t + 0.7) + 0.14 * Math.sin(0.37 * t + 1.3) + 0.08 * Math.sin(0.91 * t + 2.1)
  return Math.min(1, Math.max(0.12, s))
}

/** Wind direction angle (rad) at time t: a prevailing direction that veers a little over a minute or two. */
export function windAngle(t: number): number {
  return 0.62 + 0.35 * Math.sin(0.031 * t + 0.4) + 0.2 * Math.sin(0.077 * t + 1.0)
}

export function makeWind(): WindState {
  return { clock: 0, base: windBase(0), dirX: Math.cos(windAngle(0)), dirZ: Math.sin(windAngle(0)), last: 0 }
}

/**
 * Advance the wind to elapsed time `t` (seconds). Safe to call from several places in one frame: the
 * second call with the same `t` does nothing. dt is capped, so a stalled frame does not jump the gusts.
 */
export function windStep(w: WindState, t: number): void {
  const dt = Math.min(0.05, t - w.last)
  w.last = t
  if (dt <= 0) return
  w.base = windBase(t)
  const a = windAngle(t)
  w.dirX = Math.cos(a)
  w.dirZ = Math.sin(a)
  // the clock runs 0.55x in a lull and 1.65x in a blow
  w.clock += dt * (0.55 + 1.1 * w.base)
}

/** CPU twin of the GLSL `windGust`: how hard the wind blows at island point (x, z) right now, 0..1. */
export function windGustAt(w: WindState, x: number, z: number): number {
  const s = x * w.dirX + z * w.dirZ
  const c = x * -w.dirZ + z * w.dirX
  const xx = s * GUST.along - w.clock * GUST.speed
  let g = 0
  for (const [f, ph, wt] of GUST.mix) g += wt * Math.sin(xx * f + ph)
  g += GUST.bend * Math.sin(c * GUST.across + w.clock * GUST.drift + xx * 0.3)
  g = g * 0.5 + 0.5
  g = smoothstep(GUST.lo, GUST.hi, g)
  return Math.min(1, Math.max(0, w.base * (GUST.floor + GUST.gain * g)))
}

/** The uniforms every wind-driven material shares. They are the same objects, so one write moves them all. */
export const windUniforms = {
  uWindTime: { value: 0 },
  uWindBase: { value: windBase(0) },
  uWindDir: { value: new THREE.Vector2(Math.cos(windAngle(0)), Math.sin(windAngle(0))) }
}

const shared = makeWind()

/**
 * Dev switch: `window.__wind.frozen = true` stops the wind where it is, so a capture script can measure
 * how much of the picture's motion is the wind (scripts/wind-check.mjs compares frozen against running).
 */
export const windControl = { frozen: false }
if (import.meta.env?.DEV && typeof window !== 'undefined') (window as unknown as { __wind: typeof windControl }).__wind = windControl

/** Call once per frame (any number of times is fine) with the clock's elapsed seconds. */
export function updateWind(elapsed: number): void {
  if (windControl.frozen) {
    shared.last = elapsed // keep the stopwatch current so un-freezing does not jump
    return
  }
  windStep(shared, elapsed)
  windUniforms.uWindTime.value = shared.clock
  windUniforms.uWindBase.value = shared.base
  windUniforms.uWindDir.value.set(shared.dirX, shared.dirZ)
}

const f = (n: number) => n.toFixed(4)

/** GLSL: declares the wind uniforms and `float windGust(vec2 p)`; p is in the island's own coordinates. */
export const WIND_GLSL = /* glsl */ `
uniform float uWindTime;
uniform float uWindBase;
uniform vec2 uWindDir;

// how hard the wind blows at point p right now, 0..1 (same formula as windGustAt in lib/wind.ts)
float windGust( vec2 p ) {
  float s = dot( p, uWindDir );
  float c = dot( p, vec2( -uWindDir.y, uWindDir.x ) );
  float x = s * ${f(GUST.along)} - uWindTime * ${f(GUST.speed)};
  float g = 0.0;
  ${GUST.mix.map(([fr, ph, wt]) => `g += ${f(wt)} * sin( x * ${f(fr)} + ${f(ph)} );`).join('\n  ')}
  g += ${f(GUST.bend)} * sin( c * ${f(GUST.across)} + uWindTime * ${f(GUST.drift)} + x * 0.3 );
  g = g * 0.5 + 0.5;
  g = smoothstep( ${f(GUST.lo)}, ${f(GUST.hi)}, g );
  return clamp( uWindBase * ( ${f(GUST.floor)} + ${f(GUST.gain)} * g ), 0.0, 1.0 );
}
`
