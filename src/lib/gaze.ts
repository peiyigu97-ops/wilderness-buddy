/**
 * Gaze dwell — "the user has been staring at one spot instead of working".
 *
 * On Vision Pro this reads the eye tracker; in this web prototype the pointer stands in for the gaze
 * (the same stand-in the desk scene already uses for head movement). Nothing is recorded: the module only
 * keeps one point, a timestamp and a flag, all in memory, and throws them away with the page.
 *
 * The rule the owner asked for: if the gaze rests inside a small radius for five minutes, the creature
 * says something gentle and indirect — it is reading a story and would like company afterwards — never
 * "you are wasting time", never an alarm (CLAUDE.md red lines 1, 3, 4).
 *
 * Two deliberate decisions:
 *  - a fixation, not "the general area": the radius is about 5% of the screen, so a hand that is still
 *    but a gaze that wanders does not count as one stare;
 *  - after the creature has spoken once, the gaze must LEAVE (a much wider re-arm radius) before another
 *    five minutes can build up. A person who keeps staring gets one line, not one every five minutes.
 *
 * Pure functions so the rule can be tested without a browser (scripts/test-gaze.mjs).
 */

/** How long one uninterrupted fixation has to last before the creature speaks up. */
export const GAZE_DWELL_SECONDS = 300
/** Normalised screen units (0..1 across the viewport): a fixation, not a region. ~5% = a thumbnail. */
export const GAZE_RADIUS = 0.055
/** How far the gaze has to move away before another fixation may start building. */
export const GAZE_REARM_RADIUS = 0.14

export interface GazeState {
  /** anchor of the current fixation, normalised screen coordinates */
  x: number
  y: number
  /** when the current fixation began (ms) */
  since: number
  /** true once the creature has spoken about this fixation */
  fired: boolean
  /** false until the first real sample: there is no anchor before the gaze is known */
  started: boolean
}

export function gazeStart(now: number): GazeState {
  return { x: 0.5, y: 0.5, since: now, fired: false, started: false }
}

/**
 * One sample of where the user is looking. Returns the next state and whether a fixation has just
 * matured (true exactly once per fixation — the caller speaks then, and the state remembers it).
 */
export function gazeSample(
  st: GazeState,
  x: number,
  y: number,
  now: number,
  dwellSeconds: number = GAZE_DWELL_SECONDS
): { state: GazeState; fire: boolean } {
  if (!st.started) return { state: { x, y, since: now, fired: false, started: true }, fire: false }
  const d = Math.hypot(x - st.x, y - st.y)
  if (st.fired) {
    // already spoken about this one: only a real look away re-arms it
    if (d > GAZE_REARM_RADIUS) return { state: { x, y, since: now, fired: false, started: true }, fire: false }
    return { state: st, fire: false }
  }
  if (d > GAZE_RADIUS) return { state: { x, y, since: now, fired: false, started: true }, fire: false }
  if (now - st.since >= dwellSeconds * 1000) return { state: { ...st, fired: true }, fire: true }
  return { state: st, fire: false }
}

/**
 * Real input (a press, a key, a scroll): the user is doing something, so the fixation clock starts over.
 * A click does NOT re-arm a fixation that has already been spoken about — moving the gaze is what does
 * that — so pressing the mouse while staring cannot make the creature speak every five minutes.
 *
 * `rearm` is for the other case: the fixation matured at a moment when the creature must not speak (not
 * working yet, or another conversation open). That fixation never counted, so it is cleared completely —
 * otherwise a stare that matured during the descent would block the feature for the rest of the session.
 */
export function gazeReset(st: GazeState, now: number, rearm = false): GazeState {
  return { ...st, since: now, fired: rearm ? false : st.fired }
}

/**
 * What the creature says. Indirect on purpose: it is doing something it enjoys and wants company, not
 * commenting on the user's desk. Two lines, used in turn, so a second occasion does not repeat the first.
 */
export const GAZE_LINES = [
  "I'm reading a story — it's really good. When your work is done, will you read it with me?",
  'There is a little boat on this page. I am saving the next one for you.'
]

/** How long the line stays up before it fades by itself (the user never has to dismiss it). */
export const GAZE_LINE_SECONDS = 7
