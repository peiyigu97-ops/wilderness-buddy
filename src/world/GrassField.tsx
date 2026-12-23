import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import * as THREENoise from '../lib/noise'
import { createGrassMaterial } from '../materials/GrassPatchMaterial'
import { streamFor } from '../lib/rng'
import { cached } from '../lib/islandCache'
import { windControl } from '../lib/wind'
import { blendAt, HUB, OUTING_CREATURE } from './panorama'
import { ISLAND_CAM, OUTING_SPOT } from '../lib/cameraConstants'
import { WALK_FROM, STAND } from '../lib/creatureWalk'
import { getGrassScale, getGrassColors, getGrassLook, profileKey } from './islandProfile'
import { useStore } from '../store'

/**
 * One blade: two vertices per row, tapering from a wide base to a near-point
 * tip, with a built-in forward curl. The taper lives in the *geometry* rather
 * than in the fragment shader, because a fragment-level `discard` can only cut
 * a hard-edged strip out of a rectangle — it can never produce a converging
 * silhouette. That was the "plastic ribbon" bug.
 */
function makeBladeGeometry(width: number, height: number, rows = 4, curl = 0.05) {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const blade: number[] = []
  const indices: number[] = []

  for (let i = 0; i <= rows; i++) {
    const t = i / rows
    // Fast taper out of the base, asymptotic toward a point at the tip.
    const halfWidth = width * 0.5 * Math.pow(1 - t, 0.72) + width * 0.012 * 0.5
    const y = height * (0.35 * t + 0.65 * t * t) // slightly compressed near the base
    const z = curl * t * t

    // The face normal tilts back as the blade curls forward.
    const ny = -(2 * curl * t) / height
    const len = Math.hypot(ny, 1) || 1

    positions.push(-halfWidth, y, z, halfWidth, y, z)
    normals.push(0, ny / len, 1 / len, 0, ny / len, 1 / len)
    uvs.push(0, t, 1, t)
    // 0 at the root, 1 at the tip. The grass material reads this instead of
    // uv.y: a MeshStandardMaterial with no textures never declares `uv`.
    blade.push(t, t)
  }

  for (let i = 0; i < rows; i++) {
    const a = i * 2
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(blade, 1))
  g.setIndex(indices)
  g.computeBoundingSphere()
  return g
}

// Tall blades carry the silhouette; the short layer is a dense undercoat that
// closes the gaps where the ground plane would otherwise show through.
const BLADE_TALL = makeBladeGeometry(0.0085, 0.24, 5, 0.035)
// The undercoat is the layer that hides the ground plane. It has to be dense
// enough to read as a continuous mat: at the previous width (0.0095) and count
// (0.5x) the gaps between it were large enough that the bare terrain showed
// through at eye distance, which is what made the meadow look like loose
// ribbons laid on a painted hill.
const BLADE_UNDER = makeBladeGeometry(0.016, 0.07, 3, 0.012)

/**
 * A grass stem with a seed head: a thin stalk that swells into a spike near the top and tapers to a point, arching
 * over a little. Used only where islandProfile.ts `grassLook.seedHeads` asks for it (the savanna): the seed heads
 * on the tall grass are what make a savanna read as a savanna at a glance. Same attributes as the blades so the
 * one grass material draws it.
 */
function makeSeedHeadGeometry(height: number, curl = 0.07) {
  // [t along the stem, half-width]
  const rows: [number, number][] = [
    [0.0, 0.0036], [0.2, 0.0032], [0.4, 0.003], [0.58, 0.003], [0.66, 0.0052],
    [0.74, 0.0095], [0.82, 0.0108], [0.9, 0.0085], [0.96, 0.0045], [1.0, 0.0008]
  ]
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const blade: number[] = []
  const indices: number[] = []
  rows.forEach(([t, hw], i) => {
    const y = height * t
    const z = curl * t * t
    const ny = -(2 * curl * t) / height
    const len = Math.hypot(ny, 1) || 1
    positions.push(-hw, y, z, hw, y, z)
    normals.push(0, ny / len, 1 / len, 0, ny / len, 1 / len)
    uvs.push(0, t, 1, t)
    blade.push(t, t)
    if (i < rows.length - 1) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(blade, 1))
  g.setIndex(indices)
  g.computeBoundingSphere()
  return g
}
const BLADE_SEED = makeSeedHeadGeometry(0.3)

/**
 * Tall grass must never hide the creature or fill the lens, so it is pressed down along three "trails": the camera's
 * line of sight to where the creature stands on arrival, the creature's walk in from the far shore, and the user's
 * line of sight to it on an outing (a trodden path, which is what animals leave in real savanna). Returns the share of
 * the tall grass's height kept at a point: ~0.28 on a trail, 1 clear of it. Only used where the profile asks for tall
 * grass (islandProfile.ts `grassLook`); the lawn is not touched.
 */
const distToSeg = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax, dz = bz - az
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz))
}
function trailKeep(x: number, z: number): number {
  const d = Math.min(
    distToSeg(x, z, ISLAND_CAM.pos.x, ISLAND_CAM.pos.z, STAND.x, STAND.z) / 1.3,
    distToSeg(x, z, WALK_FROM.x, WALK_FROM.z, STAND.x, STAND.z) / 0.9,
    distToSeg(x, z, OUTING_SPOT.x, OUTING_SPOT.z, OUTING_CREATURE.x, OUTING_CREATURE.z) / 1.0,
    Math.hypot(x - HUB.x, z - HUB.z) / 0.9
  )
  const t = Math.min(1, Math.max(0, (d - 0.35) / 0.65))
  return 0.28 + 0.72 * (t * t * (3 - 2 * t))
}

