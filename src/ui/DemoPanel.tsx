import React, { useEffect } from 'react'
import { useStore, Stage } from '../store'
import { CARE, CareId } from '../lib/care'
import { GAZE_LINES } from '../lib/gaze'

const STAGES: Stage[] = [
  'descent', 'approach', 'deskIntro', 'ask', 'working', 'estimateReached', 'overtime', 'outing', 'ending'
]

/** Hidden dev panel, toggled with `D`. See README > Demo shortcuts. */
export default function DemoPanel() {
  const open = useStore((s) => s.devPanelOpen)
  const toggle = useStore((s) => s.toggleDevPanel)
  const timeScale = useStore((s) => s.timeScale)
  const setTimeScale = useStore((s) => s.setTimeScale)
  const setStage = useStore((s) => s.setStage)
  const quality = useStore((s) => s.quality)
  const setQuality = useStore((s) => s.setQuality)
  const autoQuality = useStore((s) => s.autoQuality)
  const setAutoQuality = useStore((s) => s.setAutoQuality)
  const resolutionScale = useStore((s) => s.resolutionScale)
  const setResolutionScale = useStore((s) => s.setResolutionScale)
  const gpuClass = useStore((s) => s.gpuClass)
  const gpuRenderer = useStore((s) => s.gpuRenderer)
  const lightGrade = useStore((s) => s.lightGrade)
  const setLightGrade = useStore((s) => s.setLightGrade)
  const debugOverlays = useStore((s) => s.debugOverlays)
  const toggleDebugOverlays = useStore((s) => s.toggleDebugOverlays)
  const beginOvertime = useStore((s) => s.beginOvertime)
  const stage = useStore((s) => s.stage)
  const setDescentProgressOverride = useStore((s) => s.setDescentProgressOverride)
  const descentProgressOverride = useStore((s) => s.descentProgressOverride)
  const showRealAssetTest = useStore((s) => s.showRealAssetTest)
  const askCare = useStore((s) => s.askCare)
  const say = useStore((s) => s.say)
  const careRequest = useStore((s) => s.careRequest)
  const sessionSeconds = useStore((s) => s.sessionSeconds)
  const simulateClutter = useStore((s) => s.simulateClutter)
  const toggleSimulateClutter = useStore((s) => s.toggleSimulateClutter)
  const toggleRealAssetTest = useStore((s) => s.toggleRealAssetTest)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'd' && !e.metaKey && !e.ctrlKey) toggle()
      if (e.code === 'Enter' && open) {
        const idx = STAGES.indexOf(stage)
        setStage(STAGES[Math.min(STAGES.length - 1, idx + 1)])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, stage])

  if (!open) return null

  return (
    <div
      className="clickable panel-glass fade-text"
      style={{ position: 'absolute', top: 60, right: 18, width: 230, padding: 14, fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <div style={{ opacity: 0.6, letterSpacing: '0.08em' }}>DEV PANEL — D to close</div>

      <Row label="time scale">
        {[1, 30, 300].map((n) => (
          <Chip key={n} active={timeScale === n} onClick={() => setTimeScale(n)}>
            {n}x
          </Chip>
        ))}
      </Row>

      <Row label="quality">
        {(['low', 'medium', 'high', 'ultra'] as const).map((q) => (
          <Chip
            key={q}
            active={quality === q}
            onClick={() => {
              setAutoQuality(false)
              setResolutionScale(1)
              setQuality(q)
            }}
          >
            {q}
          </Chip>
        ))}
        <Chip active={autoQuality} onClick={() => setAutoQuality(!autoQuality)}>
          auto
        </Chip>
      </Row>
      <div style={{ opacity: 0.6, fontSize: 11, margin: '-4px 0 6px', lineHeight: 1.35 }}>
        {gpuClass}: {(gpuRenderer ?? 'unknown').replace(/^ANGLE \((.*?), (.*?) \(.*$/, '$2').slice(0, 44)} · scale {resolutionScale.toFixed(2)}
      </div>

      <Row label="light grade">
        {(['day', 'sunset', 'night'] as const).map((g) => (
          <Chip key={g} active={lightGrade === g} onClick={() => setLightGrade(g)}>
            {g}
          </Chip>
        ))}
      </Row>

      <Row label="">
        <Chip active={debugOverlays} onClick={toggleDebugOverlays}>
          debug overlays
        </Chip>
      </Row>

      <Row label="">
        <Chip active={false} onClick={beginOvertime}>
          force overtime
        </Chip>
      </Row>

      {stage === 'descent' && (
        <>
          <div style={{ opacity: 0.6 }}>descent progress (screenshots):</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {[
              ['space', 0.05],
              ['approaching', 0.2],
              ['clouds', 0.42],
              ['below clouds', 0.65],
              ['arrival', 0.9],
              ['live', null]
            ].map(([label, p]) => (
              <Chip key={label as string} active={descentProgressOverride === p} onClick={() => setDescentProgressOverride(p as number | null)}>
                {label}
              </Chip>
            ))}
          </div>
        </>
      )}

      <div style={{ opacity: 0.6 }}>gaze dwell — one spot stared at for five minutes (lib/gaze.ts):</div>
      <Row label="">
        <Chip active={false} onClick={() => say(GAZE_LINES[0])}>gaze reminder</Chip>
      </Row>
      <div style={{ opacity: 0.5, fontSize: 10 }}>?gaze=8 shortens the dwell for a demo</div>
      <div style={{ opacity: 0.6 }}>body care — creature asks now{stage !== 'working' && stage !== 'overtime' ? ' (jump to working first)' : ''}:</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {CARE.map((c) => (
          <Chip key={c.id} active={careRequest === c.id} onClick={() => askCare(c.id as CareId, sessionSeconds)}>
            {c.id}{c.setting === 'openSpace' ? ' ◐' : ''}
          </Chip>
        ))}
      </div>
      <Row label="">
        <Chip active={simulateClutter} onClick={toggleSimulateClutter}>
          scan finds clutter
        </Chip>
      </Row>
      <div style={{ opacity: 0.5, fontSize: 10 }}>◐ = needs open space (island returns after the scan)</div>

      <Row label="">
        <Chip active={showRealAssetTest} onClick={toggleRealAssetTest}>
          real-asset POC
        </Chip>
      </Row>

      <div style={{ opacity: 0.6 }}>jump to stage:</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {STAGES.map((s) => (
          <Chip key={s} active={stage === s} onClick={() => setStage(s)}>
            {s}
          </Chip>
        ))}
      </div>
      <div style={{ opacity: 0.5, fontSize: 10 }}>Enter = advance one step</div>
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      {label && <span style={{ opacity: 0.6, minWidth: 64 }}>{label}</span>}
      {children}
    </div>
  )
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: active ? 'rgba(255,255,255,0.22)' : 'transparent',
        border: '1px solid rgba(255,255,255,0.3)',
        borderRadius: 8,
        color: 'rgba(255,255,255,0.85)',
        padding: '3px 7px',
        fontSize: 10.5,
        cursor: 'pointer'
      }}
    >
      {children}
    </button>
  )
}
