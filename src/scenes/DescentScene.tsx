import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp01 } from '../lib/easing'
import { pose, DESCENT_SECONDS, journeyEase } from '../lib/cameraPath'
import { sunDirection } from '../lib/destination'
import { gradeMix } from '../lib/spaceGrade'
import { ISLAND_CAM } from '../lib/cameraConstants'
import { useStore } from '../store'
import RealIsland, { preloadIslandAssets } from '../world/RealIsland'
import RealEarth from '../world/RealEarth'
import Particles from '../world/Particles'
import CloudDeck, { CLOUD_TOP } from './CloudDeck'
import Creature, { CreatureHandle } from '../creature/Creature'
import { applyWalk, walkClock, WALK_START_P } from '../lib/creatureWalk'
import { placeLabel, labelVisible } from '../lib/placeLabel'
import { vegFade, patchVegFade } from '../lib/vegFade'

/** vegetation grows up out of the ground between these two camera altitudes, inside the cloud deck (~10.5-15.5) */
const VEG_REVEAL_Y = 13.0
const VEG_FULL_Y = 11.4

// Begin loading the island the moment this module loads (before the first frame of the take), so it
// is cached by the time the descent reaches it. See preloadIslandAssets.
preloadIslandAssets(useStore.getState().lightGrade)

/**
 * Opening descent: ONE continuous camera take from the Earth in space down to the
 * island, as a pure function of progress p (lib/cameraPath.ts). Driven by a single
 * progress value so it can later be swapped for a pre-rendered video without
 * touching anything downstream (CLAUDE.md: "keep this sequence swappable").
 *
 * What changed, and why (HANDOFF §10.9):
 *
 *  - The camera is no longer four separately eased segments. Those stopped dead
 *    at every seam and jumped position at two of them, and in the third the
 *    camera flew straight over the point it was aiming at, spinning the view
 *    158 degrees in 3 s — the "stutter when it tilts up from looking down at
 *    the island". See cameraPath.ts.
 *
 *  - The Earth and the island are no longer two objects in two coordinate
 *    systems with the camera teleporting between them (it did, at p = 0.5, 32
 *    units in one frame, hidden behind a white flash). There is one frame, the
 *    LANDING frame: the island sits at the origin, and the Earth is a sphere
 *    directly underneath it whose radius grows as the camera falls — from 5 (a
 *    small planet) to 900 (a horizon-filling ground). The planet is not replaced
 *    by the island; it becomes the ground the island sits on. That is the scale
 *    bridge, and it is why the white flash is gone.
 *
 *  - Skip is a time-warp through the same path (see `skipBoost`), not a cut.
 */

/** `?warmveg=0` skips the descent pre-roll (A/B captures of the cloud-crossing hitch). */
const WARM_VEGETATION = typeof window === 'undefined' || new URLSearchParams(window.location.search).get('warmveg') !== '0'

