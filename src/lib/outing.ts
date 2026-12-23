/**
 * What happens on an outing, over time: the creature walks to the user, then stretches (or
 * walks) WITH them, and says a thank-you line. A pure function of the seconds since the outing
 * began, so it is deterministic, scrubbable for screenshots and testable.
 *
 * Red lines (CLAUDE.md):
 *  - there is NO countdown, progress bar or "N reps left" anywhere on screen. The user never sees
 *    this clock; it only drives the creature's movement and, once, a line of thanks;
 *  - the user can head back at any moment (ui/OutingControls) and nothing about leaving early
 *    changes how the creature behaves — the thanks line is the same, and it is offered, not owed;
 *  - the creature invites ("shall we?"), it does not instruct ("raise your arms").
 */
import { ENTER_SECONDS } from './outingCamera'

/** Seconds of one stretch: reach up, hold a breath, let go. Slow on purpose — a calm shared movement. */
export const STRETCH_PERIOD = 7.5
/** How many times it reaches before it suggests heading back. About a minute of shared movement. */
export const STRETCH_CYCLES = 4

export type OutingPhase = 'arriving' | 'moving' | 'done'

export interface OutingBeat {
  phase: OutingPhase
  /** 0..1, the creature's stretch pose right now */
  stretch: number
  /** the creature is walking to its place (true while arriving) */
  walking: boolean
  /** how far the creature has got toward its place in front of the user, 0..1 */
  arrive: number
}

const smooth = (t: number) => {
  t = Math.min(1, Math.max(0, t))
  return t * t * (3 - 2 * t)
}

/** When the shared movement starts: once the camera and the creature have both arrived. */
export const MOVE_START = ENTER_SECONDS + 0.8

/** Seconds from the start of the movement to the end of the last stretch. */
export const MOVE_SECONDS = STRETCH_PERIOD * STRETCH_CYCLES

export function outingBeat(t: number): OutingBeat {
  const arrive = smooth(t / ENTER_SECONDS)
  if (t < MOVE_START) return { phase: 'arriving', stretch: 0, walking: arrive < 0.995, arrive }

  const u = t - MOVE_START
  if (u >= MOVE_SECONDS) return { phase: 'done', stretch: 0, walking: false, arrive: 1 }

  // one cycle: rise (35%), hold (30%), release (35%), each eased, so it breathes rather than pumps
  const c = (u % STRETCH_PERIOD) / STRETCH_PERIOD
  const stretch = c < 0.35 ? smooth(c / 0.35) : c < 0.65 ? 1 : 1 - smooth((c - 0.65) / 0.35)
  return { phase: 'moving', stretch, walking: false, arrive: 1 }
}

/** True once the movement has run its course and the creature may offer to head back. */
export const outingDone = (t: number) => t >= MOVE_START + MOVE_SECONDS
