/**
 * Body-care requests: the "借身体" module (方案一 模块四), as a time-driven scheduler.
 *
 * People with ADHD often do not feel thirst, stiffness or eye strain, so the creature
 * speaks FOR its own body ("I'm thirsty") instead of telling the user what to do. The
 * catalogue is deliberately not just water and walking — it is the small daily
 * things that get forgotten — and every item is the same shape, so adding one is a
 * data change.
 *
 * Two kinds, and the difference is a safety rule, not a styling one:
 *
 *  - `inPlace`    can be done at the desk (a sip of water, looking out of a window, rolling
 *                 the shoulders). The wilderness is NEVER brought back for these: the user is
 *                 in the middle of real-world work and the creature stays on their real desk.
 *  - `openSpace`  needs room to move (stretching, walking about). These are the ONLY requests
 *                 that bring the island back, and only after the space has been checked
 *                 (ui/SpaceCheck). Moving around while a whole world fades in is exactly when
 *                 someone walks into a table.
 *
 * Red lines (CLAUDE.md) this must keep: nothing is a command, nothing is a countdown shown to
 * the user, every request can be ignored or dismissed with no consequence, and being ignored
 * never changes how the creature behaves afterwards. The scheduler below only ever decides
 * WHEN to ask; "later" and "not today" are honoured, never argued with.
 *
 * The scheduler is a pure function of (session clock, what has been done, how long the user
 * has been idle) so it is deterministic and unit-tested (scripts/test-care.mjs). It uses the
 * session's own clock, which runs scaled by the dev panel's time-scale — so a demo can show a
 * whole afternoon in a few minutes.
 */

export type CareId = 'water' | 'eyes' | 'posture' | 'breathe' | 'food' | 'stretch' | 'walk'
export type CareSetting = 'inPlace' | 'openSpace'

export interface CareNeed {
  id: CareId
  setting: CareSetting
  /** session minutes between requests for this need */
  everyMin: number
  /** the creature asks in its own voice — it wants, wonders, invites; it never commands. Variants rotate. */
  asks: string[]
  /** said when the user does it. Gratitude, never points. */
  thanks: string[]
  /** where the creature got to "through your body" — the line that goes into the journal (見聞冊) */
  place: string
  /** what the little guidance mark on the real desk says, when there is something on the desk to point at */
  hint?: string
  expression: 'wanting' | 'curious' | 'sleepy' | 'happy'
}

export const CARE: CareNeed[] = [
  {
    id: 'water',
    setting: 'inPlace',
    everyMin: 40,
    asks: [
      "I'm a little thirsty… want some water with me?",
      'A sip of water sounds so nice. Join me?',
      "I keep thinking about water. Shall we?"
    ],
    thanks: ['Ahh, that was good — thank you!', 'Cool and clear. Thanks for sharing it.', 'I felt that all the way down. Thank you!'],
    place: 'a clear creek',
    hint: 'water',
    expression: 'wanting'
  },
  {
    id: 'eyes',
    setting: 'inPlace',
    everyMin: 20,
    asks: ['Everything in here is so close. Want to look far away with me?', "I'd love to see something far off. Come with me?"],
    thanks: ['Oh — the sky goes on and on. Thank you.', 'Everything got wide again. I liked that.'],
    place: 'a high lookout',
    hint: 'far',
    expression: 'curious'
  },
  {
    id: 'posture',
    setting: 'inPlace',
    everyMin: 30,
    asks: ["I feel all scrunched up. Want to roll your shoulders with me?", 'My back wants to unfold a little. Together?'],
    thanks: ['Mmm. Much roomier. Thank you!', 'That felt like sunshine on my back.'],
    place: 'a warm, flat rock',
    expression: 'sleepy'
  },
  {
    id: 'breathe',
    setting: 'inPlace',
    everyMin: 75,
    asks: ["I'd like one slow breath. Want to take it together?", 'Everything is going fast. Could we breathe for a moment?'],
    thanks: ['Slow and soft. Thank you for that.', 'It got quiet in here. I liked it.'],
    place: 'a still pool',
    expression: 'sleepy'
  },
  {
    id: 'food',
    setting: 'inPlace',
    everyMin: 120,
    asks: ['I wonder if something to eat would be nice. Shall we find a snack?', 'My tummy is thinking about berries. Yours too?'],
    thanks: ['Yum. That was a good idea — thank you!', 'Mm. Better already.'],
    place: 'an orchard path',
    expression: 'wanting'
  },
  {
    id: 'stretch',
    setting: 'openSpace',
    everyMin: 55,
    asks: ['I want to stretch way up! Come with me?', 'My arms want the whole sky. Play with me?'],
    thanks: ['That was lovely. Thank you for playing with me.', 'I really like doing this with you.'],
    place: 'an open meadow',
    expression: 'wanting'
  },
  {
    id: 'walk',
    setting: 'openSpace',
    everyMin: 50,
    asks: ['I want to wander a little. Walk with me?', "There's a hill over there. Want to see it together?"],
    thanks: ['What a nice walk. Thank you for coming.', 'I liked that view. I liked having you there.'],
    place: 'a low hill',
    expression: 'wanting'
  }
]

export const careById = (id: CareId) => CARE.find((c) => c.id === id)!

