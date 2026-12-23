/**
 * The open-space gate: the only way the wilderness comes back.
 *
 * The island fades in over the user's whole field of view. In a headset that is exactly
 * the moment someone walks into a table, so the island must never appear until the
 * space has been checked. This is the logic of that check, separate from how it looks
 * (ui/CareRequest.tsx) so it can be tested.
 *
 * THE SCAN IS SIMULATED, and says so on screen and in the README. A headset would answer
 * these three questions from its own room scan (depth + floor plane + obstacle detection).
 * The prototype has no sensors, so `simulatedSensor` stands in for the device: by default
 * it reports a clear room, and the dev panel can make it report clutter so the gate's
 * blocked path can be demonstrated. The decision logic below is identical either way —
 * which is the part worth showing.
 *
 * Rules, from the design:
 *  - the island comes back ONLY when all three checks pass; a failed check holds it back and
 *    says which one, and the scan can be run again;
 *  - the user is always in control: "not right now" is possible at every step, costs nothing,
 *    and the creature is not sad about it;
 *  - the island comes back ONLY for open-space requests (lib/care.ts). Water, a look out of the
 *    window, a breath — all of that is done with the real desk still in view.
 */

export type SafetyId = 'room' | 'floor' | 'clear'

export interface SafetyCheck {
  id: SafetyId
  /** what the scan is looking at, as the user reads it */
  label: string
  /** said when this check fails, in the creature's gentle voice */
  blocked: string
}

export const SAFETY_CHECKS: SafetyCheck[] = [
  { id: 'room', label: 'Room to move your arms', blocked: 'It feels a bit tight around you.' },
  { id: 'floor', label: 'Floor flat and steady', blocked: 'The floor looks uneven just there.' },
  { id: 'clear', label: 'No steps, cables or breakable things nearby', blocked: 'There is something close by.' }
]

export type GatePhase = 'invite' | 'scanning' | 'ready' | 'blocked' | 'declined'

export interface GateState {
  phase: GatePhase
  /** checks the scan has passed so far */
  confirmed: SafetyId[]
  /** the check that failed, when phase is 'blocked' */
  blockedBy: SafetyId | null
  /** how many scans have been run (the simulated sensor can behave differently on the first) */
  attempt: number
}

export const gateStart = (): GateState => ({ phase: 'invite', confirmed: [], blockedBy: null, attempt: 0 })

/** The user said yes to the creature's invitation: the scan begins. The island is still away. */
export const gateAccept = (g: GateState): GateState => (g.phase === 'invite' ? { ...g, phase: 'scanning', confirmed: [], blockedBy: null } : g)

/** The user said "not right now" at any point. Always possible, always free. */
export const gateDecline = (): GateState => ({ phase: 'declined', confirmed: [], blockedBy: null, attempt: 0 })

/** The scan passed one check. The gate opens only when it has passed all three. */
export function gatePass(g: GateState, id: SafetyId): GateState {
  if (g.phase !== 'scanning') return g
  if (g.confirmed.includes(id)) return g
  const confirmed = [...g.confirmed, id]
  const all = SAFETY_CHECKS.every((c) => confirmed.includes(c.id))
  return { ...g, phase: all ? 'ready' : 'scanning', confirmed }
}

/** The scan found a problem. The island stays away until a later scan passes. */
export function gateBlock(g: GateState, id: SafetyId): GateState {
  if (g.phase !== 'scanning') return g
  return { ...g, phase: 'blocked', blockedBy: id }
}

/** Scan again, after the user has cleared the space. */
export function gateRescan(g: GateState): GateState {
  if (g.phase !== 'blocked') return g
  return { phase: 'scanning', confirmed: [], blockedBy: null, attempt: g.attempt + 1 }
}

/** The one question the rest of the app asks: may the island come back now? */
export const mayShowIsland = (g: GateState): boolean => g.phase === 'ready' && g.blockedBy === null && SAFETY_CHECKS.every((c) => g.confirmed.includes(c.id))

/** The next check the scan has still to make, or null once all have passed. */
export const nextCheck = (g: GateState): SafetyCheck | null => SAFETY_CHECKS.find((c) => !g.confirmed.includes(c.id)) ?? null

/**
 * The stand-in for the headset's sensors. Returns whether a check passes on a given attempt.
 * `cluttered` is the dev toggle: with it on, the FIRST scan finds something close by and the
 * second (after the user "clears the space") passes — enough to show the blocked path once.
 */
export function simulatedSensor(id: SafetyId, attempt: number, cluttered: boolean): boolean {
  if (cluttered && attempt === 0 && id === 'clear') return false
  return true
}
