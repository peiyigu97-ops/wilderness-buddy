import { create } from 'zustand'
import { Destination } from './world/destinations'
import { setIslandProfile } from './world/islandProfile'
import { pickDestination, readRecent, rememberRecent, readQuery, Pick } from './lib/destination'
import { CareId, CareState, JournalEntry, emptyCareState, careById, recordAsked, recordDone, recordLater, recordDismissed } from './lib/care'
import { GateState, gateStart, gateAccept, gatePass, gateBlock, gateRescan, gateDecline, SafetyId } from './lib/safetyGate'
import { Quality, GpuClass, QUALITY_ORDER, classifyGpu, initialTier, maxTier, readGpuRenderer } from './lib/quality'

/** One finished session, as the end-of-session page needs it. No content, no keystrokes, no score. */
export interface SessionRecord {
  place: string
  destId: string
  lat: number
  lon: number
  biome: string
  /** what the user set out to do */
  estimatedMinutes: number
  /** the time terrain's fill plus any overtime, in minutes */
  actualMinutes: number
  /** epoch ms */
  at: number
}

const SESSIONS_KEY = 'wb.sessions.v2'

function loadSessions(): SessionRecord[] {
  try {
    const raw = window.localStorage.getItem(SESSIONS_KEY)
    if (!raw) return []
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list
      .filter((r) => r && typeof r.lat === 'number' && typeof r.lon === 'number' && typeof r.estimatedMinutes === 'number')
      .slice(-60) as SessionRecord[]
  } catch {
    // private window / storage disabled: the page still works, it just starts empty
    return []
  }
}

function saveSessions(list: SessionRecord[]): void {
  try {
    window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(list))
  } catch {
    /* ignore */
  }
}

/**
 * The session's destination, rolled ONCE at module load — outside React, so
 * StrictMode's doubled effects cannot roll twice. Everything that depends on the
 * place (the Earth's orientation, the label, the island, the light grade) reads
 * this one record, so they cannot disagree.
 */
function rollInitialDestination(): Pick {
  const q = readQuery()
  const pick = pickDestination({ exclude: readRecent(), forceId: q.dest, hourUtc: q.hour })
  rememberRecent(pick.destination.id)
  // the island's shape and composition belong to the place: switch BEFORE any scene reads the height field
  setIslandProfile(pick.destination.id)
  return pick
}
const initialPick = rollInitialDestination()

/**
 * The starting quality tier, decided ONCE at module load from the GPU the browser really gave us.
 * `?quality=low|medium|high|ultra` forces a tier (used by the capture scripts and for A/B checks) and
 * switches the frame-rate governor off, so a forced tier stays what it says.
 */
function rollInitialQuality(): { tier: Quality; ceiling: Quality; gpu: GpuClass; renderer: string | null; auto: boolean } {
  const renderer = readGpuRenderer()
  const gpu = classifyGpu(renderer)
  let forced: Quality | null = null
  try {
    const v = new URLSearchParams(window.location.search).get('quality')
    if (v && (QUALITY_ORDER as string[]).includes(v)) forced = v as Quality
  } catch {
    /* ignore */
  }
  return { tier: forced ?? initialTier(gpu), ceiling: forced ?? maxTier(gpu), gpu, renderer, auto: forced === null }
}
const initialQuality = rollInitialQuality()

export type Stage =
  | 'descent'       // A: space -> clouds -> arrival
  | 'approach'      // B: creature walks in from distance, ends close-up smiling
  | 'deskIntro'     // C: cut to desk passthrough, region card + terrain outline appear
  | 'ask'           // D: creature asks task + duration, user answers by (simulated) voice
  | 'working'       // E+F: terrain fills, creature breathes near monitor
  | 'estimateReached' // G: terrain full, "Finished" / "A little more time"
  | 'overtime'      // G-cont: outline expands
  | 'outing'        // H:  the user agreed to move AND confirmed the space is safe; the island fades back in
  | 'ending'        // J: calm ending, collection

export type LightGrade = 'day' | 'sunset' | 'night'
export type { Quality } from './lib/quality'
export type Expression = 'neutral' | 'curious' | 'wanting' | 'happy' | 'sleepy'

interface VoiceExchange {
  task: string
  minutes: number
}

interface State {
  stage: Stage
  setStage: (s: Stage) => void

