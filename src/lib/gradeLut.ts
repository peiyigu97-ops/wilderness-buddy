import * as THREE from 'three'

/**
 * The colour grade, as a 3D look-up table.
 *
 * It replaces the two things that used to grade the frame from OUTSIDE the GL chain: the CSS `filter` on the
 * canvas and the `GradeOverlay` colour wash. Those were applied to the 8-bit result after tone mapping,
 * crushed the shadows (night median 16 -> 8) and could not tell a shadow from a highlight. A LUT sits right
 * after ToneMapping inside the composer, sees the same display-referred colour, and can lift the blacks, tint
 * the shadows and the highlights separately, and move a whole grade as one object.
 *
 * Everything here works on DISPLAY-REFERRED sRGB (0..1): LUT3DEffect samples with the sRGB-encoded colour of
 * the pixel (its `inputColorSpace` is sRGB by default) and returns display colour.
 *
 * The numbers in GRADE_LUT were FITTED, not guessed: diagnosis/lighting/fit_lut.py runs a numpy port of
 * gradePixel() on the real post-tone-mapping capture of each grade and minimises the distance to the matching
 * reference image's luma percentiles, saturation, highlight/shadow tint and (night) hue concentration.
 * KEEP gradePixel() AND fit_lut.py's grade() IN STEP.
 */
export interface GradeParams {
  /** added in the shadows, weight (1-x)^2: lifts the blacks and tints them */
  lift: [number, number, number]
  /** per-channel mid-tone power (>1 darkens the mids) */
  gamma: [number, number, number]
  /** per-channel multiply: highlight brightness and tint */
  gain: [number, number, number]
  /** 1 = unchanged */
  saturation: number
  /** around the 0.5 pivot, 1 = unchanged */
  contrast: number
  /** split-tone colour pushed into the shadows / highlights (signed rgb), weighted by (1-l)^2 / l^2 */
  shadowTone: [number, number, number]
  highlightTone: [number, number, number]
}

export type GradeKey = 'day' | 'sunset' | 'night'

export const GRADE_LUT: Record<GradeKey, GradeParams> = {
  // fitted by diagnosis/lighting/fit_lut.py (fit-result.json) on the capture of each grade at island arrival
  day: { lift: [0.15, -0.0492, 0.1144], gamma: [1.5138, 0.9288, 0.9075], gain: [1.1327, 1.0703, 1.1517], saturation: 1.62, contrast: 0.9319, shadowTone: [0.12, -0.1131, -0.1166], highlightTone: [0.0079, -0.0155, -0.0413] },
  sunset: { lift: [0.003, -0.03, -0.0014], gamma: [0.95, 0.99, 1.0084], gain: [1.03, 1.0102, 0.90], saturation: 1.15, contrast: 0.941, shadowTone: [0.004, -0.014, 0.012], highlightTone: [-0.0898, -0.0101, -0.0465] },
  night: { lift: [-0.0036, 0.0227, 0.0372], gamma: [1.1806, 1.129, 1.1332], gain: [0.9321, 0.9675, 1.0666], saturation: 1.02, contrast: 1.0023, shadowTone: [-0.0068, 0.0211, -0.0608], highlightTone: [0.0626, -0.0086, 0.0336] }
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b

export function gradePixel(rgb: readonly [number, number, number], p: GradeParams): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    let x = rgb[i]
    x = x + p.lift[i] * (1 - x) * (1 - x)
    x = Math.pow(clamp01(x), p.gamma[i])
    x = x * p.gain[i]
    x = (x - 0.5) * p.contrast + 0.5
    out[i] = x
  }
  const l = clamp01(luma(out[0], out[1], out[2]))
  const sw = (1 - l) * (1 - l)
  const hw = l * l
  for (let i = 0; i < 3; i++) out[i] += p.shadowTone[i] * sw + p.highlightTone[i] * hw
  const l2 = luma(out[0], out[1], out[2])
  for (let i = 0; i < 3; i++) out[i] = clamp01(l2 + (out[i] - l2) * p.saturation)
  return out
}

/** Linear blend of two parameter sets, for the 900 ms grade transition (the CSS filter used to do that). */
export function mixParams(a: GradeParams, b: GradeParams, t: number): GradeParams {
  const m3 = (x: readonly number[], y: readonly number[]): [number, number, number] => [
    x[0] + (y[0] - x[0]) * t,
    x[1] + (y[1] - x[1]) * t,
    x[2] + (y[2] - x[2]) * t
  ]
  return {
    lift: m3(a.lift, b.lift),
    gamma: m3(a.gamma, b.gamma),
    gain: m3(a.gain, b.gain),
    saturation: a.saturation + (b.saturation - a.saturation) * t,
    contrast: a.contrast + (b.contrast - a.contrast) * t,
    shadowTone: m3(a.shadowTone, b.shadowTone),
    highlightTone: m3(a.highlightTone, b.highlightTone)
  }
}

export const LUT_SIZE = 32

/** Fills `tex` (a LUT_SIZE^3 half-float RGBA Data3DTexture) with the grade. r varies fastest. */
export function fillGradeLut(tex: THREE.Data3DTexture, p: GradeParams): void {
  const data = tex.image.data as unknown as Uint16Array
  const s = 1 / (LUT_SIZE - 1)
  const H = THREE.DataUtils.toHalfFloat
  let i4 = 0
  for (let b = 0; b < LUT_SIZE; b++)
    for (let g = 0; g < LUT_SIZE; g++)
      for (let r = 0; r < LUT_SIZE; r++) {
        const o = gradePixel([r * s, g * s, b * s], p)
        data[i4++] = H(o[0])
        data[i4++] = H(o[1])
        data[i4++] = H(o[2])
        data[i4++] = H(1)
      }
  tex.needsUpdate = true
}

export function createGradeLut(p: GradeParams): THREE.Data3DTexture {
  const tex = new THREE.Data3DTexture(new Uint16Array(LUT_SIZE ** 3 * 4), LUT_SIZE, LUT_SIZE, LUT_SIZE)
  tex.format = THREE.RGBAFormat
  tex.type = THREE.HalfFloatType
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping
  tex.unpackAlignment = 1
  tex.colorSpace = THREE.LinearSRGBColorSpace // data, not colour: no decode on sampling
  fillGradeLut(tex, p)
  return tex
}
