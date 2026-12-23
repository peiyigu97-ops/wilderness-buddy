import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import { LABEL_SHAPE, labelPhase, placeLabel } from '../lib/placeLabel'

/**
 * The destination's name, drawn on in space as the planet turns it under the camera:
 * a dot on the place, a thin line out to a short baseline, the name on the baseline.
 * Same hairline language as the guidance pins (CLAUDE.md: ~1px, white, slightly reduced).
 *
 * Everything is driven from `placeLabel`, which DescentScene updates every frame (the site's
 * projected position and the descent's progress), by writing styles straight onto the elements.
 * No React state is involved, so it costs nothing per frame and tracks the planet exactly.
 */
export default function PlaceLabel() {
  const destination = useStore((s) => s.destination)
  const root = useRef<HTMLDivElement>(null)
  const dot = useRef<HTMLDivElement>(null)
  const line = useRef<SVGPathElement>(null)
  const text = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const el = root.current
      if (!el) return
      if (!placeLabel.ready) {
        el.style.opacity = '0'
        return
      }
      const f = labelPhase(placeLabel.p)
      el.style.transform = `translate(${placeLabel.x.toFixed(1)}px, ${placeLabel.y.toFixed(1)}px)`
      el.style.opacity = String(f.hold)
      if (dot.current) dot.current.style.opacity = String(f.dot)
      // the path has pathLength="1", so one number is the share drawn
      if (line.current) line.current.style.strokeDashoffset = String(1 - f.line)
      if (text.current) {
        text.current.style.opacity = String(f.text)
        // the name drifts up a few px as it arrives, like it is settling onto the line
        text.current.style.transform = `translateY(${((1 - f.text) * 5).toFixed(2)}px)`
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const { rise, baseline } = LABEL_SHAPE
  // local coordinates: the dot is at (0, 0); the SVG's y axis points down, so "up" is negative
  const d = `M 0 0 L ${rise} ${-rise} L ${rise + baseline} ${-rise}`

  return (
    <div ref={root} style={{ position: 'absolute', left: 0, top: 0, opacity: 0, pointerEvents: 'none', willChange: 'transform, opacity' }}>
      <svg width={rise + baseline + 4} height={rise + 4} style={{ position: 'absolute', left: -2, top: -(rise + 2), overflow: 'visible' }}>
        <g transform={`translate(2 ${rise + 2})`}>
          <path
            ref={line}
            d={d}
            pathLength={1}
            fill="none"
            stroke="rgba(255,255,255,0.7)"
            strokeWidth={1}
            strokeDasharray={1}
            strokeDashoffset={1}
          />
        </g>
      </svg>
      <div
        ref={dot}
        style={{
          position: 'absolute',
          left: -3,
          top: -3,
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: 'rgba(255,255,255,0.85)',
          boxShadow: '0 0 10px 2px rgba(255,255,255,0.35)',
          opacity: 0
        }}
      />
      <div
        ref={text}
        className="fade-text"
        style={{
          position: 'absolute',
          left: rise + 8,
          bottom: rise + 7,
          whiteSpace: 'nowrap',
          opacity: 0,
          // a tight dark halo on top of .fade-text's soft one: the name crosses pale land and cloud
          textShadow: '0 0 5px rgba(0,0,0,0.6), 0 1px 12px rgba(0,0,0,0.45)'
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 500, letterSpacing: '0.02em' }}>{destination.name}</div>
        <div style={{ fontSize: 10.5, opacity: 0.65, letterSpacing: '0.12em', textTransform: 'uppercase', marginTop: 2 }}>{destination.country}</div>
      </div>
    </div>
  )
}
