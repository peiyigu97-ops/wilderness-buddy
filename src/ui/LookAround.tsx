import { useEffect, useRef } from 'react'
import { useStore } from '../store'

/**
 * Turning your head, on a desktop: drag, or the left / right arrow keys. On a Vision Pro this
 * is the head's own yaw and none of this exists.
 *
 * It only listens on an OUTING, when the island is the whole picture around the user. On the
 * arrival the camera is directed, and while working the real desk is the picture: a stray drag
 * must not turn a world they cannot see.
 *
 * Dragging inertia: the heading keeps a little momentum after release, so it feels like turning
 * your head rather than dragging a poster. (CLAUDE.md: "smooth camera control with inertia".)
 */
export default function LookAround() {
  const stage = useStore((s) => s.stage)
  // Only on an outing. The arrival is a directed shot (the camera must stay where it was put, or
  // a stray drag turns the opening toward the open sea); the user's head only becomes the camera
  // once they are standing in the returned wilderness.
  const active = stage === 'outing'
  const vel = useRef(0)
  const dragging = useRef(false)
  const lastX = useRef(0)

  useEffect(() => {
    if (!active) return
    const set = useStore.getState().setViewYaw
    const yaw = () => useStore.getState().viewYaw
    const setPitch = useStore.getState().setViewPitch
    const pitch = () => useStore.getState().viewPitch

    const down = (e: PointerEvent) => {
      // ignore presses on UI (buttons, panels): only the open scene turns the head
      if ((e.target as HTMLElement | null)?.closest?.('button, .panel-glass, .clickable')) return
      dragging.current = true
      lastX.current = e.clientX
      vel.current = 0
    }
    const move = (e: PointerEvent) => {
      if (!dragging.current) return
      const dx = e.clientX - lastX.current
      lastX.current = e.clientX
      // dragging right turns the view LEFT, as when you drag a scene (the world follows the hand)
      const d = -dx * 0.22
      vel.current = d
      set(yaw() + d)
      // dragging down looks up, like pulling the scene toward you; clamped in the store
      setPitch(pitch() + (e.movementY ?? 0) * 0.18)
    }
    const up = () => {
      dragging.current = false
    }
    const key = (e: KeyboardEvent) => {
      if (e.code === 'ArrowRight') set(yaw() + 6)
      if (e.code === 'ArrowLeft') set(yaw() - 6)
      if (e.code === 'ArrowUp') setPitch(pitch() + 4)
      if (e.code === 'ArrowDown') setPitch(pitch() - 4)
    }

    let raf = 0
    const tick = () => {
      if (!dragging.current && Math.abs(vel.current) > 0.01) {
        vel.current *= 0.93
        set(yaw() + vel.current)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    window.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('keydown', key)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('keydown', key)
    }
  }, [active])

  return null
}