// A single flat card, viewed close-up, always eventually presents its full
// broad face to the camera from *some* angle — at that angle it reads as one
// big flat shard, not as grass, no matter how thin the geometry is defined.
// Real-time grass avoids this by planting a small clump of 2-3 blades at
// different yaws per site, so there is never one dominant flat read. Three
// yaws spread around the circle, each with a bit of extra per-blade jitter.
const FAN_YAWS = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]

type Pt = { x: number; z: number; s: number; r: number; tx: number; tz: number }

export default function GrassField({
  radius = 3.2,
  count = 4000,
  heightAt,
  lightDir: _lightDir,
  lightColor: _lightColor,
  ambient: _ambient,
  dim = 1
}: {
  radius?: number
  count?: number
  heightAt: (x: number, z: number) => number
  /**
   * Kept in the signature because RealIsland already passes them, but the
   * meadow is now lit by the scene's real directional light and HDRI through
   * MeshStandardMaterial, so a hand-set light direction / colour / ambient
   * would only fight it. See GrassPatchMaterial.ts for why the material moved.
   */
  lightDir?: THREE.Vector3
  lightColor?: string
  ambient?: string
  /** multiplies the blades' albedo: pale grass under the night exposure glows like paint (islandProfile.ts nightDim) */
  dim?: number
}) {
  const tallRef = useRef<THREE.InstancedMesh>(null)
  const underRef = useRef<THREE.InstancedMesh>(null)
  const seedRef = useRef<THREE.InstancedMesh>(null)

  const dummy = useMemo(() => new THREE.Object3D(), [])

  // Both layers share one material instance: the shader is identical, only the
  // geometry differs, so sharing saves a second program compile.
  const gc = getGrassColors() // the climate's blade colours (dry gold on a savanna); null = the original green
  const look = getGrassLook() // the climate's grass build (taller, wider, with seed heads); null = the short lawn
  const material = useMemo(() => createGrassMaterial({ radius, ...(gc ? { baseColor: gc.base, tipColor: gc.tip, altColor: gc.alt } : {}) }), [radius, gc])

  useFrame((state) => {
    material.color.setScalar(dim)
    // `window.__wind.frozen` (dev only, lib/wind.ts) holds the blades' own clock too, so a capture can compare two builds
    if (!windControl.frozen) material.userData.uniforms.uTime.value = state.clock.elapsedTime
  })

  const islandSeed = useStore((s) => s.islandSeed)
  const scatter = useMemo(() => cached(`grass-sites|${islandSeed}|${profileKey()}|${count}|${radius}`, () => {
    // One clump "site" per accepted sample. `fan` > 1 plants several blades
    // at different yaws around the same site instead of one flat card.
    // `clearing` keeps the tall layer off the spot the creature stands on;
    // the undercoat is planted right through it (see the call below), so the
    // spot reads as short turf instead of a bald disc of bare terrain.
    const build = (n: number, sizeMin: number, sizeMax: number, fan: number, clearing: number, rand: () => number): Pt[] => {
      const pts: Pt[] = []
      // how much grass the place has: the loop below keeps sampling until it has `n` sites, so thinning the
      // acceptance chance would not change the count — the count itself is scaled (islandProfile.ts)
      n = Math.round(n * getGrassScale())
      let i = 0
      let attempts = 0
      // Rejection sampling with a noise mask: dense meadow, no blades in the
      // clearing at the origin, thinning toward the shoreline.
      while (i < n && attempts < n * 6) {
        attempts++
        const a = rand() * Math.PI * 2
        const r = Math.sqrt(rand()) * radius
        const siteX = Math.cos(a) * r
        const siteZ = Math.sin(a) * r

        const dist = Math.hypot(siteX, siteZ)
        if (dist < clearing) continue
        // On a plain the grass thins out toward the edge of its range instead of stopping at a ring: acceptance falls
        // from 1 at `fadeFrom` to ~5% at the rim, where the far ground (Surround) has taken over in the same colours.
        if (look && look.fadeFrom !== undefined) {
          const ft = Math.min(1, Math.max(0, (dist - look.fadeFrom) / (radius - look.fadeFrom)))
          if (rand() < ft * ft * 0.95) continue
        }
        // Where the ground is mostly snow the grass grows in patches (tussocks sheltered by a rock or a dip), not as an even
        // sprinkle: below the noise threshold only a stray blade survives. `patchy` is that threshold (islandProfile.ts).
        if (look?.patchy !== undefined && THREENoise.fbm2D(siteX * 0.85 + 5, siteZ * 0.85 - 3, 3) < look.patchy && rand() > 0.06) continue
        // No grass where the panorama says there is water or bare stone, and thinner under the
        // trees: a pond with a lawn growing out of its middle reads as a bug, not as a pond.
        // The height test is the real one — below the waterline there is no ground to root in.
        const h = heightAt(siteX, siteZ)
        if (h < 0.03) continue
        const b = blendAt(siteX, siteZ)
        const grassy = 1 - 0.55 * b.trees - 0.5 * Math.max(0, b.rocks - 0.4)
        if (rand() > Math.max(0.2, grassy)) continue
        // No noise cull any more. A hard `noise < threshold` skip carved large
        // smooth-edged bald patches out of the meadow, and because the rocks,
        // flowers and shrubs are placed without that mask they ended up sitting
        // alone on bare terrain — which read as a bug, not as variation. Density
        // variation now comes from the per-blade scale jitter instead.
        if (dist > radius * 0.95 && rand() < 0.5) continue

        const baseYaw = rand() * Math.PI
        const baseScale = sizeMin + rand() * (sizeMax - sizeMin)
        for (let f = 0; f < fan; f++) {
          // Tiny jitter around the site so fanned blades don't share an exact
          // base (which would z-fight) but still read as one clump.
          const jitter = 0.012 * baseScale
          const ja = rand() * Math.PI * 2
          pts.push({
            x: siteX + Math.cos(ja) * jitter,
            z: siteZ + Math.sin(ja) * jitter,
            s: baseScale * (0.85 + rand() * 0.3),
            r: baseYaw + FAN_YAWS[f] + (rand() - 0.5) * 0.5,
            tx: (rand() - 0.5) * 0.22,
            tz: (rand() - 0.5) * 0.22
          })
        }
        i++
      }
      return pts
    }

    // `count` is the target number of visible tall blades (kept as the public
    // API RealIsland already uses); internally that is ~count/3 clumps fanned
    // into 3 blades each, so no single flat card ever dominates the view.
    const clumps = Math.max(1, Math.round(count / FAN_YAWS.length))
    return {
      tall: build(clumps, 0.7, 1.3, FAN_YAWS.length, 0.55, streamFor(islandSeed, 'grass-tall')),
      // Short undercoat stays unfanned: it is close to the ground and nearly
      // hidden under the tall layer, so its flat-card silhouette rarely shows.
      // 1.4x the tall count, because this layer's only job is to make the
      // ground plane disappear. Its clearing is tiny, so the creature's
      // standing spot is short turf rather than a bald hole in the meadow.
      under: build(Math.round(count * 1.4), 0.75, 1.25, 1, 0.12, streamFor(islandSeed, 'grass-under')),
      // seed heads: a share of the clumps, a little taller than the rest (nothing for a lawn)
      seed: look && look.seedHeads > 0 ? build(Math.max(1, Math.round(clumps * look.seedHeads)), 0.9, 1.5, 1, 0.55, streamFor(islandSeed, 'grass-seed')) : []
    }
  }), [count, radius, islandSeed])

  useLayoutEffect(() => {
    const write = (mesh: THREE.InstancedMesh | null, pts: Pt[], sink: number, layer: string, hk = 1, wk = 1) => {
      if (!mesh) return
      // heightAt per blade was ~130 ms; the matrices are a pure function of the sites, so keep them
      const mats = cached(`grass-matrices|${islandSeed}|${profileKey()}|${count}|${radius}|${layer}`, () => {
        const out = new Float32Array(pts.length * 16)
        pts.forEach((p, idx) => {
          // Sink the base slightly: the terrain is a 110-segment approximation of
          // heightAt, so an exact match leaves visible gaps and z-fighting.
          dummy.position.set(p.x, heightAt(p.x, p.z) - sink, p.z)
          dummy.rotation.set(p.tx, p.r, p.tz)
          // tall grass is pressed down along the trails (see trailKeep); the lawn (hk = 1) is untouched
          const keep = hk > 1 ? trailKeep(p.x, p.z) : 1
          dummy.scale.set(p.s * wk, p.s * hk * keep, p.s * wk)
          dummy.updateMatrix()
          dummy.matrix.toArray(out, idx * 16)
        })
        return out
      })
      ;(mesh.instanceMatrix.array as Float32Array).set(mats)
      mesh.instanceMatrix.needsUpdate = true
      mesh.count = pts.length
    }
    write(tallRef.current, scatter.tall, 0.015, 'tall', look?.height ?? 1, look?.width ?? 1)
    write(underRef.current, scatter.under, 0.01, 'under')
    write(seedRef.current, scatter.seed, 0.015, 'seed', (look?.height ?? 1) * 1.2, look?.width ?? 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scatter])

  return (
    <>
      <instancedMesh ref={tallRef} args={[BLADE_TALL, material, scatter.tall.length]} frustumCulled={false} castShadow receiveShadow />
      <instancedMesh ref={underRef} args={[BLADE_UNDER, material, scatter.under.length]} frustumCulled={false} receiveShadow />
      {scatter.seed.length > 0 && <instancedMesh ref={seedRef} args={[BLADE_SEED, material, scatter.seed.length]} frustumCulled={false} receiveShadow />}
    </>
  )
}
