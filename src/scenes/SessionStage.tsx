import { useRef, useMemo, useEffect, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import RealIsland, { heightAt, BACKGROUND_INTENSITY, SKY_SUN } from '../world/RealIsland'
import SkyDome from '../world/SkyDome'
import Particles from '../world/Particles'
import Creature, { CreatureHandle } from '../creature/Creature'
import { useStore } from '../store'
import { deskCalibration } from '../calibration'
import { ISLAND_CAM } from '../lib/cameraConstants'
import { applyWalk, walkClock, walkU, STAND, WALK_SECONDS, CREATURE_ISLAND_SCALE } from '../lib/creatureWalk'
import { outingCamera, headPosition } from '../lib/outingCamera'
import { outingBeat } from '../lib/outing'
import { OUTING_SPOT } from '../lib/cameraConstants'
import { LightGradeKey } from '../shaders/paletteTypes'

/**
 * Everything from the creature's arrival through the end of the session, as ONE
 * persistent stage.
 *
 * Why this file exists (HANDOFF §10.8). The flow the design calls for is not a
 * cut between two worlds:
 *
 *   the creature appears in a continuous take and stands in the middle of the
 *   frame -> the user decides to start working -> the creature walks to the
 *   right -> everything except the creature (island, sea, sky) leaves -> the
 *   map marker and the time terrain take the stage -> when the user ends the
 *   session and wants to go outside with the creature, the same move runs
 *   backwards and the wilderness comes back.
 *
 * That is only possible if the creature is never destroyed. Previously it lived
 * inside DestinationScene and then inside DeskScene, so every stage boundary
 * destroyed and rebuilt it — there was nothing for a handover to hold on to.
 * Here it is mounted once, for the whole span approach..ending, and only
 * transforms change. The world is what swaps.
 *
 * The island leaves by shrinking toward the bottom-left, where the region card
 * sits, so the place literally becomes the map. Material fading is not an
 * option anyway: the water and grass are custom shader materials that ignore
 * `.opacity`.
 *
 * No virtual desk is drawn, by design: the real desk arrives as footage in post
 * (see calibration.ts), so this stage only lights the creature and holds its
 * contact shadow.
 */

const WORK_STAGES: string[] = [
  'deskIntro',
  'ask',
  'working',
  'estimateReached',
  'overtime',
  'ending'
]
// NOT in this list: 'outing'. While the user is on an outing the handover target is 0, so the
// same move that took the wilderness away (the creature steps off, the island shrinks into the
// map card) plays BACKWARDS and brings it back — "use the same operation to bring the wilderness
// back". The only way to reach 'outing' is through the space check (ui/CareRequest, lib/safetyGate).


// The island framing lives in lib/cameraConstants.ts, shared with the descent's
// camera path (lib/cameraPath.ts), whose last keyframe is derived from it. The
// two ends of the seam therefore cannot drift apart — a difference of even a few
// centimetres between them is a visible jump in what is meant to be one take.
//
// The creature stands 3.2 units from the lens (camera z 4.9, creature z 1.7).
// At the old 2.2 its body, legs included, was taller than the frame and the
// bottom was cut; at 3.2 it fills roughly 40% of the height, centred, with the
// island and sea visible around it.
/** Camera pose while working — the previous DeskScene framing. */
const DESK_CAM = { pos: new THREE.Vector3(0, 1.1, 2.1), look: new THREE.Vector3(0, 0.55, -0.2) }

/**
 * How far right it steps when the user starts the session. At the island camera the
 * creature is ~4 units away (it stands at the frame's centre, see lib/creatureWalk.ts),
 * so the visible half-width there is about 2.7 world units; 1.2 puts its centre near the
 * right third of the frame with the whole body, fur included, still in shot.
 */
const WALK_RIGHT_X = 1.2

const ISLAND_SCALE = CREATURE_ISLAND_SCALE

/** On an outing the creature stands this far AHEAD of the user (-Z), on dry ground — about three steps. */
const OUTING_AHEAD = 1.5
/** A little larger than on the arrival: it is closer to the user's eye, and a stretch needs to read. */
const OUTING_SCALE = 0.46
/**
 * Matches the old DeskScene exactly (it passed scale={0.55}). The handover
 * shrinks the creature from the island's 0.9 down to this as the world leaves,
 * so the work framing reads the same as the approved desk shot.
 */
const DESK_SCALE = 0.55

/**
 * The handover, as fractions of one progress value p (0 = island, 1 = working).
 * Timings are chosen so the beats read in the order the design describes: the
 * creature moves off to the right first, the world is already leaving before it
 * finishes, and the work framing only arrives once the world is gone.
 */
const P_WALK = 0.34 // creature finishes stepping right
const P_SHRINK_A = 0.28 // island starts shrinking
const P_SHRINK_B = 0.74 // island gone
const P_CAM = 0.66 // camera starts moving to the work pose/** the sky fades over this range of p, in step with the island shrinking (P_SHRINK_A..P_SHRINK_B) */
const SKY_FADE_A = 0.26
const SKY_FADE_B = 0.72
const P_SETTLE = 0.66 // creature eases to its desk spot, in step with the camera

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
/** Eased progress of a sub-range [a, b] of p. */
const seg = (p: number, a: number, b: number) => easeInOut(clamp01((p - a) / (b - a)))

/**
 * The sky behind the creature on the end-of-session page. The island has left by then and the desk is the dark
 * room, which made the summary a black page with a grey card on it. The creature stays on the page, so it stands in
 * the game's own sky (the same dome the descent and the arrival use), faded in over the first second and a half.
 */
function EndingSky({ grade }: { grade: LightGradeKey }) {
  const amount = useRef(0)
  const sun = useMemo(() => new THREE.Vector3(...SKY_SUN[grade]).normalize(), [grade])
  useFrame((_, dt) => {
    amount.current = Math.min(1, amount.current + Math.min(dt, 0.05) / 1.4)
  })
  return <SkyDome grade={grade} sunDir={sun} amountRef={amount} />
}

export default function SessionStage({ sunDir }: { sunDir: THREE.Vector3 }) {
  const stage = useStore((s) => s.stage)
  const lightGrade = useStore((s) => s.lightGrade) as LightGradeKey
  const setStage = useStore((s) => s.setStage)
  const setExpression = useStore((s) => s.setExpression)
  const touchActivity = useStore((s) => s.touchActivity)
  const { camera, scene } = useThree()

  const isWork = WORK_STAGES.includes(stage)

  const creatureRef = useRef<CreatureHandle>(null)
  const islandGroup = useRef<THREE.Group>(null)
  const workLights = useRef<THREE.Group>(null)
  const workDir = useRef<THREE.DirectionalLight>(null)
  const workAmb = useRef<THREE.AmbientLight>(null)
  const workHemi = useRef<THREE.HemisphereLight>(null)
  /** The anchor that carries the creature between island space and desk space. */
  const anchor = useRef<THREE.Group>(null)

  // Handover progress. A dev-panel jump straight into a work stage starts
  // already settled so the screenshot scripts stay instant; only a real
  // transition animates.
  const p = useRef(isWork ? 1 : 0)
  const pTarget = useRef(isWork ? 1 : 0)
  const arrivedOnce = useRef(false)
  const steppedRight = useRef(false)
  // The island's sky, tracked by progress (see the frame loop).
  // Seeded from the handover progress, never from the stage: the stage flips to
  // a work stage while p is still 0 (the island fully on screen), and a
  // stage-derived seed turned the sky off over a whole island for that frame.
  const skyOnRef = useRef(true)
  const [skyOn, setSkyOn] = useState(true)
  /** the sky dome's brightness, 1 -> 0 with the handover (it used to be a switch: a one-frame cut) */
  const skyAmtRef = useRef(1)
  /** Uniform scale of the island group, read by the water shader. */
  const shrinkRef = useRef(1)
  /**
   * The camera pose the handover starts from — whatever the user orbited to,
   * not a fixed constant. Recorded every frame while the island is live and the
   * orbit controls own the camera; the handover then eases away from it, and
   * holds it until P_CAM. Without this the camera was only ever written once
   * the handover reached P_CAM, so a jump back to p = 0 (the way home, or a
   * dev-panel scrub) left it parked at the desk framing.
   */
  const fromPos = useRef(ISLAND_CAM.pos.clone())
  const fromLook = useRef(ISLAND_CAM.look.clone())
  // Orbit controls are on only while the island is the whole picture. Tracked in
  // state (set from the frame loop) because the handover progress is a ref and
  // a ref read during render never triggers the re-render that re-enables them.
  // seconds since the outing began (real time, clamped per frame); the dev panel can pin it
  const outingClock = useRef(0)
  /** where the creature stands when the island is the picture, and how big — differs between the arrival and an outing */
  const baseScale = useRef(CREATURE_ISLAND_SCALE)
  const baseX = useRef(STAND.x)
  const baseZ = useRef(STAND.z)
  const orbitRef = useRef(!isWork)
  const [orbitOn, setOrbitOn] = useState(!isWork)

  // A jump straight into a work stage starts settled, with no island at all.
  useEffect(() => {
    if (p.current >= 0.999) {
      skyOnRef.current = false
      setSkyOn(false)
    }
  }, [])

  // Stage changes drive the handover target.
  useEffect(() => {
    pTarget.current = isWork ? 1 : 0
  }, [isWork])

  // Each outing starts its own clock from zero. Without this a second outing would begin with the
  // creature already mid-stretch and the camera already at the user's head.
  useEffect(() => {
    if (stage === 'outing') outingClock.current = 0
  }, [stage])

  // Place the camera for the island framing. OrbitControls keeps whatever pose
  // the camera has when it mounts, so without this the island is framed from
  // the canvas default (far too wide) until the user orbits.
  useEffect(() => {
    if (stage !== 'approach') return
    if (p.current > 0.001) return
    camera.position.copy(ISLAND_CAM.pos)
    camera.lookAt(ISLAND_CAM.look)
  }, [stage, camera])

  // Arriving hands over to the work framing — the scripted stand-in for the
  // user deciding to start.
  const handleArrive = () => {
    if (arrivedOnce.current) return
    arrivedOnce.current = true
    setExpression('happy')
    // The scripted stand-in for "the user decided to start". It must not fire
    // while a dev freeze is pinning the handover (capture scripts drive the
    // whole sequence themselves), or the real-time handover starts underneath
    // the frozen one.
    window.setTimeout(() => {
      if (useStore.getState().handoverProgressOverride === null) setStage('deskIntro')
    }, 1400)
  }

  useFrame((state, dt) => {
    // ---- advance the handover ---------------------------------------------
    // Clamp the step. A single stalled frame — a shader compile, a texture
    // upload, a tab regaining focus — can report a delta of seconds, and an
    // unclamped accumulator then teleports the whole handover to its end in
    // one frame, which is exactly the "world vanishes instantly" bug this
    // bounded to 50 ms of simulated time per frame instead.
    // Dev-only freeze (screenshots): pins the handover to an exact progress.
    const frozen = useStore.getState().handoverProgressOverride
    if (frozen !== null) {
      p.current = frozen
      pTarget.current = frozen
    } else if (p.current !== pTarget.current) {
      const dir = pTarget.current > p.current ? 1 : -1
      const step = Math.min(dt, 0.05) / 2.6 // about 2.6 s for the whole move
      p.current = clamp01(p.current + dir * step)
      if (dir > 0 && p.current >= 1) p.current = 1
      if (dir < 0 && p.current <= 0) p.current = 0
    }
    const pp = p.current

    // ---- the walk-in, then the step to the right ---------------------------
    // The walk-in is placed from walkClock, the same clock and the same function the
    // descent used for the first part of it (lib/creatureWalk.ts), so the creature does
    // not appear at the seam — it is simply still walking. Here that clock is carried on
    // with real time until it arrives.
    const walkOverride = useStore.getState().walkInProgressOverride
    if (walkOverride === null && stage === 'approach' && pp < 0.001) {
      walkClock.t = Math.min(WALK_SECONDS, walkClock.t + Math.min(dt, 0.05))
    }
    // once the session starts the walk is over, whatever the clock says
    if (pp > 0.001) walkClock.t = WALK_SECONDS

    const stepRight = seg(pp, 0, P_WALK)
    if (!arrivedOnce.current && walkClock.t >= WALK_SECONDS && pp < 0.001 && stage === 'approach') handleArrive()

    // ---- the island recedes toward the region card ------------------------
    if (islandGroup.current) {
      const shrink = seg(pp, P_SHRINK_A, P_SHRINK_B)
      const s = 1 - shrink
      islandGroup.current.visible = s > 0.004
      islandGroup.current.scale.setScalar(Math.max(0.0001, s))
      // drift toward the bottom-left, where "Today's region" sits in the HUD
      islandGroup.current.position.set(-2.1 * shrink, -1.35 * shrink, 0)
      // tell the water shader how much its world-space shore lookups are
      // currently compressed (see WaterMaterial's uShrink)
      shrinkRef.current = Math.max(0.0001, s)
    }

    // ---- work lighting ------------------------------------------------------
    // The rig used to be switched on in one frame as soon as the handover passed 5 %: a flat step in brightness of the
    // whole picture (measured in the recordings, and the same pop in reverse on the way out). Its intensities now
    // follow the handover, easing in over the first 35 % of it; it is only taken out of the scene at exactly 0.
    if (workLights.current) {
      workLights.current.visible = pp > 0.0005
      const wl = easeInOut(clamp01(pp / 0.35))
      if (workDir.current) workDir.current.intensity = 1.6 * wl
      if (workAmb.current) workAmb.current.intensity = 0.5 * wl
      if (workHemi.current) workHemi.current.intensity = 0.35 * wl
    }

    // ---- camera -------------------------------------------------------------
    // Three owners, never two at once:
    //
    //  OUTING   the camera is the user's head. It eases from the desk framing into the returning
    //           island and stands at the user's spot (lib/outingCamera.ts); from there only its
    //           HEADING moves, with the user's head (store.viewYaw: the mouse here, the head on a
    //           headset). Looking round is a rotation about the user's position, never an orbit
    //           around the creature — that would be the user walking in a circle.
    //  ARRIVAL  a directed shot, still. The camera sits at ISLAND_CAM and the user cannot turn it.
    //  HANDOVER the arrival/outing framing eases to the desk framing as the wilderness leaves.
    //
    // Keeping the arrival camera fixed is deliberate (the user asked for the opening to stay as
    // built): only an outing gives the user their own head.
    if (stage === 'outing') {
      const ov = useStore.getState().outingSecondsOverride
      if (ov === null) outingClock.current += Math.min(dt, 0.05)
      const t = ov ?? outingClock.current
      const cam = outingCamera(t, useStore.getState().viewYaw, { pos: DESK_CAM.pos, look: DESK_CAM.look }, useStore.getState().viewPitch)
      camera.position.copy(cam.pos)
      camera.lookAt(cam.look)
      const persp = camera as THREE.PerspectiveCamera
      if (Math.abs(persp.fov - cam.fov) > 1e-3) {
        persp.fov = cam.fov
        persp.updateProjectionMatrix()
      }
      // remember where the head is, so leaving eases from exactly here
      fromPos.current.copy(cam.pos)
      fromLook.current.copy(cam.look)
    } else {
      // the field of view settles back to the standard 42 after an outing's widening
      const persp = camera as THREE.PerspectiveCamera
      if (Math.abs(persp.fov - ISLAND_CAM.fov) > 1e-3) {
        persp.fov = THREE.MathUtils.damp(persp.fov, ISLAND_CAM.fov, 5, dt)
        if (Math.abs(persp.fov - ISLAND_CAM.fov) < 1e-3) persp.fov = ISLAND_CAM.fov
        persp.updateProjectionMatrix()
      }

      if (stage === 'approach' && pp < 0.001) {
        // the arrival: the directed shot, still
        fromPos.current.copy(ISLAND_CAM.pos)
        fromLook.current.copy(ISLAND_CAM.look)
        camera.position.copy(fromPos.current)
        camera.lookAt(fromLook.current)
      } else {
        const camT = seg(pp, P_CAM, 1)
        if (camT > 0) {
          camera.position.lerpVectors(fromPos.current, DESK_CAM.pos, camT)
          const look = new THREE.Vector3().lerpVectors(fromLook.current, DESK_CAM.look, camT)
          camera.lookAt(look)
        } else {
          // the handover owns the camera but has not started moving it: hold the framing the
          // island was left in
          camera.position.copy(fromPos.current)
          camera.lookAt(fromLook.current)
        }
      }
    }
    const orbit = false
    if (orbitRef.current !== orbit) {
      orbitRef.current = orbit
      setOrbitOn(orbit)
    }

    // ---- the anchor: creature world position ------------------------------
    // A pure function of p. The creature's own group sits at local (0,0,0) —
    // setXZ above is what steps it right — so the anchor alone decides where it
    // is in the world, and nothing reads the creature's position back. (The
    // first version solved for the anchor from the creature's live local
    // position, which fed on its own output and made the creature jitter between
    // frames.)
    //
    // Island phase: it stands on the island at (stepRight, standY, standZ).
    // Settle phase: that eases to the calibrated desk spot and the scale eases
    // down. Scale lives on the anchor because the creature writes its own
    // squash-and-stretch scale on its inner group.
    if (anchor.current) {
      if (stage === 'outing') {
        // On an outing the creature comes from the desk to a spot a few steps AHEAD of the user,
        // faces them, and then stretches with them (lib/outing.ts). It is placed from the same
        // clock as the camera, so the two arrive together.
        const ov = useStore.getState().outingSecondsOverride
        const t = ov ?? outingClock.current
        const beat = outingBeat(t)
        const head = headPosition()
        const ax = OUTING_SPOT.x
        const az = OUTING_SPOT.z - OUTING_AHEAD
        const to = new THREE.Vector3(ax, heightAt(ax, az) + 0.55 * OUTING_SCALE, az)
        const from = deskCalibration.creaturePosition.clone()
        anchor.current.visible = true
        const sc = THREE.MathUtils.lerp(DESK_SCALE, OUTING_SCALE, beat.arrive)
        anchor.current.position.lerpVectors(from, to, beat.arrive)
        // The desk spot is at height 0.03 but the island's ground under it is about 0.5, so a plain
        // lerp starts the creature BURIED in the terrain. Keep its feet on the ground all the way.
        // heightAt is in the ISLAND's own coordinates, and at the start of an outing the island is still a speck far off
        // to the lower left (scale ~0, shifted): clamping to its FULL-size ground height lifted the creature ~0.5 in
        // one frame (the jump in the recordings). The ground under it is the island's CURRENT transform of heightAt,
        // so the floor rises with the island as it grows, and at scale 1 it is exactly what it was.
        const ig = islandGroup.current
        const gs = ig ? Math.max(ig.scale.x, 1e-4) : 1
        const gx = ig ? ig.position.x : 0
        const gy = ig ? ig.position.y : 0
        const gz = ig ? ig.position.z : 0
        const ground = gy + heightAt((anchor.current.position.x - gx) / gs, (anchor.current.position.z - gz) / gs) * gs
        const floor = ground + 0.55 * sc
        if (anchor.current.position.y < floor) anchor.current.position.y = floor
        anchor.current.scale.setScalar(sc)
        // it walks toward its place, then turns to face the user (bearing: the user is at +Z of it)
        const toward = Math.atan2(to.x - from.x, to.z - from.z)
        creatureRef.current?.drive(0, 0, beat.walking ? toward : 0, beat.walking, 0.6)
        creatureRef.current?.setStretch(beat.stretch)
        // remember it, so the way home starts from where it stood
        baseX.current = ax
        baseZ.current = az
        baseScale.current = OUTING_SCALE
      } else if (pp < 0.001) {
        // the arrival: the walk-in, or standing where it ended up
        creatureRef.current?.setStretch(0)
        baseX.current = STAND.x
        baseZ.current = STAND.z
        baseScale.current = ISLAND_SCALE
        const t = walkOverride !== null ? walkOverride * WALK_SECONDS : walkClock.t
        applyWalk(anchor.current, creatureRef.current, t)
        // DEV ONLY, for capture scripts (scripts/record-triptych.mjs): `window.__pipStretch = 0..1` lets a script make
        // the creature stretch on a given frame, so three recordings of three places stretch on the same frame.
        if (import.meta.env.DEV) {
          const ps = (window as any).__pipStretch
          if (typeof ps === 'number') creatureRef.current?.setStretch(ps)
        }
      } else {
        // the handover (and the way home from an outing): from wherever it stood to the desk
        creatureRef.current?.setStretch(0)
        const settle = seg(pp, P_SETTLE, 1)
        const scale = THREE.MathUtils.lerp(baseScale.current, DESK_SCALE, settle)
        anchor.current.visible = true
        anchor.current.scale.setScalar(scale)

        const x = baseX.current + WALK_RIGHT_X * stepRight
        const island = new THREE.Vector3(x, heightAt(x, baseZ.current) + 0.55 * baseScale.current, baseZ.current)
        anchor.current.position.lerpVectors(island, deskCalibration.creaturePosition, settle)

        // stepping off to the right it walks (and faces that way); settled, it faces us
        const stepping = pp < P_WALK
        creatureRef.current?.drive(0, 0, stepping ? Math.PI / 2 : 0, stepping, 0.5)
      }
    }

    // ---- the island's sky leaves WITH the island ---------------------------
    // <Environment background> owns scene.background and a parent group's
    // `visible` cannot hide it (HANDOFF §6 pitfall 2), so it is switched off
    // by prop. It has to be driven by p, not by the stage: keying it to the
    // stage turned the sky off on the very first work frame, before the island
    // had started to shrink, and the whole wilderness went black at once.
    //
    // It is FADED with the island, not switched. The first version flipped `showSky` at one value of
    // p, so the whole sky changed in a single frame — measured by scripts/fullflow-assemble.py as a
    // luminance jump of 152 -> 3 (and 7 -> 154 when the wilderness came back): a hard cut inside what
    // is meant to be one unbroken take. Now the sky's brightness follows the island's shrink: the
    // background stays the island's own sky texture and only its intensity (scene.backgroundIntensity)
    // is ramped, from full at the arrival down to nothing as the island leaves the frame, and back up
    // as it returns. Only once it has reached zero is the sky switched off, which at that point changes
    // nothing on screen (black to near-black).
    const skyAmt = 1 - seg(pp, SKY_FADE_A, SKY_FADE_B)
    skyAmtRef.current = skyAmt
    const skyOn = skyAmt > 0.002
    if (skyOnRef.current !== skyOn) {
      skyOnRef.current = skyOn
      setSkyOn(skyOn)
    }
    if (skyOn && scene.background && (scene.background as THREE.Texture).isTexture) {
      scene.backgroundIntensity = BACKGROUND_INTENSITY[lightGrade] * skyAmt
    }

    // ---- mouse-as-head-movement, work framing only -------------------------
    if (pp >= 0.999) {
      const px = state.pointer.x * 0.12
      const py = state.pointer.y * 0.06
      camera.position.x = THREE.MathUtils.damp(camera.position.x, px, 5, dt)
      camera.position.y = THREE.MathUtils.damp(camera.position.y, DESK_CAM.pos.y + py, 5, dt)
      camera.lookAt(DESK_CAM.look)
    }

    // DEV ONLY, for capture scripts (scripts/record-terrain.mjs): a script-owned camera. Runs last, so it
    // wins over every owner above. `window.__freeCam = { pos, look, fov, hideCreature }`; unset = no effect.
    if (import.meta.env.DEV) {
      ;(window as any).__scene = state.scene
      // read-only handles for the film's capture scripts (same as DescentScene): project Pip's feet / height per frame
      ;(window as any).__cam = state.camera
      ;(window as any).__pipWrap = anchor.current
      // `window.__pipHide = true`: the film takes Pip over from here (its own overlay draws it), so the plate goes on without it
      if ((window as any).__pipHide && anchor.current) anchor.current.visible = false
      const fc = (window as any).__freeCam as
        | { pos: [number, number, number]; look: [number, number, number]; fov?: number; hideCreature?: boolean }
        | undefined
      if (fc) {
        camera.position.set(fc.pos[0], fc.pos[1], fc.pos[2])
        camera.lookAt(fc.look[0], fc.look[1], fc.look[2])
        const persp = camera as THREE.PerspectiveCamera
        if (fc.fov && Math.abs(persp.fov - fc.fov) > 1e-3) {
          persp.fov = fc.fov
          persp.updateProjectionMatrix()
        }
        if (anchor.current && fc.hideCreature) anchor.current.visible = false
      }
    }
  })

  const showIsland = stage === 'approach' || isWork || stage === 'outing'

  return (
    <>
      {showIsland && (
        <group ref={islandGroup}>
          <RealIsland grade={lightGrade} showSky={skyOn} skyAmountRef={skyAmtRef} shrinkRef={shrinkRef} />
          <Particles />
        </group>
      )}

      {stage === 'ending' && <EndingSky grade={lightGrade} />}

      {/* Light rig for the work framing. Deliberately no virtual desk: the real
          one arrives as footage in post, so this only has to light the
          creature and hold its contact shadow. */}
      <group ref={workLights} visible={false}>
        <directionalLight
          ref={workDir}
          position={[1.5, 2.4, 1.2]}
          intensity={0}
          color="#ffe8d6"
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.0015}
        />
        <ambientLight ref={workAmb} intensity={0} color="#dcd3ff" />
        <hemisphereLight ref={workHemi} args={['#fff3e0', '#30261c', 0]} />
      </group>

      {/* THE ANCHOR. Mounted once for the whole span; only its transform moves,
          which is what makes the handover continuous. */}
      <group ref={anchor} onPointerMove={() => touchActivity()}>
        <Creature ref={creatureRef} scale={1} lightDir={sunDir} onArrive={handleArrive} />
      </group>

      <OrbitControls
        makeDefault
        enabled={orbitOn}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={2.2}
        maxDistance={9}
        maxPolarAngle={Math.PI * 0.49}
        target={ISLAND_CAM.look}
      />
    </>
  )
}
