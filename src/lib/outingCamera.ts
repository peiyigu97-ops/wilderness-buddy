import * as THREE from 'three'
import { ISLAND_CAM, OUTING_SPOT } from './cameraConstants'
import { heightAt } from '../world/islandShape'

/**
 * The camera on an OUTING — the wilderness coming back for something that needs the user's whole
 * body (stretching, walking about).
 *
 * Two things happen, in order:
 *
 *  1. ENTER. The camera is wherever the arrival left it (outside the island, looking in). It
 *     moves INTO the island, to the spot the user stands (OUTING_SPOT), over `ENTER_SECONDS`
 *     with a single smooth ease. The camera is then the user's head: it is at eye height at the
 *     place they stand, which is the whole point of the panorama.
 *
 *  2. LOOK ROUND. From there the camera does not move; only its heading changes with the user's
 *     head (`yawDeg`). It is a pure function of (time since the outing began, yaw), so it is
 *     deterministic, scrubbable and testable (scripts/test-outing-camera.mjs).
 *
 * The creature stays where it is in front of the user; it is not part of the camera.
 */

/**
 * Seconds to walk from the arrival framing into the island. The camera travels about 5 units; a
 * smootherstep move peaks at 1.875x its average speed, so at 4.2 s the peak was 2.2 units/s —
 * a jog, which in a headset is the speed at which people feel sick. At 6 s the peak is
 * 1.6 units/s, a brisk walk, which is what "walking into the scene" should be.
 */
export const ENTER_SECONDS = 6

const smooth = (t: number) => {
  t = Math.min(1, Math.max(0, t))
  // smootherstep: zero velocity AND acceleration at both ends, so there is no lurch at either end
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/** Ground height under the user's feet. */
const ground = () => heightAt(OUTING_SPOT.x, OUTING_SPOT.z)

/** The camera's resting position once it has entered: the user's head. */
export function headPosition(): THREE.Vector3 {
  return new THREE.Vector3(OUTING_SPOT.x, ground() + OUTING_SPOT.eye, OUTING_SPOT.z)
}

/**
 * The camera's aim. `yawDeg` is the head's heading: 0 looks north (-Z, "ahead", the same way the
 * arrival looked), 90 turns right, 270 turns left. A slight downward pitch, because people look a
 * little below the horizon, which also keeps the ground in frame.
 */
export function headAim(yawDeg: number, from: THREE.Vector3, pitchDeg = 0): THREE.Vector3 {
  const yaw = (yawDeg * Math.PI) / 180
  // Looking down a little (about 10 degrees): the creature stands a few steps ahead and below the
  // user's eye, and people look slightly below the horizon anyway.
  const pitch = -0.18 + (pitchDeg * Math.PI) / 180
  const d = 6
  return new THREE.Vector3(from.x + Math.sin(yaw) * d, from.y + Math.sin(pitch) * d, from.z - Math.cos(yaw) * d)
}

export interface OutingCam {
  pos: THREE.Vector3
  look: THREE.Vector3
  fov: number
}

/**
 * @param t        seconds since the outing began
 * @param yawDeg   the user's head heading
 * @param start    the camera's pose when the outing began (where the arrival left it)
 */
export function outingCamera(t: number, yawDeg: number, start: { pos: THREE.Vector3; look: THREE.Vector3 }, pitchDeg = 0): OutingCam {
  const e = smooth(t / ENTER_SECONDS)
  const head = headPosition()
  const pos = new THREE.Vector3().lerpVectors(start.pos, head, e)

  // While entering, the aim eases from the arrival's aim to the head's aim, so the view turns
  // gradually rather than snapping. Once there it is entirely the head's.
  const aimHead = headAim(yawDeg, head, pitchDeg)
  const aimStart = start.look
  // the aim blends in the same eased time, but is expressed as a DIRECTION from the camera so it
  // does not swing wildly while the camera is still far from the head
  const dirStart = aimStart.clone().sub(start.pos).normalize()
  const dirHead = aimHead.clone().sub(head).normalize()
  const dir = new THREE.Vector3().lerpVectors(dirStart, dirHead, e).normalize()
  const look = pos.clone().add(dir.multiplyScalar(6))

  return { pos, look, fov: ISLAND_CAM.fov + 6 * e }
}

/** True once the camera has arrived at the user's head. */
export const entered = (t: number) => t >= ENTER_SECONDS
