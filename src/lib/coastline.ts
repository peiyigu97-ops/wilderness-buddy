/**
 * Coastline extraction and shore-distance baking.
 *
 * The water shader needs to know, for every point of the sea surface, how far
 * that point is from the actual waterline. The waterline is not a circle: it
 * is the h(x,z) = 0 contour of the island height field. Measuring radius from
 * the island centre (the old ringGeometry-UV.y trick) therefore drifts off the
 * coast everywhere the coast is not radial, and the foam band plus the
 * shallow-to-deep gradient end up drawn along a circle instead of along the
 * beach.
 *
 * Why a baked distance field, and not the alternatives:
 *
 *  - Per-vertex attribute (CPU distance, interpolated in the shader): accurate
 *    only down to the mesh resolution. Foam is a 2–9 cm feature; the water mesh
 *    would need a ring spacing of ~1 cm — hundreds of thousands of vertices —
 *    and the band would still interpolate as straight chords across each quad.
 *  - Reconstructing heightAt in the shader: heightAt is 8 octaves of a value
 *    noise whose hash is `fract(sin(x*127.1 + y*311.7)*43758.5)`. That is not
 *    reproducible bit-for-bit across GPU sin implementations at large
 *    arguments, so the GPU's coastline would sit a few millimetres off the
 *    CPU's and the foam line would shimmer against the beach.
 *  - A baked distance field: exact, because it is computed from the very same
 *    heightAt the terrain mesh uses; one texture fetch per fragment; and the
 *    foam detail is then limited by the screen, not by geometry.
 *
 * This module is deliberately dependency-free and takes heightAt as an
 * argument, so it can be checked against analytic fields (see
 * scripts/test-coastline.mjs).
 */

export type HeightFn = (x: number, z: number) => number

export interface CoastSegment {
  ax: number
  az: number
  bx: number
  bz: number
}

export interface ShoreField {
  size: number
  /** half-width of the baked square, in world units */
  extent: number
  /** metres, + offshore / − inland, row-major with z increasing */
  data: Float32Array
}

interface HeightGrid {
  n: number
  step: number
  extent: number
  data: Float32Array
}

function buildHeightGrid(heightAt: HeightFn, extent: number, res: number): HeightGrid {
  const step = (extent * 2) / res
  const n = res + 1
  const data = new Float32Array(n * n)
  for (let j = 0; j < n; j++) {
    const z = -extent + j * step
    for (let i = 0; i < n; i++) data[j * n + i] = heightAt(-extent + i * step, z)
  }
  return { n, step, extent, data }
}

function gridHeight(g: HeightGrid, x: number, z: number): number {
  const u = Math.min(g.n - 1, Math.max(0, (x + g.extent) / g.step))
  const v = Math.min(g.n - 1, Math.max(0, (z + g.extent) / g.step))
  const i0 = Math.min(g.n - 2, Math.floor(u))
  const j0 = Math.min(g.n - 2, Math.floor(v))
  const fu = u - i0
  const fv = v - j0
  const a = g.data[j0 * g.n + i0]
  const b = g.data[j0 * g.n + i0 + 1]
  const c = g.data[(j0 + 1) * g.n + i0]
  const d = g.data[(j0 + 1) * g.n + i0 + 1]
  return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv
}

/**
 * Marching squares over the zero contour of the sampled height grid.
 *
 * Ambiguous saddle cells (4 crossings) are resolved against the cell-centre
 * value, which is what keeps the contour from pinching into stray X shapes on
 * the noise field's small wrinkles.
 */
function contourFromGrid(g: HeightGrid): CoastSegment[] {
  const { n, step, extent, data } = g
  const res = n - 1
  const out: CoastSegment[] = []
  const xs = (i: number) => -extent + i * step
  const zs = (j: number) => -extent + j * step
  const cross = (va: number, vb: number) => va / (va - vb)

  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const v00 = data[j * n + i]
      const v10 = data[j * n + i + 1]
      const v11 = data[(j + 1) * n + i + 1]
      const v01 = data[(j + 1) * n + i]

      const e0 = v00 > 0 !== v10 > 0 // bottom edge (v00 → v10)
      const e1 = v10 > 0 !== v11 > 0 // right edge  (v10 → v11)
      const e2 = v11 > 0 !== v01 > 0 // top edge    (v11 → v01)
      const e3 = v01 > 0 !== v00 > 0 // left edge   (v01 → v00)
      const count = (e0 ? 1 : 0) + (e1 ? 1 : 0) + (e2 ? 1 : 0) + (e3 ? 1 : 0)
      if (count === 0) continue

      const px: number[] = []
      const pz: number[] = []
      if (e0) {
        px.push(xs(i) + cross(v00, v10) * step)
        pz.push(zs(j))
      }
      if (e1) {
        px.push(xs(i + 1))
        pz.push(zs(j) + cross(v10, v11) * step)
      }
      if (e2) {
        px.push(xs(i + 1) - cross(v11, v01) * step)
        pz.push(zs(j + 1))
      }
      if (e3) {
        px.push(xs(i))
        pz.push(zs(j + 1) - cross(v01, v00) * step)
      }

      if (count === 2) {
        out.push({ ax: px[0], az: pz[0], bx: px[1], bz: pz[1] })
      } else if (count === 4) {
        const centre = (v00 + v10 + v11 + v01) * 0.25
        if (centre > 0) {
          out.push({ ax: px[0], az: pz[0], bx: px[3], bz: pz[3] })
          out.push({ ax: px[1], az: pz[1], bx: px[2], bz: pz[2] })
        } else {
          out.push({ ax: px[0], az: pz[0], bx: px[1], bz: pz[1] })
          out.push({ ax: px[2], az: pz[2], bx: px[3], bz: pz[3] })
        }
      }
    }
  }
  return out
}

