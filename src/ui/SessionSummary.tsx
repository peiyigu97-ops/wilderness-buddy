import { useMemo } from 'react'
import { useStore, SessionRecord } from '../store'
import { islandOutline } from '../lib/islandOutline'

/**
 * The end-of-session page.
 *
 * Two things, both of them the user's own history rather than a score:
 *
 *  - the flat world map, painted in at every place they have landed on. A place lights up the first
 *    time it is finished and glows a little stronger each time they come back to it; the island's own
 *    coastline (the same trace the corner indicator uses) is stamped in the header, so the page is
 *    anchored to today's place.
 *  - planned vs actual, one bar per session, above the line for longer than planned and below it for
 *    shorter. This is the "put the estimate and the real thing next to each other, without judging"
 *    beat of the plan, so there is no average, no streak, no score and no colour that means "bad" —
 *    coral and teal are the palette's warm/cool pair, not a verdict.
 *
 * The UI language is the one in style.css: dark glass, hairline borders, pill buttons, the same Inter.
 */

const BIOME_COLOR: Record<string, string> = {
  temperate: '#7fd06a',
  boreal: '#59b08a',
  tropical: '#2fd6a8',
  arid: '#e8b070',
  alpine: '#a3b8f0',
  coastal: '#54c8e8',
  steppe: '#cfd46a',
  subpolar: '#b3c8ff'
}

/** equirectangular: the same projection the Earth's texture uses */
const project = (lat: number, lon: number) => ({ x: ((lon + 180) / 360) * 100, y: ((90 - lat) / 180) * 100 })

/**
 * A soft pool of colour behind the creature, per light grade. The grade's own sky is deliberately restrained (the LUT
 * takes the sunset's horizon to a pale beige), which on this page read as grey; the glow is the pastel the references
 * have there: cloud pink at the bottom-left, a little warmth up the left edge. Night keeps the stars and gets none.
 */
const GLOW: Record<string, string> = {
  // all of them sit ABOVE and to the LEFT of the creature (x 23-43 %, y 61-96 % of the page): a pink glow on top of a
  // pink creature made it vanish, so nothing coloured is laid over that box
  day: 'radial-gradient(48% 40% at 12% 40%, rgba(255,170,205,0.34), rgba(255,170,205,0) 72%)',
  sunset: 'radial-gradient(52% 44% at 10% 38%, rgba(255,120,120,0.62), rgba(255,120,120,0) 72%), radial-gradient(46% 34% at 40% 10%, rgba(255,186,120,0.46), rgba(255,186,120,0) 72%)',
  night: 'radial-gradient(48% 40% at 14% 42%, rgba(120,110,255,0.30), rgba(120,110,255,0) 72%)'
}

