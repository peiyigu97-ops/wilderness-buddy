/**
 * The opening descent's camera, as one pure function of progress p in [0, 1].
 *
 * Why this exists. The previous camera was four separately eased segments
 * stitched together (DescentScene.tsx, before this file). Every segment ended at
 * zero speed and restarted from rest, and two of the seams were position jumps
 * (z -37 -> -6 at p = 0.5, x 0.3 -> 0 at p = 0.78). Worse, in the third segment
 * the camera flew straight over the point it was looking at, so the view spun
 * 158 degrees in about 3 s, peaking at 563 deg/s of yaw. That spin, not an easing
 * curve, was the "stutter when it tilts up from looking down at the island".
 *
 * What replaces it:
 *   - ONE global easing (journeyEase): a smooth ramp in, a long steady cruise, a
 *     long ramp out. Velocity and acceleration are both zero at the two ends.
 *   - ONE C2 natural cubic spline per channel, over keyframes placed in eased
 *     time. Because every channel is C2 there is no kink anywhere.
 *   - The camera ORBITS a pivot on the ground instead of lerping its position
 *     and its aim point independently, so it never aims at a point it is passing
 *     over. The tilt up to ground level is a pull-out arc (translation), not a
 *     pan: pitch falls smoothly from 62 to 23.6 degrees and the horizon slides
 *     into the top of the frame.
 *
 * It is a pure function of p so the existing dev freeze
 * (store.descentProgressOverride) keeps working, screenshots stay deterministic,
 * and a pre-rendered video can later replace the whole thing without touching
 * anything downstream (CLAUDE.md: "keep this sequence swappable").
 *
 * The numbers come from the descent research workflow (HANDOFF §10.9); the
 * reference simulation and its measurements are in scripts/test-camera-path.mjs.
 */
import { ISLAND_CAM } from './cameraConstants'

/** Seconds for the whole take. CLAUDE.md said "about 10"; the user said it was too fast. */
export const DESCENT_SECONDS = 22

const RAD = Math.PI / 180

// ---- the one global easing -------------------------------------------------
const A = 0.15 // fraction of the take spent easing in
const B = 0.25 // ... and easing out
const N = 1 - A / 2 - B / 2 // normaliser, so the eased value still reaches 1
/** Integral of smootherstep: gives a ramp whose velocity AND acceleration are 0 at the ends. */
const F = (x: number) => x ** 6 - 3 * x ** 5 + 2.5 * x ** 4

export function journeyEase(p: number): number {
  p = Math.min(1, Math.max(0, p))
  if (p < A) return (A * F(p / A)) / N
  if (p > 1 - B) return 1 - (B * F((1 - p) / B)) / N
  return (A / 2 + (p - A)) / N
}

/** Inverse of journeyEase (monotonic), by bisection. Used to place keyframes and in tests. */
export function journeyEaseInverse(tau: number): number {
  let lo = 0
  let hi = 1
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (journeyEase(mid) < tau) lo = mid
    else hi = mid
  }
  return lo
}

// ---- natural cubic spline ---------------------------------------------------
function makeSpline(xs: number[], ys: number[]): (t: number) => number {
  const n = xs.length
  const h: number[] = []
  const al: number[] = []
  const l: number[] = [1]
  const mu: number[] = [0]
  const z: number[] = [0]
  const c: number[] = new Array(n).fill(0)
  const b: number[] = []
  const d: number[] = []
  for (let i = 0; i < n - 1; i++) h[i] = xs[i + 1] - xs[i]
  for (let i = 1; i < n - 1; i++) al[i] = (3 / h[i]) * (ys[i + 1] - ys[i]) - (3 / h[i - 1]) * (ys[i] - ys[i - 1])
  for (let i = 1; i < n - 1; i++) {
    l[i] = 2 * (xs[i + 1] - xs[i - 1]) - h[i - 1] * mu[i - 1]
    mu[i] = h[i] / l[i]
    z[i] = (al[i] - h[i - 1] * z[i - 1]) / l[i]
  }
  for (let j = n - 2; j >= 0; j--) {
    c[j] = z[j] - mu[j] * c[j + 1]
    b[j] = (ys[j + 1] - ys[j]) / h[j] - (h[j] * (c[j + 1] + 2 * c[j])) / 3
    d[j] = (c[j + 1] - c[j]) / (3 * h[j])
  }
  return (t: number) => {
    t = Math.min(xs[n - 1], Math.max(xs[0], t))
    let i = 0
    while (i < n - 2 && t > xs[i + 1]) i++
    const dx = t - xs[i]
    return ys[i] + b[i] * dx + c[i] * dx * dx + d[i] * dx * dx * dx
  }
}