export function extractCoastline(heightAt: HeightFn, extent: number, res: number): CoastSegment[] {
  return contourFromGrid(buildHeightGrid(heightAt, extent, res))
}

function pointSegmentDistSq(px: number, pz: number, s: CoastSegment): number {
  const vx = s.bx - s.ax
  const vz = s.bz - s.az
  const wx = px - s.ax
  const wz = pz - s.az
  const vv = vx * vx + vz * vz
  let t = vv > 1e-12 ? (wx * vx + wz * vz) / vv : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const dx = wx - vx * t
  const dz = wz - vz * t
  return dx * dx + dz * dz
}

export interface BakeOptions {
  /** half-width of the square to bake, in world units */
  extent: number
  /** texels per side */
  size: number
  /** height-sampling resolution used to trace the contour */
  coastRes?: number
  /** spatial-hash cells per side */
  cells?: number
  /** distances are capped here: past it the water shader's ramp is saturated */
  maxDistance?: number
}

/**
 * Bakes `size × size` metres of signed distance to the h = 0 contour.
 *
 * The nearest-segment search runs through a uniform grid and bails out once
 * the best hit is nearer than the ring being scanned, so the whole bake stays
 * in the low tens of milliseconds. Distances are capped at maxDistance (2.6 m)
 * — beyond that every consumer has saturated to "deep water", and the cap is
 * what bounds the search radius for texels far offshore. The sign comes from
 * the same height grid the contour was traced from, so it costs no extra
 * heightAt evaluations.
 */
export function bakeShoreField(heightAt: HeightFn, opts: BakeOptions): ShoreField {
  const { extent, size, coastRes = 256, cells = 24, maxDistance = 2.6 } = opts
  const grid = buildHeightGrid(heightAt, extent, coastRes)
  const segs = contourFromGrid(grid)
  const data = new Float32Array(size * size)
  if (segs.length === 0) {
    data.fill(maxDistance)
    return { size, extent, data }
  }

  const cellSize = (extent * 2) / cells
  const buckets: number[][] = []
  for (let i = 0; i < cells * cells; i++) buckets.push([])

  const cellOf = (v: number) => {
    const c = Math.floor((v + extent) / cellSize)
    return c < 0 ? 0 : c > cells - 1 ? cells - 1 : c
  }

  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s]
    const i0 = cellOf(Math.min(seg.ax, seg.bx))
    const i1 = cellOf(Math.max(seg.ax, seg.bx))
    const j0 = cellOf(Math.min(seg.az, seg.bz))
    const j1 = cellOf(Math.max(seg.az, seg.bz))
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) buckets[j * cells + i].push(s)
    }
  }

  const maxRing = Math.ceil(maxDistance / cellSize) + 1
  const step = (extent * 2) / size
  const maxSq = maxDistance * maxDistance

  for (let ty = 0; ty < size; ty++) {
    const z = -extent + (ty + 0.5) * step
    for (let tx = 0; tx < size; tx++) {
      const x = -extent + (tx + 0.5) * step
      const cx = cellOf(x)
      const cz = cellOf(z)
      let best = maxSq

      for (let r = 0; r < maxRing; r++) {
        const j0 = Math.max(0, cz - r)
        const j1 = Math.min(cells - 1, cz + r)
        const i0 = Math.max(0, cx - r)
        const i1 = Math.min(cells - 1, cx + r)
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const bucket = buckets[j * cells + i]
            for (let k = 0; k < bucket.length; k++) {
              const d = pointSegmentDistSq(x, z, segs[bucket[k]])
              if (d < best) best = d
            }
          }
        }
        // Everything outside this box is at least r cells (≈ r·cellSize) away,
        // so once the best hit is closer than that we are done. `best` is a
        // squared distance, hence the squared bound.
        const ringSq = r * cellSize * (r * cellSize)
        if (best <= ringSq) break
      }

      const dist = Math.min(Math.sqrt(best), maxDistance)
      data[ty * size + tx] = gridHeight(grid, x, z) > 0 ? -dist : dist
    }
  }

  return { size, extent, data }
}

/** Bilinear sampler with the same outside-the-box rule the shader uses. */
export function sampleShoreField(field: ShoreField, x: number, z: number): number {
  const { size, extent, data } = field
  const qx = Math.max(-extent, Math.min(extent, x))
  const qz = Math.max(-extent, Math.min(extent, z))
  const u = ((qx / extent) * 0.5 + 0.5) * (size - 1)
  const v = ((qz / extent) * 0.5 + 0.5) * (size - 1)
  const i0 = Math.floor(u)
  const j0 = Math.floor(v)
  const i1 = Math.min(size - 1, i0 + 1)
  const j1 = Math.min(size - 1, j0 + 1)
  const fu = u - i0
  const fv = v - j0
  const a = data[j0 * size + i0]
  const b = data[j0 * size + i1]
  const c = data[j1 * size + i0]
  const d = data[j1 * size + i1]
  const inside = (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv
  const beyond = Math.hypot(x - qx, z - qz)
  return inside + beyond
}
