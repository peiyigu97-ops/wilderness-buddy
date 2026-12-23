/**
 * The place-name label of the opening descent: a dot on the destination, a thin line out to a
 * baseline, and the place's name on it. It appears once the planet has turned the site under the
 * camera, stays about 4.5 seconds, and goes before the clouds take the planet.
 *
 * Like the creature's walk clock (lib/creatureWalk.ts) this is a pure function of the descent's
 * progress p, so the dev freeze (`descentProgressOverride`), scrubbing and the tap-to-skip
 * fast-forward all place it exactly — there is no timer of its own to drift out of step with the take.
 *
 * It is a point on the world, not a UI badge: the dot is the projected landing point (the point the
 * camera is aimed at), and it is updated every frame by DescentScene. The label itself is DOM, drawn by
 * ui/PlaceLabel.tsx from this shared object, so a per-frame update never goes through React.
 */

/** Progress at which each part of the label begins and ends (see `labelPhase`). */
export const LABEL_P = {
  /** the dot appears */
  dotIn: [0.214, 0.232],
  /** the line draws out from the dot */
  lineIn: [0.222, 0.285],
  /** the name fades in, last */
  textIn: [0.275, 0.31],
  /** everything fades together */
  out: [0.375, 0.418]
} as const

export interface LabelPhase {
  dot: number
  line: number
  text: number
  /** 1 until the fade-out, then down to 0 */
  hold: number
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function labelPhase(p: number): LabelPhase {
  return {
    dot: smoothstep(LABEL_P.dotIn[0], LABEL_P.dotIn[1], p),
    line: smoothstep(LABEL_P.lineIn[0], LABEL_P.lineIn[1], p),
    text: smoothstep(LABEL_P.textIn[0], LABEL_P.textIn[1], p),
    hold: 1 - smoothstep(LABEL_P.out[0], LABEL_P.out[1], p)
  }
}

/** True while any part of the label is on screen. */
export const labelVisible = (p: number) => p > LABEL_P.dotIn[0] && p < LABEL_P.out[1]

/** Where the label sits: the destination's screen position, written by DescentScene each frame. */
export const placeLabel = { p: 0, x: 0, y: 0, ready: false }

/** Geometry of the label, in px, relative to the dot (x right, y UP). Shared by the DOM and the test. */
export const LABEL_SHAPE = {
  /** the diagonal that leaves the dot, up and to the right */
  rise: 62,
  /** the baseline the name sits on */
  baseline: 176
}