// ---- keyframes --------------------------------------------------------------
// The last keyframe is derived from ISLAND_CAM, not typed in, so the two cannot drift.
const endDy = ISLAND_CAM.pos.y - ISLAND_CAM.look.y
const endDz = ISLAND_CAM.pos.z - ISLAND_CAM.look.z
const END_R = Math.hypot(endDy, endDz)
const END_E = Math.atan2(endDy, endDz) / RAD

/**
 * [tau, orbit radius, elevation deg, azimuth deg, pivot y, pivot z, fov, roll deg, planet radius]
 *
 * tau is EASED time, so the keyframes sit at the same fractions of the journey
 * however the easing is tuned. The pivot is the landing point on the ground; the
 * camera sits at pivot + r*(cos e sin a, sin e, cos e cos a) and looks at it.
 */
const K: number[][] = [
  [0.0, 70.0, 62.0, -14.0, 0.0, 0.0, 28.0, -1.6, 5],
  [0.12, 63.0, 62.0, -9.0, 0.0, 0.0, 28.6, -1.2, 5.4],
  [0.24, 36.0, 61.5, -4.0, 0.0, 0.05, 31.0, -0.4, 14],
  [0.36, 19.5, 60.0, 0.0, 0.0, 0.1, 35.5, 0.8, 120],
  [0.48, 13.5, 57.0, 3.0, 0.0, 0.2, 39.5, 1.8, 700],
  [0.6, 9.0, 50.0, 3.0, 0.2, 0.5, 42.5, 1.6, 900],
  [0.72, 6.2, 41.0, 2.0, 0.4, 0.9, 43.5, 0.9, 900],
  [0.84, 4.5, 31.0, 0.7, 0.5, 1.4, 42.8, 0.3, 900],
  [0.93, 3.8, 25.5, 0.1, 0.58, 1.65, 42.2, 0.05, 900],
  [1.0, END_R, END_E, 0.0, ISLAND_CAM.look.y, ISLAND_CAM.look.z, ISLAND_CAM.fov, 0.0, 900]
]

const T = K.map((k) => k[0])
const channel = (i: number, f: (v: number) => number = (v) => v) =>
  makeSpline(
    T,
    K.map((k) => f(k[i]))
  )

// r and the planet radius span two orders of magnitude, so they are splined in log space
const sR = channel(1, Math.log)
const sE = channel(2)
const sA = channel(3)
const sPy = channel(4)
const sPz = channel(5)
const sFov = channel(6)
const sRoll = channel(7)
const sPlanet = channel(8, Math.log)

export interface CameraPose {
  /** world position */
  pos: [number, number, number]
  /** point the camera aims at (the landing point on the ground) */
  look: [number, number, number]
  fov: number
  /** roll about the view axis, degrees */
  rollDeg: number
  /** radius of the planet at this moment — it grows into the ground as the camera falls */
  planetRadius: number
  /** eased journey time, 0..1 — what the keyframes are placed in */
  tau: number
  /** orbit radius and elevation, exposed for fog / cloud logic keyed to altitude */
  orbitRadius: number
  elevationDeg: number
}

export function pose(p: number): CameraPose {
  const tau = journeyEase(p)
  const r = Math.exp(sR(tau))
  const e = sE(tau) * RAD
  const a = sA(tau) * RAD
  const py = sPy(tau)
  const pz = sPz(tau)
  return {
    pos: [r * Math.cos(e) * Math.sin(a), py + r * Math.sin(e), pz + r * Math.cos(e) * Math.cos(a)],
    look: [0, py, pz],
    fov: sFov(tau),
    rollDeg: sRoll(tau),
    planetRadius: Math.exp(sPlanet(tau)),
    tau,
    orbitRadius: r,
    elevationDeg: e / RAD
  }
}

/** Altitude of the camera above the ground, for effects keyed to height (clouds, fog). */
export const altitude = (p: number) => pose(p).pos[1]
