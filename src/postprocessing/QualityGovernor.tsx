import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useStore } from '../store'
import { TIERS, govern } from '../lib/quality'

/**
 * Applies the current tier + resolution scale to the renderer, and (while `autoQuality` is on) runs the
 * frame-rate governor: it averages frame times over a window and steps the resolution scale and then the
 * tier up or down with hysteresis (lib/quality.ts `govern`, unit-tested).
 *
 * Why here and not drei's <PerformanceMonitor>: that only moves a single 0..1 factor; we also need to
 * step the TIER (shadow map, MSAA, post stack), and to stay inside a per-GPU ceiling so an integrated GPU
 * can never be pushed up into a tier it cannot hold.
 *
 * Skips the first seconds (shader compiles and texture uploads make the first frames meaningless) and any
 * frame that was slower than 250 ms (a tab switch or a compile, not the scene's cost).
 */
const WARMUP_SECONDS = 4
const WINDOW_SECONDS = 2.5
/** after any change, wait this long before judging again: a new tier has its own warm-up */
const SETTLE_SECONDS = 3

export default function QualityGovernor() {
  const setDpr = useThree((s) => s.setDpr)
  const quality = useStore((s) => s.quality)
  const scale = useStore((s) => s.resolutionScale)

  // 1. apply: the tier's dpr cap times the governor's scale, never above the device's real ratio
  useEffect(() => {
    const device = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    const dpr = Math.max(0.5, Math.min(device, TIERS[quality].dprMax) * scale)
    setDpr(dpr)
  }, [quality, scale, setDpr])

  // 2. govern
  const acc = useRef({ t: 0, frames: 0, sum: 0, waitUntil: WARMUP_SECONDS })
  useFrame((state, delta) => {
    const st = useStore.getState()
    if (!st.autoQuality) return
    const a = acc.current
    const now = state.clock.elapsedTime
    if (now < a.waitUntil) return
    if (delta > 0.25) return
    a.t += delta
    a.frames++
    a.sum += delta
    if (a.t < WINDOW_SECONDS) return
    const avgFps = a.frames / a.sum
    a.t = 0
    a.frames = 0
    a.sum = 0
    const next = govern({ tier: st.quality, scale: st.resolutionScale }, avgFps, st.qualityCeiling)
    if (next.tier !== st.quality || next.scale !== st.resolutionScale) {
      if (next.tier !== st.quality) st.setQuality(next.tier)
      if (next.scale !== st.resolutionScale) st.setResolutionScale(next.scale)
      a.waitUntil = now + SETTLE_SECONDS
      if (typeof console !== 'undefined') console.info(`[quality] ${avgFps.toFixed(0)} fps -> tier ${next.tier}, scale ${next.scale}`)
    }
  })

  return null
}
