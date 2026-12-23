import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'

type SceneGroup = 'descent' | 'session'

function groupOf(stage: string): SceneGroup {
  if (stage === 'descent') return 'descent'
  // approach and every work stage are ONE mounted stage (SessionStage), whose
  // wilderness <-> work handover is the transition itself. Fading to black over
  // it would put a blink on top of the very thing that is meant to be
  // continuous.
  return 'session'
}

/**
 * A short, deliberate cut-to-black-and-back whenever the active top-level
 * scene component actually swaps (a different mounted <Scene/> = a hard
 * camera snap with no in-between frames). Without this, switching from the
 * outdoor approach scene (free orbit camera, could be anywhere) to the desk
 * scene (fixed close framing) is one jarring instant jump — this hides that
 * jump under a brief fade instead, which reads as an intentional scene
 * change rather than a bug. The opening descent -> approach handoff is
 * exempted: its camera path is hand-tuned to already land exactly where the
 * approach scene starts (see DescentScene's final phase vs. DestinationScene's
 * initial camera set), so a fade there would just dim a transition that is
 * already seamless.
 */
export default function SceneFade() {
  const stage = useStore((s) => s.stage)
  const prevGroup = useRef<SceneGroup | null>(null)
  const [opacity, setOpacity] = useState(0)
  const timers = useRef<number[]>([])

  useEffect(() => {
    const group = groupOf(stage)
    const prev = prevGroup.current
    prevGroup.current = group

    if (prev === null) return // first mount, nothing to transition from
    if (prev === group) return // same scene component, no cut happening
    if (prev === 'descent' && group === 'session') return // already hand-matched, see comment above

    timers.current.forEach(clearTimeout)
    timers.current = []

    // snap to black immediately (covers the frame where the old scene
    // unmounts and the new one mounts), hold briefly, then ease back out
    setOpacity(1)
    timers.current.push(
      window.setTimeout(() => setOpacity(0), 140) as unknown as number
    )
  }, [stage])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#05060a',
        opacity,
        pointerEvents: 'none',
        transition: opacity === 0 ? 'opacity 650ms ease-out' : 'opacity 60ms linear',
        zIndex: 40
      }}
    />
  )
}
