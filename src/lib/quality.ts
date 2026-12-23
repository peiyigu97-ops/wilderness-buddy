/**
 * Quality tiers and the GPU check that picks the first one.
 *
 * Why this exists: Chrome silently runs WebGL on the Intel iGPU of a hybrid laptop (even when the page
 * asks for 'high-performance'), so the same scene ran at ~10 fps there and ~150 fps on the RTX 4070 of
 * the same machine. The app cannot choose the GPU, so it has to (a) find out which one it got and
 * (b) scale itself. Every number a tier controls is in ONE table here so a tier is a single decision.
 *
 * Pure functions only (no three / React): scripts/test-quality.mjs runs them under plain node.
 */

export type Quality = 'low' | 'medium' | 'high' | 'ultra'
export const QUALITY_ORDER: Quality[] = ['low', 'medium', 'high', 'ultra']

export interface TierSettings {
  /** the highest device-pixel-ratio the canvas may use (the governor can go below it, never above) */
  dprMax: number
  /** key-light shadow map; 0 = no cast shadows at all */
  shadowMap: 0 | 1024 | 2048 | 4096
  /** EffectComposer multisample count (0 = SMAA only). Only tiers that show an extra frame buffer cost. */
  msaa: 0 | 4 | 8
  /** screen-space ambient occlusion, god rays, graded colour, tilt-shift: the AAA post stack */
  postStack: 'minimal' | 'standard' | 'full'
  /** fraction of the leaf cards in the shipped tree models that are drawn (1 = every shipped leaf) */
  foliage: number
  /**
   * Screen-space ambient occlusion. 'off' | 'half' | 'full' resolution. Measured on the RTX 4070 at
   * 1600x900: +0.75 ms at half, +1.3 ms at full (medium quality). Never on below the 'full' stack.
   */
  ao: 'off' | 'half' | 'full'
}

export const TIERS: Record<Quality, TierSettings> = {
  low: { dprMax: 1, shadowMap: 0, msaa: 0, postStack: 'minimal', foliage: 0.5, ao: 'off' },
  medium: { dprMax: 1.25, shadowMap: 1024, msaa: 0, postStack: 'standard', foliage: 0.75, ao: 'off' },
  high: { dprMax: 1.75, shadowMap: 2048, msaa: 4, postStack: 'full', foliage: 1, ao: 'half' },
  ultra: { dprMax: 2, shadowMap: 4096, msaa: 8, postStack: 'full', foliage: 1, ao: 'full' }
}

export type GpuClass = 'discrete' | 'integrated' | 'software' | 'unknown'

const ARC = /\barc(\(tm\))?\s*[ab]\d{3}/ // Intel Arc discrete cards: "Arc(TM) A770" (the iGPU "Arc Graphics" has no model digits)

/** Classify the string WEBGL_debug_renderer_info gives (e.g. "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 ...)"). */
export function classifyGpu(renderer: string | null | undefined): GpuClass {
  if (!renderer) return 'unknown'
  const r = renderer.toLowerCase()
  if (/swiftshader|llvmpipe|software|microsoft basic|softpipe/.test(r)) return 'software'
  // integrated first: "Intel(R) Iris Xe" / "UHD Graphics" / Apple / Adreno / Mali / Radeon(TM) Graphics (APU, no model digits)
  if (/intel/.test(r) && !ARC.test(r)) return 'integrated'
  if (/apple m\d|apple gpu|adreno|mali-|powervr|videocore/.test(r)) return 'integrated'
  if (/radeon\(tm\) graphics|radeon graphics|vega \d+ graphics/.test(r) && !/\brx\b/.test(r)) return 'integrated'
  if (/nvidia|geforce|rtx|quadro|radeon rx|radeon pro|rx \d{3,4}/.test(r) || ARC.test(r)) return 'discrete'
  return 'unknown'
}

/** The tier to start on. Conservative on anything that is not clearly a discrete GPU. */
export function initialTier(gpu: GpuClass): Quality {
  switch (gpu) {
    case 'discrete':
      return 'high'
    case 'integrated':
      return 'low'
    case 'software':
      return 'low'
    default:
      return 'medium'
  }
}

/** Where the runtime governor may go: a discrete GPU may reach ultra, an integrated one never goes above medium. */
export function maxTier(gpu: GpuClass): Quality {
  return gpu === 'discrete' ? 'ultra' : gpu === 'integrated' || gpu === 'software' ? 'medium' : 'high'
}

export const stepTier = (q: Quality, dir: 1 | -1, ceiling: Quality = 'ultra'): Quality => {
  const i = QUALITY_ORDER.indexOf(q) + dir
  const c = QUALITY_ORDER.indexOf(ceiling)
  return QUALITY_ORDER[Math.max(0, Math.min(c, i))]
}

/**
 * The governor's decision from a rolling window of frame times (ms). Pure so it can be tested.
 *   - below `lowFps` for the whole window  -> lower the resolution scale first, then the tier
 *   - above `highFps` for the whole window -> raise the resolution scale first, then the tier
 * `scale` is a multiplier on the tier's dprMax in [minScale, 1].
 */
export interface GovernorState {
  tier: Quality
  scale: number
}
export const GOVERNOR = { lowFps: 40, highFps: 56, minScale: 0.6, scaleStep: 0.15 }

export function govern(s: GovernorState, avgFps: number, ceiling: Quality): GovernorState {
  if (avgFps < GOVERNOR.lowFps) {
    if (s.scale > GOVERNOR.minScale + 1e-6) return { tier: s.tier, scale: Math.max(GOVERNOR.minScale, +(s.scale - GOVERNOR.scaleStep).toFixed(3)) }
    const lower = stepTier(s.tier, -1, ceiling)
    return lower === s.tier ? s : { tier: lower, scale: 1 }
  }
  if (avgFps > GOVERNOR.highFps) {
    if (s.scale < 1 - 1e-6) return { tier: s.tier, scale: Math.min(1, +(s.scale + GOVERNOR.scaleStep).toFixed(3)) }
    const higher = stepTier(s.tier, 1, ceiling)
    return higher === s.tier ? s : { tier: higher, scale: GOVERNOR.minScale + 0.15 }
  }
  return s
}

/** Reads the renderer string from a throw-away WebGL context. Browser only; returns null if it cannot. */
export function readGpuRenderer(): string | null {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl')
    if (!gl) return null
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER))
  } catch {
    return null
  }
}