  // demo / dev controls
  timeScale: number // 1, 30, 300
  setTimeScale: (n: number) => void
  devPanelOpen: boolean
  toggleDevPanel: () => void
  quality: Quality
  setQuality: (q: Quality) => void
  /** what the browser's WebGL actually runs on, read once at start (see lib/quality.ts for why this matters) */
  gpuRenderer: string | null
  gpuClass: GpuClass
  /** the highest tier the frame-rate governor may reach on this GPU */
  qualityCeiling: Quality
  /** the governor's resolution multiplier on the tier's dpr cap, 0.6..1 */
  resolutionScale: number
  setResolutionScale: (s: number) => void
  /** false once the user picks a tier by hand (or the URL forces one): the governor then leaves it alone */
  autoQuality: boolean
  setAutoQuality: (on: boolean) => void
  lightGrade: LightGrade
  setLightGrade: (g: LightGrade) => void
  debugOverlays: boolean
  toggleDebugOverlays: () => void

  // session
  /** the place this session landed on — see rollInitialDestination */
  destination: Destination
  /** 32-bit seed derived from the place id: the same place always grows the same island */
  islandSeed: number
  /** real sun elevation at the place at session start, degrees */
  solarElevation: number
  /** ... and its azimuth, clockwise from north — together they aim the Earth's terminator */
  solarAzimuth: number
  /** dev: roll a different place. Sets every derived field in one update. */
  rerollDestination: (id?: string) => void
  regionName: string
  estimateMinutes: number
  elapsedSeconds: number
  overtimeSeconds: number
  isOvertime: boolean
  addElapsed: (dt: number) => void
  setEstimate: (minutes: number) => void
  beginOvertime: () => void
  voice: VoiceExchange | null
  setVoice: (v: VoiceExchange) => void

  // creature
  expression: Expression
  setExpression: (e: Expression) => void
  creatureSpeaking: string | null
  say: (line: string | null) => void

  /**
   * Seconds since the working session began. Unlike `elapsedSeconds` (the time terrain, which is
   * capped at the estimate and only runs in working/overtime) this never stops and is never
   * capped: a person still needs water an hour after the estimate they gave. Scaled by the dev
   * panel's time-scale so a demo can compress an afternoon.
   */
  sessionSeconds: number
  tickSession: (dt: number) => void

  // ---- body care (lib/care.ts) ------------------------------------------------
  /** what the creature is asking for right now, or null */
  careRequest: CareId | null
  care: CareState
  /** the journal: where the creature got to through the user's body */
  journal: JournalEntry[]
  /** the open-space gate; the island may only come back when it is 'ready' */
  gate: GateState
  /** the creature asks for `id` now (only the scheduler calls this) */
  askCare: (id: CareId, sessionSeconds: number) => void
  /** the user did it */
  careDone: (sessionSeconds: number) => void
  /** "later" */
  careLater: (sessionSeconds: number) => void
  /** "not today" */
  careDismiss: () => void
  gateAccept: () => void
  /** the simulated scan passed / failed one check */
  gatePass: (id: SafetyId) => void
  gateBlock: (id: SafetyId) => void
  gateRescan: () => void
  gateDecline: () => void
  /** dev: make the simulated room scan find clutter on its first run, to show the blocked path */
  simulateClutter: boolean
  toggleSimulateClutter: () => void

  /**
   * Which way the user is looking on the island, in degrees about the standing spot (0 = the opening
   * view, 90 = turned right, 270 = turned left). On a headset this is the head's yaw; here it is
   * the mouse (drag) or the arrow keys. A pure input — it moves nothing by itself.
   */
  viewYaw: number
  setViewYaw: (deg: number) => void
  /** head pitch in degrees, 0 = the resting look slightly down; positive looks up. Clamped. */
  viewPitch: number
  setViewPitch: (deg: number) => void
  /** dev-only: pin the outing clock (seconds since the outing began) for deterministic screenshots */
  outingSecondsOverride: number | null
  setOutingSecondsOverride: (t: number | null) => void
  /** the outing is over, the island goes away again */
  endOuting: () => void

  muted: boolean
  toggleMuted: () => void

  collection: string[]
  addToCollection: (name: string) => void

  /**
   * Every finished session, oldest first. The summary page's map and its planned-vs-actual chart are
   * both drawn from this, and it is kept in localStorage so it survives a reload: "how my estimates
   * compare with the time I actually work" only means anything across many sessions.
   * Nothing typed, nothing captured — place, estimate, elapsed time, timestamp (CLAUDE.md privacy rule).
   */
  sessions: SessionRecord[]
  /** the end-of-session page is open (it can be closed; it never blocks anything) */
  summaryOpen: boolean
  /** record this session once and open the summary */
  finishSession: () => void
  closeSummary: () => void

