import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import { careById, thanksLine } from '../lib/care'
import { outingDone, MOVE_START } from '../lib/outing'

/**
 * Controls while the wilderness is back around the user.
 *
 * Deliberately almost nothing on screen. There is no counter, no bar, no "3 of 4": the user is
 * standing in a room moving their body, and a number to read is the opposite of that. The only UI
 * is a way home, always there and always free, and one line of thanks from the creature when the
 * shared movement has run its course.
 *
 * Heading back early is not a failure and is not treated as one: the creature says the same
 * thank-you either way (CLAUDE.md red lines 1, 3, 4).
 */
export default function OutingControls() {
  const stage = useStore((s) => s.stage)
  const request = useStore((s) => s.careRequest)
  const care = useStore((s) => s.care)
  const sessionSeconds = useStore((s) => s.sessionSeconds)
  const say = useStore((s) => s.say)
  const setExpression = useStore((s) => s.setExpression)
  const careDone = useStore((s) => s.careDone)
  const endOuting = useStore((s) => s.endOuting)
  const clockStart = useRef<number | null>(null)
  const thanked = useRef(false)

  // The outing's own clock for the UI (the scene keeps its own for the animation; they start together).
  useEffect(() => {
    if (stage !== 'outing') {
      clockStart.current = null
      thanked.current = false
      return
    }
    clockStart.current = performance.now()
    thanked.current = false
    setExpression('curious')
    const id = window.setInterval(() => {
      if (clockStart.current === null) return
      const ov = useStore.getState().outingSecondsOverride
      const t = ov ?? (performance.now() - clockStart.current) / 1000
      if (t > MOVE_START - 0.5 && !thanked.current && t < MOVE_START + 1.5) {
        // the movement is about to begin: an invitation, not an instruction
        say('Shall we?')
        setExpression('wanting')
      }
      if (outingDone(t) && !thanked.current) {
        thanked.current = true
        setExpression('happy')
        say(request ? thanksLine(care, request) : 'That was lovely. Thank you for playing with me.')
      }
    }, 400)
    return () => window.clearInterval(id)
  }, [stage])

  if (stage !== 'outing') return null

  const home = () => {
    setExpression('happy')
    say(request ? thanksLine(care, request) : 'Thank you for coming with me.')
    // the thing the creature asked for was done: that goes in the journal
    careDone(sessionSeconds)
    window.setTimeout(() => say(null), 2600)
    endOuting()
  }

  return (
    <div className="pill-group" style={{ position: 'absolute', left: '50%', bottom: 38, transform: 'translateX(-50%)' }}>
      <button className="clickable pill is-primary" onClick={home} title={request ? careById(request).place : undefined}>
        Head back to my desk
      </button>
    </div>
  )
}
