import { useEffect } from 'react'
import { useStore } from '../store'
import { GAZE_LINE_SECONDS, GAZE_LINES, gazeReset, gazeSample, gazeStart } from '../lib/gaze'

/**
 * Watches where the user is looking (the pointer, here — see lib/gaze.ts) and, after one fixation has
 * lasted the dwell time, lets the creature say one gentle, indirect line. It never moves the stage, never
 * opens a request and never takes focus: it is a sentence in the same voice as everything else, and the
 * user can ignore it (CLAUDE.md red lines 1, 3, 4).
 *
 * `?gaze=<seconds>` shortens the dwell for demos and captures; the default is five minutes.
 */
const DWELL_OVERRIDE = (() => {
  const v = new URLSearchParams(location.search).get('gaze')
  const n = Number(v)
  return v !== null && Number.isFinite(n) && n > 0 ? n : undefined
})()

export default function GazeWatch() {
  useEffect(() => {
    let st = gazeStart(performance.now())
    let line = 0
    const say = useStore.getState().say

    const speak = () => {
      const s = useStore.getState()
      // Only while the session is actually running, and never on top of another conversation: the
      // creature already speaks at the opening, at the estimate and when it asks for the body.
      if (s.stage !== 'working' || s.careRequest || s.creatureSpeaking) {
        // this fixation never counted (wrong moment): clear it completely, and start again when the moment is right
        st = gazeReset(st, performance.now(), true)
        return
      }
      const text = GAZE_LINES[line % GAZE_LINES.length]
      line += 1
      say(text)
      window.setTimeout(() => {
        // clear it only if it is still OUR line: a care request or the estimate question may have replaced it
        if (useStore.getState().creatureSpeaking === text) useStore.getState().say(null)
      }, GAZE_LINE_SECONDS * 1000)
    }

    const sample = (x: number, y: number) => {
      const r = gazeSample(st, x, y, performance.now(), DWELL_OVERRIDE)
      st = r.state
      if (r.fire) speak()
    }

    const onMove = (e: PointerEvent) => sample(e.clientX / window.innerWidth, e.clientY / window.innerHeight)
    // A still hand sends no pointermove at all, so the fixation is re-sampled on a quiet tick: without this
    // the one case the feature exists for (not moving) could never reach the dwell time.
    let x = 0.5
    let y = 0.5
    const tick = window.setInterval(() => sample(x, y), 1000)
    const onSample = (e: PointerEvent) => {
      x = e.clientX / window.innerWidth
      y = e.clientY / window.innerHeight
      onMove(e)
    }
    // any real input restarts the fixation clock
    const reset = () => {
      st = gazeReset(st, performance.now())
    }

    window.addEventListener('pointermove', onSample, { passive: true })
    window.addEventListener('pointerdown', reset)
    window.addEventListener('keydown', reset)
    // a new stage is a new situation (the session starts, the estimate question opens, an outing begins):
    // the fixation in progress belongs to the old one and must not carry over
    const unsub = useStore.subscribe((s, prev) => {
      if (s.stage !== prev.stage) st = gazeReset(st, performance.now(), true)
    })
    return () => {
      unsub()
      window.clearInterval(tick)
      window.removeEventListener('pointermove', onSample)
      window.removeEventListener('pointerdown', reset)
      window.removeEventListener('keydown', reset)
    }
  }, [])

  return null
}
