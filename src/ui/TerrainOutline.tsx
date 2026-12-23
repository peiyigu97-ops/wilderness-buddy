import { useEffect, useRef, useState } from 'react'
import { useStore, elapsedShare, overtimeShare } from '../store'
import { islandOutline } from '../lib/islandOutline'
import { islandLightMap } from '../lib/islandLight'

/**
 * The time indicator (CLAUDE.md: "the terrain is the only time indicator").
 *
 * The silhouette is the island the user actually landed on (`lib/islandOutline.ts`). The light that fills it
 * is painted with the island's own height field (`lib/islandLight.ts`): the shore lights first and the ridge
 * last, so the edge of the light follows the ground instead of sliding up as a straight scan line. The area
 * lit equals the elapsed share of the estimate — the fill is a clock, the terrain only decides its shape.
 *
 * No numbers, no colour change to red: overtime only eases the outline outward with a soft halo.
 */

// land colours, low → high. Read like a diorama seen from above: pale shallows, green slopes, sunlit tops.
const STOPS: [number, [number, number, number]][] = [
  [0.0, [0x3f, 0xa6, 0xc8]],
  [0.45, [0x5f, 0xd0, 0x68]],
  [1.0, [0xe8, 0xe0, 0x7a]]
]
const WARM = [0xff, 0xe9, 0xa8] // the last stretch of the session warms very slightly

function ramp(t: number): [number, number, number] {
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1]
      const [b, cb] = STOPS[i]
      const f = (t - a) / (b - a)
      return [ca[0] + (cb[0] - ca[0]) * f, ca[1] + (cb[1] - ca[1]) * f, ca[2] + (cb[2] - ca[2]) * f]
    }
  }
  return STOPS[STOPS.length - 1][1]
}

export default function TerrainOutline({ size = 92 }: { size?: number }) {
  const [share, setShare] = useState(0)
  const [overtime, setOvertime] = useState(0)
  const stage = useStore((s) => s.stage)
  const raf = useRef<number>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const lastLevel = useRef(-1)
  const outline = islandOutline()
  const map = islandLightMap()
  const res = map.res

  // one reusable buffer: the raster is repainted whenever the light level moves, not once per frame
  const off = useRef<{ c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null>(null)
  if (!off.current) {
    const c = document.createElement('canvas')
    c.width = res
    c.height = res
    off.current = { c, ctx: c.getContext('2d')! }
  }

  useEffect(() => {
    const tick = () => {
      setShare(elapsedShare())
      setOvertime(overtimeShare())
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => raf.current && cancelAnimationFrame(raf.current)
  }, [])

  useEffect(() => {
    const cv = canvas.current
    const scratch = off.current
    if (!cv || !scratch) return
    const level = map.levelFor(share)
    // 0.0015 of the whole session: below this the edge would not visibly move, and the raster is 25k cells
    if (Math.abs(level - lastLevel.current) < 0.0015) return
    lastLevel.current = level

    const { c: src, ctx: ic } = scratch
    const img = ic.createImageData(res, res)
    const px = img.data
    const warm = Math.max(0, Math.min(1, (share - 0.8) / 0.2)) * 0.5
    const band = 0.055 // width of the bright lip, in normalised height
    // near the estimate the whole island is lit and the lip would collapse onto the summit as a white dot
    const lipFade = 1 - Math.min(1, share * 1.15)

    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const idx = j * res + i
        const h = map.height[idx]
        const o = idx * 4
        if (h < 0) { px[o + 3] = 0; continue }
        const t = h / (map.peak || 1)
        if (t <= level) {
          const [r, g, b] = ramp(t)
          // the leading edge glows a little, like light that has just reached the ground
          const d = level - t
          const lip = d < band ? (1 - d / band) * 0.55 * lipFade : 0
          px[o] = r + (255 - r) * lip + (WARM[0] - r) * warm * (1 - lip)
          px[o + 1] = g + (255 - g) * lip + (WARM[1] - g) * warm * (1 - lip)
          px[o + 2] = b + (255 - b) * lip + (WARM[2] - b) * warm * (1 - lip)
          px[o + 3] = 0.82 * 255
        } else {
          // land still waiting: not a flat hole — it keeps a faint relief shading of its own (higher ground a
          // little paler), so the island reads as ground with the light not yet on it. 13% over the dark desk
          // plate read as a cut-out; this sits just above the background without competing with the lit part.
          const k = 0.35 + t * 0.65
          px[o] = 0x8a + (0xd0 - 0x8a) * k
          px[o + 1] = 0xa4 + (0xdd - 0xa4) * k
          px[o + 2] = 0xb6 + (0xe2 - 0xb6) * k
          px[o + 3] = 0.3 * 255
        }
      }
    }
    ic.putImageData(img, 0, 0)

    const ctx = cv.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, res, res)
    // clip to the traced coastline: the raster is sampled on its own grid, the path is the authority on the edge
    ctx.save()
    const s = res / 100
    ctx.setTransform(s, 0, 0, s, 0, 0)
    ctx.clip(new Path2D(outline.path))
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(src, 0, 0)
    ctx.restore()
  }, [share, outline.path, map, res])

  const visible = ['deskIntro', 'ask', 'working', 'estimateReached', 'overtime'].includes(stage)
  if (!visible) return null

  const expand = 1 + overtime * 0.16
  const halo = 2 + overtime * 9

  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      <canvas
        ref={canvas}
        width={res}
        height={res}
        style={{ width: size, height: size, display: 'block' }}
      />
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}
      >
        <defs>
          <filter id="islandGlow" x="-70%" y="-70%" width="240%" height="240%">
            <feGaussianBlur stdDeviation={halo} />
          </filter>
        </defs>

        <g
          style={{
            transformOrigin: '50px 50px',
            transform: `scale(${expand})`,
            transition: 'transform 900ms cubic-bezier(.2,.7,.2,1)'
          }}
        >
          {/* overtime: a soft halo that grows outward, no colour change, no alarm */}
          {overtime > 0.02 && (
            <path d={outline.path} fill="none" stroke="#ffe9a8" strokeOpacity={0.28 + overtime * 0.2} strokeWidth={2.2} filter="url(#islandGlow)" />
          )}

          {/* the coastline itself: one hairline, like the guidance pins */}
          <path d={outline.path} fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth={1.05} strokeLinejoin="round" />
          <path d={outline.path} fill="none" stroke="#a9d8ff" strokeOpacity={0.35} strokeWidth={2.4} style={{ filter: 'blur(2.6px)' }} />
        </g>
      </svg>
    </div>
  )
}