  lastActivityAt: number
  touchActivity: () => void

  // dev-only: freeze the descent cinematic at a specific progress (0..1) for screenshots
  descentProgressOverride: number | null
  setDescentProgressOverride: (p: number | null) => void
  /** true once the opening descent's island has been drawn once off-screen (DescentScene pre-roll) */
  descentWarm: boolean
  setDescentWarm: (v: boolean) => void

  // dev-only: freeze the wilderness <-> work handover at a specific progress
  // (0 = island framing, 1 = work framing) so screenshots are deterministic
  // regardless of frame rate. Same reason descentProgressOverride exists.
  handoverProgressOverride: number | null
  setHandoverProgressOverride: (p: number | null) => void
  // dev-only: freeze the creature's walk-in (0 = far behind its standing spot,
  // 1 = standing). Its real walk is clamped per frame, so in a ~5 fps headless
  // browser it takes ten seconds; a capture script pins it instead.
  walkInProgressOverride: number | null
  setWalkInProgressOverride: (p: number | null) => void

  // dev-only: real-CC0-asset proof of concept view, see RealAssetsTestScene
  showRealAssetTest: boolean
  toggleRealAssetTest: () => void
}

export const useStore = create<State>((set, get) => ({
  stage: 'descent',
  setStage: (s) => set({ stage: s }),

  timeScale: 1,
  setTimeScale: (n) => set({ timeScale: n }),
  devPanelOpen: false,
  toggleDevPanel: () => set((s) => ({ devPanelOpen: !s.devPanelOpen })),
  quality: initialQuality.tier,
  setQuality: (q) => set({ quality: q }),
  gpuRenderer: initialQuality.renderer,
  gpuClass: initialQuality.gpu,
  qualityCeiling: initialQuality.ceiling,
  resolutionScale: 1,
  setResolutionScale: (s) => set({ resolutionScale: s }),
  autoQuality: initialQuality.auto,
  setAutoQuality: (on) => set({ autoQuality: on }),
  lightGrade: initialPick.grade,
  setLightGrade: (g) => set({ lightGrade: g }),
  debugOverlays: false,
  toggleDebugOverlays: () => set((s) => ({ debugOverlays: !s.debugOverlays })),

  destination: initialPick.destination,
  islandSeed: initialPick.seed,
  solarElevation: initialPick.solarElevation,
  solarAzimuth: initialPick.solarAzimuth,
  rerollDestination: (id) => {
    const pick = pickDestination({ exclude: readRecent(), forceId: id })
    setIslandProfile(pick.destination.id)
    rememberRecent(pick.destination.id)
    set({
      destination: pick.destination,
      islandSeed: pick.seed,
      solarElevation: pick.solarElevation,
      solarAzimuth: pick.solarAzimuth,
      lightGrade: pick.grade,
      regionName: `${pick.destination.name}, ${pick.destination.country}`
    })
  },
  // Derived from the destination. Kept as a plain string so HUD.tsx (the region
  // card and the collection line) keeps working unchanged.
  regionName: `${initialPick.destination.name}, ${initialPick.destination.country}`,
  estimateMinutes: 45,
  elapsedSeconds: 0,
  overtimeSeconds: 0,
  isOvertime: false,
  addElapsed: (dt) =>
    set((s) => {
      const estimateSec = s.estimateMinutes * 60
      if (s.isOvertime) {
        return { overtimeSeconds: s.overtimeSeconds + dt }
      }
      const elapsed = Math.min(estimateSec, s.elapsedSeconds + dt)
      return { elapsedSeconds: elapsed }
    }),
  setEstimate: (minutes) => set({ estimateMinutes: minutes }),
  beginOvertime: () => set({ isOvertime: true }),
  voice: null,
  setVoice: (v) => set({ voice: v, estimateMinutes: v.minutes }),

  expression: 'neutral',
  setExpression: (e) => set({ expression: e }),
  creatureSpeaking: null,
  say: (line) => set({ creatureSpeaking: line }),

  sessionSeconds: 0,
  tickSession: (dt) => set((s) => ({ sessionSeconds: s.sessionSeconds + dt })),
  careRequest: null,
  care: emptyCareState(),
  journal: [],
  gate: gateStart(),
  askCare: (id, now) => set((s) => ({ careRequest: id, care: recordAsked(now, s.care, id), gate: gateStart() })),
  careDone: (now) =>
    set((s) => {
      const id = s.careRequest
      if (!id) return {}
      return {
        careRequest: null,
        care: recordDone(now, s.care, id),
        journal: [...s.journal, { id, place: careById(id).place, at: now }]
      }
    }),
  careLater: (now) =>
    set((s) => {
      const id = s.careRequest
      return id ? { careRequest: null, care: recordLater(now, s.care, id), gate: gateStart() } : {}
    }),
  careDismiss: () =>
    set((s) => {
      const id = s.careRequest
      return id ? { careRequest: null, care: recordDismissed(s.care, id), gate: gateStart() } : {}
    }),
  gateAccept: () => set((s) => ({ gate: gateAccept(s.gate) })),
  gatePass: (id) => set((s) => ({ gate: gatePass(s.gate, id) })),
  gateBlock: (id) => set((s) => ({ gate: gateBlock(s.gate, id) })),
  gateRescan: () => set((s) => ({ gate: gateRescan(s.gate) })),
  gateDecline: () => set((s) => (s.careRequest ? { gate: gateDecline() } : {})),
  simulateClutter: false,
  toggleSimulateClutter: () => set((s) => ({ simulateClutter: !s.simulateClutter })),
  viewYaw: 0,
  setViewYaw: (deg) => set({ viewYaw: ((deg % 360) + 360) % 360 }),
  viewPitch: 0,
  setViewPitch: (deg) => set({ viewPitch: Math.max(-35, Math.min(30, deg)) }),
  outingSecondsOverride: null,
  setOutingSecondsOverride: (t) => set({ outingSecondsOverride: t }),
  endOuting: () => set({ stage: 'working', careRequest: null, gate: gateStart(), viewYaw: 0, viewPitch: 0 }),

  muted: false,
  toggleMuted: () => set((s) => ({ muted: !s.muted })),

  collection: [],
  addToCollection: (name) => set((s) => ({ collection: [...s.collection, name] })),

  sessions: loadSessions(),
  summaryOpen: false,
  finishSession: () =>
    set((s) => {
      // the time actually spent on the task: the filled part of the terrain plus whatever ran past the
      // estimate. Both are in session seconds (already scaled by the demo's time-scale).
      const actualMinutes = Math.round(((s.elapsedSeconds + s.overtimeSeconds) / 60) * 10) / 10
      const record: SessionRecord = {
        place: s.regionName,
        destId: s.destination.id,
        lat: s.destination.lat,
        lon: s.destination.lon,
        biome: s.destination.biome,
        estimatedMinutes: s.estimateMinutes,
        actualMinutes,
        at: Date.now()
      }
      const sessions = [...s.sessions, record].slice(-60)
      saveSessions(sessions)
      return { sessions, summaryOpen: true, collection: s.collection.includes(s.regionName) ? s.collection : [...s.collection, s.regionName] }
    }),
  closeSummary: () => set({ summaryOpen: false }),

  lastActivityAt: Date.now(),
  touchActivity: () => set({ lastActivityAt: Date.now() }),

  descentProgressOverride: null,
  setDescentProgressOverride: (p) => set({ descentProgressOverride: p }),
  descentWarm: false,
  setDescentWarm: (v) => set({ descentWarm: v }),

  handoverProgressOverride: null,
  setHandoverProgressOverride: (p) => set({ handoverProgressOverride: p }),

  walkInProgressOverride: null,
  setWalkInProgressOverride: (p) => set({ walkInProgressOverride: p }),

  showRealAssetTest: false,
  toggleRealAssetTest: () => set((s) => ({ showRealAssetTest: !s.showRealAssetTest }))
}))

// Dev builds only: lets the Playwright capture scripts in scripts/ drive the
// store directly (jump to a stage, freeze a handover). Stripped from production
// by Vite, where import.meta.env.DEV is false.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __store: typeof useStore }).__store = useStore
}

export function elapsedShare(): number {
  const s = useStore.getState()
  const estimateSec = s.estimateMinutes * 60
  if (estimateSec <= 0) return 0
  return Math.min(1, s.elapsedSeconds / estimateSec)
}

export function overtimeShare(): number {
  const s = useStore.getState()
  // normalize overtime growth against the original estimate, capped for visual sanity
  const estimateSec = Math.max(60, s.estimateMinutes * 60)
  return Math.min(1, s.overtimeSeconds / (estimateSec * 0.6))
}
