import * as THREE from 'three'
import { heightAt } from '../world/islandShape'
import type { CreatureHandle } from '../creature/Creature'

/**
 * The creature's walk-in: from the far side of the island to where it stands, as a
 * pure function of ONE clock (`walkClock.t`, seconds since it set off).
 *
 * Why it is shared. The creature used to be mounted only by the arrival stage, after
 * the descent had ended and been unmounted. So at the seam it simply APPEARED on the
 * grass, 2.6 units from its spot, and only then started to walk — it popped in. And
 * the walk was a single straight line along the camera's own axis, so it only ever
 * scaled up instead of visibly crossing the island.
 *
 * Now the walk begins inside the descent's last stretch (the camera is nearly at rest
 * there, which used to be dead time) and carries on across the stage swap, because both
 * scenes place the creature from the same clock with this same function. The seam has
 * no event in it.
 */

/** Progress of the descent at which the creature sets off. The camera is level by ~0.8. */
export const WALK_START_P = 0.8
/** Seconds the whole walk takes, from the far shore to the standing spot. A calm stroll. */
export const WALK_SECONDS = 9

/**
 * Seconds since the walk began. The descent writes it from its own progress (so it is
 * deterministic and scrubbable); the arrival stage then advances it with real time.
 * Module state, not React state: it is read and written every frame by two scenes.
 */
export const walkClock = { t: 0 }

/**
 * How big the creature is on the island. Tuned by measurement (scripts/measure-creature.mjs),
 * not by eye: at the island camera it stands ~1/12 of the frame wide, which is the
 * "small creature in a big wilderness" shot the design asks for. The old 0.9 filled a
 * fifth of the frame's width and a third of its height.
 */
export const CREATURE_ISLAND_SCALE = 0.4

/** Where it sets off from (beyond the lawn, by the back shore) and where it stands. */
export const WALK_FROM = { x: -2.4, z: -3.0 }
export const STAND = { x: 0, z: 1.1 }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Eases the walk out: it sets off at full pace and slows to a stop where it stands. */
const ease = (u: number) => 1 - Math.pow(1 - u, 1.5)

/** Position along the walk for u in [0, 1]: a gentle S across the lawn, not a straight line at the lens. */
export function walkPoint(u: number): { x: number; z: number } {
  u = clamp01(u)
  const e = ease(u)
  const sway = Math.sin(e * Math.PI * 2) * 0.28 * (1 - e)
  return {
    x: WALK_FROM.x + (STAND.x - WALK_FROM.x) * e + sway,
    z: WALK_FROM.z + (STAND.z - WALK_FROM.z) * e
  }
}

/** Heading in radians about +Y (0 = facing the camera, +z), from the path's tangent. */
export function walkHeading(u: number): number {
  const h = 1e-3
  const a = walkPoint(Math.max(0, u - h))
  const b = walkPoint(Math.min(1, u + h))
  return Math.atan2(b.x - a.x, b.z - a.z)
}

/** Seconds -> progress along the walk, 0..1. */
export const walkU = (t: number) => clamp01(t / WALK_SECONDS)

/**
 * It steps out of the tall grass rather than appearing: its scale grows from nothing
 * over the first moments, while it is still a speck on the far shore.
 */
export const emerge = (t: number) => smooth(0, 1.6, t)

/**
 * Place the creature for walk-clock time `t`. `wrap` is the group that carries it (the
 * creature's own group stays at the local origin); `creature` supplies the walking
 * animation. Returns the walk's progress.
 */
export function applyWalk(wrap: THREE.Group, creature: CreatureHandle | null, t: number): number {
  const u = walkU(t)
  const { x, z } = walkPoint(u)
  const scale = CREATURE_ISLAND_SCALE * emerge(t)
  wrap.visible = scale > 0.004
  wrap.scale.setScalar(Math.max(scale, 0.0001))
  // the creature's origin is its body's centre: lift it so its feet meet the ground
  wrap.position.set(x, heightAt(x, z) + 0.55 * CREATURE_ISLAND_SCALE * emerge(t), z)
  const walking = u < 0.999
  // pace for the gait: world speed along the path, per second
  const dU = (walkU(t + 0.1) - u) / 0.1
  const speed = walking ? Math.hypot(...[walkPoint(u + 0.01).x - x, walkPoint(u + 0.01).z - z].map((v) => v / 0.01)) * dU : 0
  creature?.drive(0, 0, walking ? walkHeading(u) : 0, walking, speed)
  return u
}
