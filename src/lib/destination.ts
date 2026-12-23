import { DESTINATIONS, Destination } from '../world/destinations'

/**
 * Picking the session's destination — the "刷地图" roll.
 *
 * Kept free of React and of the store so it can be unit-tested in node and so
 * the store can call it exactly once at module load. (Rolling inside an effect
 * would roll twice under StrictMode.)
 *
 * The light grade is NOT random: it is derived from the real sun elevation at
 * the chosen place at the moment of the session. A random grade would show a
 * night island over a sunlit Earth; this way the planet's terminator, the sky
 * and the island all agree because they are all about the same real sun.
 */
export type GradeKey = 'day' | 'sunset' | 'night'

/**
 * Where the sun is at (lat, lon) at `date`: elevation above the horizon and
 * azimuth clockwise from north, both in degrees. Low precision (about half a
 * degree), plenty for picking a light grade and for aiming the Earth's terminator.
 */
export function solarPosition(latDeg: number, lonDeg: number, date: Date): { elevation: number; azimuth: number } {
  const rad = Math.PI / 180
  const dayOfYear = (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86400000
  const hoursUTC = date.getUTCHours() + date.getUTCMinutes() / 60
  // declination and equation of time, Spencer-style approximations
  const g = (2 * Math.PI * (dayOfYear - 1 + (hoursUTC - 12) / 24)) / 365
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g)) // minutes
  const solarTime = hoursUTC * 60 + eot + 4 * lonDeg // minutes
  const hourAngle = (solarTime / 4 - 180) * rad
  const lat = latDeg * rad
  const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle)
  const elevation = Math.asin(Math.max(-1, Math.min(1, sinEl))) / rad
  // azimuth from north, clockwise (east = 90): atan2 of the sun's east and north components
  const east = -Math.cos(decl) * Math.sin(hourAngle)
  const north = Math.sin(decl) * Math.cos(lat) - Math.cos(decl) * Math.sin(lat) * Math.cos(hourAngle)
  const azimuth = (Math.atan2(east, north) / rad + 360) % 360
  return { elevation, azimuth }
}

/** Sun elevation in degrees at (lat, lon) at `date`. */
export const solarElevation = (latDeg: number, lonDeg: number, date: Date) => solarPosition(latDeg, lonDeg, date).elevation

/**
 * The direction TO the sun in the descent's landing frame, where the site is at
 * the origin facing +Y, north is -Z and east is +X (the frame lib/siteQuat.ts
 * builds). Because the Earth is oriented by that same frame, this is also the sun
 * direction for the whole planet, so the terminator is where it really is.
 */
export function sunDirection(elevationDeg: number, azimuthDeg: number): [number, number, number] {
  const rad = Math.PI / 180
  const e = elevationDeg * rad
  const a = azimuthDeg * rad
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)]
}

/** -4..10 degrees covers dawn, dusk and golden hour; the sunset palette suits both ends. */
export function gradeFor(elevationDeg: number): GradeKey {
  return elevationDeg < -4 ? 'night' : elevationDeg < 10 ? 'sunset' : 'day'
}

export { mulberry32, hashString } from './rng'
import { hashString } from './rng'

export interface Pick {
  destination: Destination
  seed: number
  solarElevation: number
  solarAzimuth: number
  grade: GradeKey
  at: number
}

/**
 * How often each kind of light should come up, as a share of sessions. These are
 * shares of the GRADE, not weights per place: at any instant roughly half the
 * planet is in night, so weighting individual places lets the numerous night
 * places drown out the few that happen to be at golden hour. The grade is
 * chosen first and then a place within it, so the mix is what is written here
 * whenever that light exists somewhere on Earth.
 */
const GRADE_SHARE: Record<GradeKey, number> = { day: 0.5, sunset: 0.4, night: 0.1 }

/**
 * Pick a destination: first the kind of light, by GRADE_SHARE, then a place with
 * that light, uniformly, excluding recently shown ids. A grade nobody is in
 * right now is skipped and its share is shared out among the rest.
 * `rand` is injectable so tests are deterministic; in the app it is Math.random —
 * the one deliberately unseeded call.
 */
export function pickDestination(opts: { now?: Date; rand?: () => number; exclude?: string[]; forceId?: string; hourUtc?: number } = {}): Pick {
  const now = opts.now ?? new Date()
  if (opts.hourUtc !== undefined) {
    now.setUTCHours(Math.floor(opts.hourUtc), Math.round((opts.hourUtc % 1) * 60), 0, 0)
  }
  const rand = opts.rand ?? Math.random
  const exclude = new Set(opts.exclude ?? [])

  const scored = DESTINATIONS.map((d) => {
    const sun = solarPosition(d.lat, d.lon, now)
    return { d, el: sun.elevation, az: sun.azimuth, grade: gradeFor(sun.elevation) }
  })

  let chosen = opts.forceId ? scored.find((s) => s.d.id === opts.forceId) : undefined
  if (!chosen) {
    const pool = scored.filter((s) => !exclude.has(s.d.id))
    const candidates = pool.length ? pool : scored

    // the grades that actually exist right now, with their shares renormalised
    const byGrade = (g: GradeKey) => candidates.filter((s) => s.grade === g)
    const live = (['day', 'sunset', 'night'] as GradeKey[]).filter((g) => byGrade(g).length > 0)
    const total = live.reduce((sum, g) => sum + GRADE_SHARE[g], 0)
    let r = rand() * total
    let grade = live[live.length - 1]
    for (const g of live) {
      r -= GRADE_SHARE[g]
      if (r <= 0) {
        grade = g
        break
      }
    }
    const inGrade = byGrade(grade)
    chosen = inGrade[Math.min(inGrade.length - 1, Math.floor(rand() * inGrade.length))]
  }
  return { destination: chosen.d, seed: hashString(chosen.d.id), solarElevation: chosen.el, solarAzimuth: chosen.az, grade: chosen.grade, at: now.getTime() }
}

/** The last few ids shown, so consecutive sessions differ. Storage may be unavailable; never throw. */
const RECENT_KEY = 'wb.recent.v1'
export function readRecent(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
export function rememberRecent(id: string, keep = 6) {
  try {
    const next = [id, ...readRecent().filter((x) => x !== id)].slice(0, keep)
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    /* private window / storage blocked: the roll still works, it just can't avoid repeats */
  }
}

/** Dev overrides: ?dest=<id>  ?hour=<UTC hour, may be fractional>. */
export function readQuery(): { dest?: string; hour?: number } {
  try {
    const q = new URLSearchParams(window.location.search)
    const hour = q.get('hour')
    return { dest: q.get('dest') ?? undefined, hour: hour !== null && !Number.isNaN(Number(hour)) ? Number(hour) : undefined }
  } catch {
    return {}
  }
}