export default function DescentScene({ sunDir }: { sunDir: THREE.Vector3 }) {
  const setStage = useStore((s) => s.setStage)
  const lightGrade = useStore((s) => s.lightGrade)
  const destination = useStore((s) => s.destination)
  const site = useMemo(() => ({ lat: destination.lat, lon: destination.lon }), [destination.lat, destination.lon])
  const solarElevation = useStore((s) => s.solarElevation)
  const solarAzimuth = useStore((s) => s.solarAzimuth)
  /**
   * The REAL sun at the destination, in the landing frame (site at the origin facing
   * +Y, north -Z, east +X). The Earth is oriented by that same frame, so this one
   * vector is also the sun for the whole planet: its terminator falls where it really
   * does, and a night-side destination shows a night-side Earth. (This used to be a
   * hard-coded constant, and the sunDir prop passed in from App was ignored.)
   */
  const earthSun = useMemo(() => new THREE.Vector3(...sunDirection(solarElevation, solarAzimuth)), [solarElevation, solarAzimuth])
  /** The map-flip: radians of extra spin about the pole, easing to 0 as the site settles under the camera. */
  const spin = useRef(0)
  // how far it spins in total: 1.4-2.1 turns, fixed per place so the same place flips the same way
  const flipRadians = useMemo(() => (1.4 + ((((destination.lat * 7.31 + destination.lon * 3.17) % 1) + 1) % 1) * 0.7) * Math.PI * 2, [destination.lat, destination.lon])
  const progress = useRef(0)
  const earthRoot = useRef<THREE.Group>(null)
  /** The creature, which sets off across the island during the descent's last stretch. */
  const creatureWrap = useRef<THREE.Group>(null)
  const creatureRef = useRef<CreatureHandle>(null)
  /** 1 while the planet is fully shown, 0 once it has faded into the cloud deck. */
  const earthFade = useRef(1)
  /** Camera altitude, read by the cloud deck. */
  const altitude = useRef(100)
  /** Opacity of the island's sea: held at 0 until the cloud deck has covered the view. */
  const seaFade = useRef(0)
  const skyAmt = useRef(0)
  /** Wraps the island's instanced vegetation so it can be withheld until the cloud covers it. */
  const vegetationRef = useRef<THREE.Group>(null)
  const frameNo = useRef(0)
  const vegCount = useRef(-1)
  // the dissolve belongs to the descent; anything else drawing these materials (the session island) must see 1
  useEffect(() => () => { vegFade.value = 1 }, [])
  const islandGroup = useRef<THREE.Group>(null)
  const { camera, gl } = useThree()
  const persp = camera as THREE.PerspectiveCamera
  const done = useRef(false)
  const mouseNudge = useRef({ x: 0, y: 0 })
  // Skip is a fast-forward: while > 0 the clock runs this many times faster. It
  // ramps up and the path itself brings the camera to rest, so skipping reads as
  // the same shot played quickly, not as a cut.
  const skipBoost = useRef(0)
  /**
   * RealIsland uses <Environment background>, which sets scene.background as a
   * global side effect the moment it mounts — toggling Object3D.visible on a
   * wrapping group does NOT stop that, so the island's sky would silently replace
   * the "Earth in space" background from frame 1. It is mounted only once the
   * camera is far enough down that the sky is what should be behind it.
   */
  const [islandMounted, setIslandMounted] = useState(WARM_VEGETATION)
  /** the pre-roll (see below): active until the island has been drawn once behind the loading screen */
  const warm = useRef({ active: WARM_VEGETATION, frames: 0, lastGrowth: 0, shown: new WeakSet<object>() }).current

  // Leave the camera exactly as SessionStage expects to find it. fov is not reset
  // by anything downstream, and a roll applied after lookAt() would otherwise
  // survive into the next stage.
  useEffect(() => {
    return () => {
      gradeMix.v = 1
      persp.fov = ISLAND_CAM.fov
      persp.updateProjectionMatrix()
    }
  }, [persp])

  useFrame((state, rawDt) => {
    if (done.current) return
    // One stalled frame (a shader compile, a texture upload) can report a delta of
    // seconds; unclamped, progress would jump and the take would teleport. The
    // same 50 ms bound the handover uses.
    const dt = Math.min(rawDt, 0.05)

    const override = useStore.getState().descentProgressOverride
    if (override !== null) {
      progress.current = override
    } else if (warm.active) {
      // held at the first frame until the island has been drawn once (see the pre-roll below)
    } else {
      const speed = 1 + skipBoost.current * 5
      progress.current = clamp01(progress.current + (dt * speed) / DESCENT_SECONDS)
      if (skipBoost.current > 0) skipBoost.current = Math.min(1, skipBoost.current + dt * 2.5)
    }
    const p = progress.current
    const k = pose(p)
    altitude.current = k.pos[1]
    // the grade comes in only as the planet fades out under the cloud deck; before that the frame is left
    // ungraded, because the day grade lifts the red of every dark pixel (the planet's night side, space) to wine
    // (lib/spaceGrade.ts)
    gradeMix.v = smoothstep(CLOUD_TOP + 5, CLOUD_TOP - 3, k.pos[1])

    // ---- camera ------------------------------------------------------------
    // Mouse nudge ("the descent can be nudged with the mouse (look around)"),
    // damped, and scaled by a bell over the take so it is exactly zero at both
    // ends: the take must land on ISLAND_CAM, not near it.
    const bell = Math.sin(Math.PI * clamp01(p / 0.97)) ** 0.5
    mouseNudge.current.x = THREE.MathUtils.damp(mouseNudge.current.x, state.pointer.x * 0.25, 4, dt)
    mouseNudge.current.y = THREE.MathUtils.damp(mouseNudge.current.y, state.pointer.y * 0.15, 4, dt)
    const nudge = clamp01(1 - Math.max(0, p - 0.8) / 0.2) * bell * Math.min(1, k.orbitRadius / 20)

    persp.position.set(k.pos[0] + mouseNudge.current.x * nudge, k.pos[1] + mouseNudge.current.y * nudge, k.pos[2])
    persp.lookAt(k.look[0], k.look[1], k.look[2])
    if (k.rollDeg !== 0) persp.rotateZ((k.rollDeg * Math.PI) / 180)
    if (persp.fov !== k.fov) {
      persp.fov = k.fov
      persp.updateProjectionMatrix()
    }

    // ---- where the destination is on screen --------------------------------
    // The landing point is the origin and the camera is always aimed at it, so this is near the
    // centre of the frame; projecting it (rather than assuming the centre) keeps the place label on
    // the spot through the roll and the mouse nudge. It is only needed while the label is up.
    if (labelVisible(p)) {
      persp.updateMatrixWorld()
      projected.set(0, 0, 0).project(persp)
      placeLabel.x = (projected.x * 0.5 + 0.5) * state.size.width
      placeLabel.y = (-projected.y * 0.5 + 0.5) * state.size.height
      placeLabel.ready = true
    } else {
      placeLabel.ready = false
    }
    placeLabel.p = p

    // ---- the creature sets off ---------------------------------------------
    // From WALK_START_P the creature is walking across the island, and the walk clock is
    // a pure function of progress, so scrubbing and the dev freeze place it exactly. The
    // arrival stage carries the same clock on from where this leaves it, so there is no
    // moment at the seam where it appears (lib/creatureWalk.ts).
    const tWalk = Math.max(0, p - WALK_START_P) * DESCENT_SECONDS
    walkClock.t = tWalk
    if (creatureWrap.current) applyWalk(creatureWrap.current, creatureRef.current, tWalk)

    // ---- the map flip ------------------------------------------------------
    // The planet spins about its pole and decelerates onto the chosen place, and the
    // spin OVERLAPS the descent: it starts almost immediately and is still
    // easing out as the camera is closing in, so "turning, then arriving on the place"
    // is one gesture. (The first version tied the spin to tau / 0.3, which finished at
    // about 4 s — while the camera had barely begun to move — so the flip played as a
    // small ball spinning on the spot, and then the dive began as a separate act.)
    //
    // It is driven by p, not tau, for the same reason: tau is the camera's eased time
    // and is nearly flat for the first 10% of the take, so a spin keyed to it would
    // stall exactly where the opening hold is meant to feel alive.
    //
    // The total spin is a whole number of extra turns plus a per-place fraction, and it
    // is eased OUT (quartic), so the planet arrives at exactly zero and stops dead on
    // the site with north up.
    const flip = 1 - Math.pow(1 - clamp01((p - 0.04) / 0.34), 3.2)
    spin.current = (1 - flip) * flipRadians

    // ---- the planet is the ground ------------------------------------------
    // Its top sits at y = 0 (the island's waterline) with radius R, so its
    // centre is (0, -R, 0). Scaling a radius-5 sphere by R/5 grows it into the
    // ground as the camera falls.
    if (earthRoot.current) {
      earthRoot.current.position.set(0, -k.planetRadius, 0)
      earthRoot.current.scale.setScalar(k.planetRadius / 5)
      // The Earth must be gone before the camera is close enough to see its texels:
      // the day map is ~7 km per texel, so below roughly 40 units it is a mosaic (the
      // first capture of this scene showed Japan as visible blocks at p = 0.36). It is
      // faded by the camera's ALTITUDE, not by time, so it is tied to the thing that
      // actually causes the problem, and it finishes inside the cloud deck — the
      // clouds are what hides the handover, not a flash.
      const alt = k.pos[1]
      const fade = smoothstep(CLOUD_TOP - 3.5, CLOUD_TOP + 5, alt)
      earthRoot.current.visible = fade > 0.004
      earthFade.current = fade
    }

    // ---- the island ----------------------------------------------------------
    // Mounted early enough that its assets are decoded and its shaders are
    // compiled before it is needed, and shown only once the camera is below the
    // cloud tops. Its opacity is never animated per material: the water and grass
    // are custom shaders that ignore .opacity, and traversing the whole scene
    // graph every frame to set it was both wrong for those and slow.
    if (!islandMounted && k.tau > 0.3) setIslandMounted(true)
    // The island is revealed by the cloud, never by a flag. It becomes visible only
    // once the deck is thick enough to cover it AND the planet has finished fading —
    // before that, its sea (a disc 52 units across) sits under the camera and paints
    // over the Earth in a single frame. That was the hard cut at p = 0.324: the
    // island's visibility flipped at y = 21.7 while the planet was still 84% opaque.
    // Everything on the island is revealed BY the cloud, in two steps, never by a flag.
    //
    //  1. the sea and the terrain fade in (seaFade). The sea is a disc 52 units
    //     across, near-opaque in deep water, and from y = 20 it fills the whole view;
    //     the terrain is a 10 x 10 square whose straight seabed edge the sea normally
    //     hides. Both stay fully transparent while the planet is on screen.
    //  2. the VEGETATION (dozens of independent InstancedMeshes, each with its own
    //     material) cannot be faded together, so it simply is not drawn until the deck
    //     is thick enough to hide the moment it appears. A first capture showed it
    //     hanging in mid-air over Japan as a cluster of white specks while the ground
    //     beneath it was transparent.
    seaFade.current = smoothstep(CLOUD_TOP + 4.5, CLOUD_TOP - 3.0, k.pos[1])
    // The island's sky dome is an opaque sphere. It used to be there the moment the group became visible (y = 23.5), which
    // swapped the black of space for a light sky in ONE frame, with the planet's cloud layers going with it (frame diff
    // 20 -> 35 at 6.77 s in the day video). Its colour is multiplied by uAmount, so it fades in from black behind the planet.
    skyAmt.current = smoothstep(CLOUD_TOP + 8.0, CLOUD_TOP - 0.5, k.pos[1])
    const showIsland = k.pos[1] < CLOUD_TOP + 8.0
    if (islandGroup.current) islandGroup.current.visible = showIsland
    // vegetation lives in the same group; the group's `visible` is the gate, so the
    // sea/terrain fade (which needs the group visible) and the vegetation share it —
    // vegetation is held back by scaling it to nothing until the deck covers the view
    const veg = vegetationRef.current
    // Switched on in the MIDDLE of the deck (slabs span ~10.5-15.5, thickest at the centre), not at CLOUD_TOP - 0.5:
    // at y = 15 the deck is at its thinnest and a scan (veg-reveal-scan.mjs) saw the frame diff jump 3 -> 15 as
    // 25 instanced meshes appeared at once.
    const vegetationOn = k.pos[1] < VEG_REVEAL_Y
    // A hard on/off made trees, grass and flowers appear in one frame (frame diff 3 -> 15, and still 18 when moved
    // into the deck), and scaling them up out of the ground read as plants growing. So the layer dissolves in
    // (lib/vegFade.ts: every vegetation material is dithered against one uniform) over ~1.6 units of descent.
    if (veg && (warm.active || frameNo.current++ % 10 === 0 || veg.children.length !== vegCount.current)) {
      vegCount.current = veg.children.length
      patchVegFade(veg)
    }
    vegFade.value = warm.active && override === null ? 1 : smoothstep(VEG_REVEAL_Y, VEG_FULL_Y, k.pos[1])
    if (veg) veg.visible = vegetationOn

    // ---- pre-roll: the first draw of the island, behind the loading screen ---------------------------------
    // Three uploads textures/geometry and links shader programs on an object's FIRST DRAW, and nothing here is
    // drawn until the camera is near it, so all of that used to land mid-descent: a 2.4 s main-thread block when
    // the island mounted (y ~ 22, clouds already drifting past the lens) and another 1.4 s when the vegetation
    // was revealed inside the deck (measured on the RTX 4070: textures 44 -> 155, geometries 30 -> 65, programs
    // 22 -> 33). Compiling ahead (renderer.compile) moved the programs and left most of the block, because the
    // uploads were the bulk.
    // So the island is mounted from the first frame and drawn once, at a scale too small to see, one child at a
    // time, while the loading screen is still up and the timeline is held at 0. The descent only starts when
    // that is done (App holds the loading screen on `descentWarm`), and then nothing in it is a first draw.
    // `?warmveg=0` skips all of this (A/B captures).
    if (warm.active && override === null) {
      const grp = islandGroup.current
      if (grp && veg) {
        grp.visible = true
        grp.scale.setScalar(1e-4)
        veg.visible = true
        warm.frames++
        // The terrain and sea switch from transparent to opaque once the deck covers the view (seaFade 1), and
        // three's OPAQUE define follows `transparent`, so that switch is a program rebuild: a 150 ms hitch at
        // y = 12.5, in the middle of the cloud crossing. Draw both variants here, in alternating 20-frame runs.
        seaFade.current = Math.floor(warm.frames / 20) % 2 === 1 ? 1 : 0
        // The creature is mounted for the whole descent but `visible: false` until it sets off, so its fur
        // shells were also first drawn mid-take (programs 35 -> 40, a 320 ms block at the walk-in).
        const cw = creatureWrap.current
        if (cw) {
          cw.position.set(0, 0, 0)
          cw.scale.setScalar(1e-4)
          cw.visible = true
        }
        for (const c of veg.children) if (!warm.shown.has(c)) c.visible = false
        // one child per frame: each one's first draw is ~1/30 of the total instead of all of it at once
        const next = veg.children.find((c) => !warm.shown.has(c))
        if (next) {
          next.visible = true
          warm.shown.add(next)
          warm.lastGrowth = warm.frames
        }
        const settled = warm.frames - warm.lastGrowth > 24 && veg.children.length > 0
        // never hold the screen for ever: a missing asset must not become a black screen
        if (settled || warm.frames > 900) {
          for (const c of veg.children) c.visible = true
          grp.scale.setScalar(1)
          grp.visible = false
          veg.visible = false
          if (creatureWrap.current) creatureWrap.current.visible = false
          warm.active = false
          seaFade.current = 0
          useStore.getState().setDescentWarm(true)
        }
      }
    }

    // DEV ONLY, for the film's capture script (scripts/record-film-descent.mjs): read-only handles so it can project
    // the creature's feet / height to the screen every frame (the film hands Pip over from the game at that exact spot).
    if (import.meta.env.DEV) {
      const w = window as any
      w.__cam = persp
      w.__pipWrap = creatureWrap.current
    }

    if (p >= 1 && !done.current) {
      done.current = true
      setStage('approach')
    }
  })

  const finish = () => {
    if (done.current) return
    // Tap to skip: fast-forward the same path instead of cutting. If it is already
    // fast-forwarding, a second tap finishes immediately.
    if (skipBoost.current > 0) {
      done.current = true
      progress.current = 1
      setStage('approach')
      return
    }
    skipBoost.current = 0.0001
  }

  // keep `gl` referenced so a future motion-blur pass can read the drawing buffer
  void gl
  void journeyEase

  return (
    <group onClick={finish}>
      {!islandMounted && <color attach="background" args={['#05060a']} />}

      {/* the planet, as the ground under the island */}
      <group ref={earthRoot}>
        <RealEarth position={[0, 0, 0]} sunDir={earthSun} fadeRef={earthFade} site={site} spinRef={spin} />
      </group>

      <group ref={islandGroup} visible={false}>
        {islandMounted && (
          // Its own Suspense: if anything is still loading, only the island waits — never the planet.
          <Suspense fallback={null}>
            <RealIsland grade={lightGrade} seaFadeRef={seaFade} vegetationRef={vegetationRef} skyAmountRef={skyAmt} />
            <Particles />
          </Suspense>
        )}
      </group>

      {/* Mounted for the whole descent so its fur shaders are compiled long before it
          is seen; it is invisible (scale 0) until it sets off. */}
      <group ref={creatureWrap} visible={false}>
        <Creature ref={creatureRef} scale={1} lightDir={sunDir} />
      </group>

      <CloudDeck altitudeRef={altitude} grade={lightGrade} />

      <Stars />
    </group>
  )
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Scratch vector for projecting the destination to the screen (no allocation per frame). */
const projected = new THREE.Vector3()

/**
 * A camera-centred star shell. The old one was a ball of radius 80-100 centred
 * on the Earth, but the camera started at z = -260, outside it — so the opening
 * frame showed a disc of stars with empty black all around it. This one follows
 * the camera, so there is no inside or outside to see from.
 */
function Stars() {
  const ref = useRef<THREE.Points>(null)
  const { camera } = useThree()
  const positions = useMemo(() => {
    const arr = new Float32Array(900 * 3)
    for (let i = 0; i < 900; i++) {
      const r = 400
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(THREE.MathUtils.lerp(-1, 1, Math.random()))
      arr[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      arr[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta)
      arr[i * 3 + 2] = r * Math.cos(phi)
    }
    return arr
  }, [])
  useFrame(() => {
    if (!ref.current) return
    ref.current.position.copy(camera.position)
    // stars belong to space: gone once the camera is in the atmosphere
    const alt = camera.position.y
    const m = ref.current.material as THREE.PointsMaterial
    m.opacity = 0.85 * smoothstep(14, 40, alt)
    ref.current.visible = m.opacity > 0.01
  })
  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={900} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial size={1.4} sizeAttenuation={false} color="#ffffff" transparent opacity={0.8} depthWrite={false} fog={false} />
    </points>
  )
}
