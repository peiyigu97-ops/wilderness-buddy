import { useEffect, useState } from 'react'

/**
 * The thin-pin guidance-line language from CLAUDE.md: a small circular tag on
 * a thin vertical stem with a dot where it touches the surface. Positioned in
 * screen space (x/y in px, anchored bottom of the stem). Draws on, holds,
 * fades out.
 */
export default function GuidanceLine({
  x,
  y,
  height = 46,
  label,
  active,
  side = 'right'
}: {
  x: number
  y: number
  height?: number
  label: string
  active: boolean
  side?: 'left' | 'right'
}) {
  const [phase, setPhase] = useState<'in' | 'hold' | 'out' | 'hidden'>('hidden')

  useEffect(() => {
    if (active) {
      setPhase('in')
      const t1 = setTimeout(() => setPhase('hold'), 650)
      return () => clearTimeout(t1)
    } else if (phase !== 'hidden') {
      setPhase('out')
      const t2 = setTimeout(() => setPhase('hidden'), 500)
      return () => clearTimeout(t2)
    }
  }, [active])

  if (phase === 'hidden') return null
  const opacity = phase === 'in' ? 0 : phase === 'out' ? 0 : 1
  const stemHeight = phase === 'in' ? 0 : height

  return (
    <div style={{ position: 'absolute', left: x, top: y - height, pointerEvents: 'none', transition: 'opacity 0.5s ease' }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          bottom: 0,
          width: 1,
          height: stemHeight,
          background: 'rgba(255,255,255,0.55)',
          transition: 'height 0.6s cubic-bezier(.2,.7,.3,1)'
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: -2,
          bottom: -2,
          width: 4,
          height: 4,
          borderRadius: '50%',
          background: 'rgba(255,255,255,0.8)'
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: side === 'right' ? 6 : -6,
          top: -height,
          transform: side === 'right' ? 'translateX(0)' : 'translateX(-100%)',
          opacity,
          transition: 'opacity 0.4s ease 0.3s',
          whiteSpace: 'nowrap'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {side === 'left' && <Tag label={label} />}
          {side === 'right' && <Tag label={label} />}
        </div>
      </div>
    </div>
  )
}

function Tag({ label }: { label: string }) {
  return (
    <div
      style={{
        border: '1px solid rgba(255,255,255,0.45)',
        borderRadius: 999,
        padding: '3px 9px',
        fontSize: 10.5,
        letterSpacing: '0.04em',
        color: 'rgba(255,255,255,0.85)',
        background: 'rgba(10,12,18,0.25)',
        backdropFilter: 'blur(2px)'
      }}
    >
      {label}
    </div>
  )
}