export interface CareState {
  /** session seconds at which each need was last done (absent = never, i.e. the session start) */
  lastDone: Partial<Record<CareId, number>>
  /** do not ask again before this session time ("later") */
  snoozedUntil: Partial<Record<CareId, number>>
  /** "not today": never ask again this session */
  dismissed: CareId[]
  /** how many times each need has been asked, to rotate the wording */
  asked: Partial<Record<CareId, number>>
  /** session time of the last request of any kind, or null */
  lastAskAt: number | null
  /** session time of the last open-space request, or null */
  lastOpenAskAt: number | null
}

export const emptyCareState = (): CareState => ({ lastDone: {}, snoozedUntil: {}, dismissed: [], asked: {}, lastAskAt: null, lastOpenAskAt: null })

/** Tunables, in session seconds. Exported so the test and the README can state them. */
export const CARE_TUNING = {
  /** no request in the first minutes: let the person actually start */
  grace: 10 * 60,
  /**
   * At most one request every this long, whatever is due — never a stream of them.
   * The design says the creature "speaks rarely: at the opening, when the estimate is
   * reached, and when the user has been inactive for a long time" (CLAUDE.md), and
   * module three says dialogue must not break focus. A first draft used 9 minutes and
   * a four-hour simulation produced 25 requests (6 an hour), which for someone with
   * ADHD is an interruption every ten minutes — the opposite of a gentle companion.
   * 22 minutes keeps it to roughly 2-3 an hour at the very most.
   */
  minGap: 22 * 60,
  /** open-space requests are rarer still: they pull the person out of their work entirely */
  minOpenGap: 50 * 60,
  /** "later" snoozes a need for this share of its own interval */
  snoozeShare: 0.35,
  /** a request not answered within this many REAL seconds quietly lapses (counts as "later") */
  lapseRealSeconds: 28,
  /** an idle moment at least this long (no input) is a good moment to invite movement */
  idleInviteSeconds: 14
}

const elapsedSince = (now: number, st: CareState, id: CareId) => now - (st.lastDone[id] ?? 0)

/** How overdue a need is, as a ratio of its own interval. 1.0 = exactly due. */
export function overdueRatio(now: number, st: CareState, id: CareId): number {
  return elapsedSince(now, st, id) / (careById(id).everyMin * 60)
}

/**
 * Decide whether to ask for something right now, and what.
 *
 * `idleSeconds` is how long the user has been without input. A long idle is the moment the
 * storyboard picks for inviting movement ("很久没活动 → 邀请一起活动"), so it can bring forward a
 * movement request that is not strictly due — but only if that need has not been snoozed or
 * dismissed, and never inside the minimum gaps.
 */
export function pickCare(now: number, st: CareState, ctx: { idleSeconds: number } = { idleSeconds: 0 }): CareId | null {
  const T = CARE_TUNING
  if (now < T.grace) return null
  if (st.lastAskAt !== null && now - st.lastAskAt < T.minGap) return null

  const open = (c: CareNeed) => !st.dismissed.includes(c.id) && now >= (st.snoozedUntil[c.id] ?? 0)
  const openSpaceAllowed = st.lastOpenAskAt === null || now - st.lastOpenAskAt >= T.minOpenGap

  // 1. the idle invitation: movement, brought forward
  if (ctx.idleSeconds >= T.idleInviteSeconds && openSpaceAllowed) {
    const moves = CARE.filter((c) => c.setting === 'openSpace' && open(c) && elapsedSince(now, st, c.id) >= 15 * 60)
    if (moves.length) return moves.sort((a, b) => overdueRatio(now, st, b.id) - overdueRatio(now, st, a.id))[0].id
  }

  // 2. otherwise the most overdue need that is actually due
  const due = CARE.filter((c) => open(c) && overdueRatio(now, st, c.id) >= 1 && (c.setting === 'inPlace' || openSpaceAllowed))
  if (!due.length) return null
  return due.sort((a, b) => overdueRatio(now, st, b.id) - overdueRatio(now, st, a.id))[0].id
}

/** The line to say for this ask. Rotates through the variants so repeats do not read as a loop. */
export function askLine(st: CareState, id: CareId): string {
  const n = st.asked[id] ?? 0
  const a = careById(id).asks
  return a[n % a.length]
}

export function thanksLine(st: CareState, id: CareId): string {
  const n = Math.max(0, (st.asked[id] ?? 1) - 1)
  const a = careById(id).thanks
  return a[n % a.length]
}

// ---- state transitions (pure) ----------------------------------------------

export function recordAsked(now: number, st: CareState, id: CareId): CareState {
  return {
    ...st,
    asked: { ...st.asked, [id]: (st.asked[id] ?? 0) + 1 },
    lastAskAt: now,
    lastOpenAskAt: careById(id).setting === 'openSpace' ? now : st.lastOpenAskAt
  }
}

export function recordDone(now: number, st: CareState, id: CareId): CareState {
  return { ...st, lastDone: { ...st.lastDone, [id]: now } }
}

/** "Later": ask again after a fraction of this need's own interval. No other effect. */
export function recordLater(now: number, st: CareState, id: CareId): CareState {
  return { ...st, snoozedUntil: { ...st.snoozedUntil, [id]: now + careById(id).everyMin * 60 * CARE_TUNING.snoozeShare } }
}

/** "Not today": never ask for this again this session. The creature is not sad about it. */
export function recordDismissed(st: CareState, id: CareId): CareState {
  return st.dismissed.includes(id) ? st : { ...st, dismissed: [...st.dismissed, id] }
}

// ---- the journal (見聞冊) --------------------------------------------------

export interface JournalEntry {
  id: CareId
  place: string
  /** session seconds */
  at: number
}
