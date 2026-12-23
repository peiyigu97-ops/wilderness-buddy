// Single source of truth for the palette in CLAUDE.md, as JS + GLSL.
export const palette = {
  ultramarine: '#1f2fa3',
  grassDark: '#1e7a3a',
  grassMid: '#3fa33a',
  grassLight: '#b4d64a',
  cloudPink: '#f2a0b8',
  creaturePink: '#f58cb0',
  creatureCoral: '#ff8f6a',
  warmBeige: '#d8d5c6',
  deepSlate: '#23262b',
  glowYellow: '#ffe070',
  glowCoral: '#ff6b5e',
  glowBlue: '#5bb8f0',
  glowGreen: '#5fd068'
}

/**
 * One light grade = one look, and every surface reads from the same record: key light, sky, fog,
 * exposure, and the tint the ground and the sea take from that light.
 *
 * The owner's note was that the scene had light and colour but they did not belong to each other: the
 * sun was warm at sunset while the ground stayed its daytime green, the sky was lilac while the shadows
 * were blue-grey. So a grade now moves all of it together — a warmer, lower key light takes the ground
 * warm with it, the shadows take the sky's colour, the fog matches the sky's horizon, and exposure is
 * set per grade instead of at a global 1.0.
 */
export const lightGradeSettings = {
  day: {
    sky: ['#bfe3ff', '#4a7fd6'],
    sun: '#fff3d6',
    fog: '#cfe6f4',
    fogNear: 11,
    fogFar: 62,
    keyColor: '#ffeccb',
    keyIntensity: 5.2,
    ambient: '#9fc6e8',
    exposure: 1.75,
    /** how bright the HDRI sky is behind the island */
    background: 1.6,
    /** how much the HDRI lights the island: lower = deeper shadows, more contrast */
    env: 0.55,
    /** what the ground and the sea are multiplied by, so their colour belongs to this light */
    terrainTint: '#fff4e0',
    waterTint: '#ffffff',
    /** colour of the sun/moon glint on the water */
    sunColor: '#fff3d6',
    /** a full-screen colour wash, blended softly over the render (see ui/GradeOverlay.tsx) */
    overlay: 'none',
    overlayBlend: 'soft-light' as const,
    /** colour of the whole frame, straight onto the canvas (a CSS filter, so it cannot break the GL chain) */
    canvasFilter: 'none'
  },
  sunset: {
    sky: ['#ffb27a', '#8e9be8'],
    sun: '#ffb07a',
    fog: '#f2a877',
    fogNear: 9,
    fogFar: 54,
    keyColor: '#ffa060',
    keyIntensity: 5.6,
    ambient: '#5b5aa8',
    exposure: 1.7,
    // the HDRI's own sky is what turned the descent into one flat mauve: keep it as light, show less of it
    background: 0.95,
    env: 0.60,
    // warm light, violet shadow: the ground takes the sun's colour, not its daytime green
    terrainTint: '#ffe2c4',
    waterTint: '#b9c8ee',
    sunColor: '#ffcf9c',
    overlay: 'none',
    overlayBlend: 'soft-light' as const,
    canvasFilter: 'none'
  },
  night: {
    sky: ['#0b1340', '#01030f'],
    sun: '#bcd0ff',
    fog: '#1b2c66',
    fogNear: 7,
    fogFar: 44,
    keyColor: '#7f9dff',
    keyIntensity: 2.4,
    ambient: '#243069',
    exposure: 3.9,
    background: 1.1,
    env: 1.0,
    // moonlight: the ground keeps its greens only as far as the blue light allows
    terrainTint: '#7d92ff',
    waterTint: '#8fa4ff',
    sunColor: '#d6e4ff',
    overlay: 'none',
    overlayBlend: 'soft-light' as const,
    canvasFilter: 'none'
  }
} as const