export default function SessionSummary() {
  const open = useStore((s) => s.summaryOpen)
  const close = useStore((s) => s.closeSummary)
  const sessions = useStore((s) => s.sessions)
  const regionName = useStore((s) => s.regionName)
  const creatureSpeaking = useStore((s) => s.creatureSpeaking)
  const grade = useStore((s) => s.lightGrade)
  const destination = useStore((s) => s.destination)
  const outline = useMemo(() => islandOutline(), [])

  if (!open) return null

  const today = sessions[sessions.length - 1]
  const diff = today ? Math.round((today.actualMinutes - today.estimatedMinutes) * 10) / 10 : 0
  // one entry per place, so the map counts places rather than sessions
  const places = new Map<string, { lat: number; lon: number; biome: string; visits: number; name: string }>()
  for (const s of sessions) {
    const p = places.get(s.destId)
    if (p) p.visits++
    else places.set(s.destId, { lat: s.lat, lon: s.lon, biome: s.biome, visits: 1, name: s.place })
  }

  return (
    // A PAGE, not a floating card: it fills the whole view. The left of it is left open on purpose: the creature is
    // still standing there (the 3D canvas underneath, at the desk spot), so the page has it in it. The dark grade
    // runs from almost clear on the left to nearly opaque on the right, where the words and the map sit.
    // The container ignores the pointer, and only its content takes it, so the creature can still be reached.
    <div
      className="summary-page"
      style={{
        position: 'absolute',
        inset: 0,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 0.42fr) minmax(0, 0.58fr)',
        gridTemplateRows: 'auto minmax(0, 1fr) auto',
        columnGap: 'clamp(24px, 3vw, 56px)',
        padding: 'clamp(22px, 4.2vh, 52px) clamp(26px, 4vw, 76px)',
        boxSizing: 'border-box',
        overflow: 'auto',
        pointerEvents: 'none',
        background:
          GLOW[grade] + ', ' +
          'linear-gradient(180deg, rgba(24,40,160,0.50) 0%, rgba(24,40,160,0.18) 15%, rgba(24,40,160,0) 28%), linear-gradient(90deg, rgba(24,40,160,0) 0%, rgba(24,40,160,0) 40%, rgba(28,44,176,0.42) 62%, rgba(28,44,176,0.58) 100%)',
        animation: 'wbFade 700ms ease both'
      }}
    >
      {/* ---- header: today's island, today's place, across the whole page ----------------------- */}
      <div className="rise-in" style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 20, pointerEvents: 'auto' }}>
        <svg width={72} height={72} viewBox="0 0 100 100" style={{ flex: 'none', opacity: 0.95 }}>
          <defs>
            <linearGradient id="sumIsland" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#3fa6c8" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#e8e07a" stopOpacity="0.55" />
            </linearGradient>
          </defs>
          <path d={outline.path} fill="url(#sumIsland)" stroke="rgba(255,255,255,0.75)" strokeWidth={1.1} strokeLinejoin="round" />
        </svg>
        <div style={{ flex: 1 }}>
          <div className="caption" style={{ marginBottom: 5 }}>Session complete</div>
          <div className="fade-text" style={{ fontSize: 'clamp(20px, 2.4vh, 28px)', fontWeight: 500, letterSpacing: '0.01em' }}>
            {regionName}
          </div>
          <div className="tiny" style={{ marginTop: 4 }}>
            {today ? `${sessions.length} session${sessions.length === 1 ? '' : 's'} · ${places.size} place${places.size === 1 ? '' : 's'}` : 'your first session'}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="caption" style={{ marginBottom: 6 }}>Planned · worked</div>
          <div className="fade-text" style={{ fontSize: 'clamp(18px, 2.2vh, 26px)', fontWeight: 450, fontVariantNumeric: 'tabular-nums' }}>
            {today ? `${Math.round(today.estimatedMinutes)} · ${today.actualMinutes.toFixed(1).replace(/\.0$/, '')} min` : '—'}
          </div>
          <div className="tiny" style={{ marginTop: 4 }}>
            {today && diff !== 0 ? `${Math.abs(diff).toFixed(1).replace(/\.0$/, '')} min ${diff > 0 ? 'longer' : 'shorter'} than planned` : 'right on the estimate'}
          </div>
        </div>
      </div>

      {/* ---- left: the creature's own page. Nothing here covers it; its last line sits above it. ---- */}
      <div style={{ gridColumn: 1, gridRow: 2, alignSelf: 'end', justifySelf: 'center', marginBottom: 'calc(40vh - 30px)' }}>
        {creatureSpeaking && (
          <div className="panel-glass fade-text rise-in" style={{ padding: '13px 22px', fontSize: 15, lineHeight: 1.45, textAlign: 'center', maxWidth: 360 }}>
            {creatureSpeaking}
          </div>
        )}
      </div>

      {/* ---- right: where you have been, and how long you stayed -------------------------------------- */}
      <div style={{ gridColumn: 2, gridRow: 2, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 'clamp(14px, 2.4vh, 26px)', pointerEvents: 'auto', paddingTop: 'clamp(12px, 2.4vh, 28px)' }}>
        {/* the map keeps its 2:1 (the dots are placed in % of it), and is as wide as the page allows */}
        <div className="rise-in" style={{ width: 'min(100%, calc((100vh - 330px) * 2))' }}>
          <WorldMap places={[...places.values()]} today={destination.id} />
        </div>
        <div className="rise-in" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(180px, 0.42fr)', gap: 24, flex: 1, minHeight: 130, alignItems: 'stretch' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, minHeight: 0 }}>
            <div className="caption">Planned vs actual · minutes</div>
            <GrowthChart sessions={sessions} />
          </div>
          <div className="tiny" style={{ lineHeight: 1.6, alignSelf: 'end', paddingBottom: 26 }}>
            Each bar is one finished session: above the line you stayed longer than you planned, below it you
            stopped sooner. The island fills the same way while you work.
          </div>
        </div>
      </div>

      <div style={{ gridColumn: 2, gridRow: 3, display: 'flex', justifyContent: 'flex-end', paddingTop: 18, pointerEvents: 'auto' }}>
        <button className="pill is-primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  )
}

