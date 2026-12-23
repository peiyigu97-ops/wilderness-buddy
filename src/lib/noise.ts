// Minimal dependency-free 2D value-noise + fbm for CPU-side terrain shaping
// and scatter distribution (kept separate from the GLSL simplex noise used
// on the GPU in src/shaders/chunks.ts).

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return s - Math.floor(s)
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function smooth(t: number) {
  return t * t * (3 - 2 * t)
}

export function noise2D(x: number, y: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const tl = hash(xi, yi)
  const tr = hash(xi + 1, yi)
  const bl = hash(xi, yi + 1)
  const br = hash(xi + 1, yi + 1)
  const u = smooth(xf)
  const v = smooth(yf)
  const top = lerp(tl, tr, u)
  const bottom = lerp(bl, br, u)
  return lerp(top, bottom, v) * 2 - 1
}

export function fbm2D(x: number, y: number, octaves = 4): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i++) {
    sum += noise2D(x * freq, y * freq) * amp
    freq *= 2
    amp *= 0.5
  }
  return sum
}
