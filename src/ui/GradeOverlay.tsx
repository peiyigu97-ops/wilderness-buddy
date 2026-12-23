import { useStore } from '../store'
import { lightGradeSettings } from '../shaders/paletteTypes'

/**
 * A full-frame colour wash sitting between the render and the UI.
 *
 * The owner's note was that colour and light did not move together: warm sunset light on a green daytime
 * ground, a peach sky with blue-grey shadows. The key light, the sky, the fog, the exposure and the
 * ground/water tints were moved into one per-grade record (shaders/palette.ts); this is the last layer of
 * that: a very soft wash that lifts the warm light into the highlights at sunset and sinks the night into
 * ultramarine, blended so it never flattens the image. It touches only the 3D — the UI layer is above it.
 *
 * Kept out of the WebGL pipeline on purpose: a CSS blend is exact, costs nothing, and cannot break the
 * post-processing chain (which has form on this machine — see postprocessing/Effects.tsx).
 */
export default function GradeOverlay() {
  const grade = useStore((s) => s.lightGrade)
  const settings = lightGradeSettings[grade]
  return (
    <div
      aria-hidden
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 5,
        pointerEvents: 'none',
        background: settings.overlay,
        mixBlendMode: settings.overlayBlend,
        transition: 'background 900ms ease, opacity 900ms ease'
      }}
    />
  )
}