/** The flat world map, painted in where the user has been. */
function WorldMap({ places, today }: { places: { lat: number; lon: number; biome: string; visits: number; name: string }[]; today: string }) {
  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: '2 / 1',
        borderRadius: 20,
        overflow: 'hidden',
        background: '#102a8c',
        border: '1px solid rgba(255,255,255,0.28)',
        boxShadow: '0 24px 60px -24px rgba(8,16,70,0.7), inset 0 0 40px rgba(20,40,140,0.45)'
      }}
    >
      {/* the planet's own day map, knocked far back so it reads as a map, not as a screenshot */}
      <img
        src="/assets/earth/earth_day_4096.jpg"
        alt=""
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', filter: 'saturate(1.25) brightness(0.95) contrast(1.06)' }}
      />
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(60,90,230,0.55), rgba(31,47,163,0.55))', mixBlendMode: 'multiply' }} />

      {/* graticule, in the thin-line language of the guidance pins */}
      <svg viewBox="0 0 360 180" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} preserveAspectRatio="none">
        {[-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150].map((lon) => (
          <line key={lon} x1={(lon + 180) * 2} y1={0} x2={(lon + 180) * 2} y2={180} stroke="rgba(255,255,255,0.16)" strokeWidth={0.6} />
        ))}
        {[-60, -30, 0, 30, 60].map((lat) => (
          <line key={lat} x1={0} y1={(90 - lat) * 2} x2={360} y2={(90 - lat) * 2} stroke="rgba(255,255,255,0.16)" strokeWidth={0.6} />
        ))}
      </svg>

      {/* painted in: one soft pool of colour per place, brighter for a place visited more than once */}
      {places.map((p) => {
        const at = project(p.lat, p.lon)
        const c = BIOME_COLOR[p.biome] ?? '#8fd0a0'
        const size = 84 + Math.min(50, p.visits * 14)
        return (
          <div key={p.name + p.lat + p.lon} title={p.name}>
            <div
              style={{
                position: 'absolute',
                left: `${at.x}%`,
                top: `${at.y}%`,
                width: size,
                height: size,
                transform: 'translate(-50%, -50%)',
                borderRadius: '50%',
                background: `radial-gradient(circle, ${c}${p.visits > 1 ? 'ff' : 'e6'} 0%, ${c}77 40%, transparent 72%)`,
                mixBlendMode: 'screen',
                filter: 'blur(3px)'
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: `${at.x}%`,
                top: `${at.y}%`,
                width: 9,
                height: 9,
                transform: 'translate(-50%, -50%)',
                borderRadius: '50%',
                background: '#fff',
                boxShadow: `0 0 14px 4px ${c}`
              }}
            />
          </div>
        )
      })}

      {/* today's place gets the one ring, so the page says which dot is the session that just ended */}
      {(() => {
        const here = places.find((p) => p.name === today) ?? places[places.length - 1]
        if (!here) return null
        const at = project(here.lat, here.lon)
        return (
          <div
            style={{
              position: 'absolute',
              left: `${at.x}%`,
              top: `${at.y}%`,
              width: 34,
              height: 34,
              transform: 'translate(-50%, -50%)',
              borderRadius: '50%',
              border: '1.5px solid rgba(255,255,255,0.95)',
              animation: 'wbPulse 2.6s ease-out infinite'
            }}
          />
        )
      })()}

      <div className="caption" style={{ position: 'absolute', left: 16, bottom: 14 }}>
        {places.length} place{places.length === 1 ? '' : 's'} explored
      </div>
    </div>
  )
}

/** One bar per session, planned time as the centre line. */
function GrowthChart({ sessions }: { sessions: SessionRecord[] }) {
  const last = sessions.slice(-14)
  const devs = last.map((s) => s.actualMinutes - s.estimatedMinutes)
  if (!last.length) {
    return (
      <div className="panel-soft" style={{ flex: 1, display: 'grid', placeItems: 'center', minHeight: 140 }}>
        <div className="tiny" style={{ textAlign: 'center', padding: 20 }}>
          Your first session is this one.
          <br />
          After a few, this is where they line up.
        </div>
      </div>
    )
  }
  const W = 320
  const H = 200
  const padX = 6
  const padTop = 16
  const padBottom = 16
  const mid = padTop + (H - padTop - padBottom) / 2
  const amp = (H - padTop - padBottom) / 2
  const scale = Math.max(8, ...devs.map((d) => Math.abs(d)))
  const slot = (W - padX * 2) / Math.max(6, last.length)
  const barW = Math.min(24, slot * 0.58)

  return (
    <div className="panel-soft" style={{ flex: 1, padding: '10px 12px 6px', display: 'flex', flexDirection: 'column', minHeight: 140 }}>
      <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} preserveAspectRatio="none">
        <defs>
          <linearGradient id="wbShorter" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6fe0c0" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#6fe0c0" stopOpacity="0.35" />
          </linearGradient>
          <linearGradient id="wbLonger" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff9a7a" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#ff9a7a" stopOpacity="0.95" />
          </linearGradient>
        </defs>
        {/* the centre line: what "planned" means */}
        <line x1={padX} y1={mid} x2={W - padX} y2={mid} stroke="rgba(255,255,255,0.28)" strokeWidth={0.9} strokeDasharray="1 4" />
        {last.map((s, i) => {
          const d = devs[i]
          const x = padX + slot * (i + 0.5)
          const h = Math.max(1.5, (Math.abs(d) / scale) * amp)
          const up = d >= 0
          const y = up ? mid - h : mid
          return (
            <g key={s.at + '' + i}>
              <rect
                x={x - barW / 2}
                y={y}
                width={barW}
                height={h}
                rx={barW / 2}
                fill={up ? 'url(#wbLonger)' : 'url(#wbShorter)'}
              />
              <title>
                {s.place}: planned {Math.round(s.estimatedMinutes)} min, worked {s.actualMinutes.toFixed(1).replace(/\.0$/, '')} min
              </title>
            </g>
          )
        })}
      </svg>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }} className="tiny">
        <span>stopped sooner</span>
        <span>{`±${Math.round(scale)} min`}</span>
        <span>stayed longer</span>
      </div>
    </div>
  )
}
