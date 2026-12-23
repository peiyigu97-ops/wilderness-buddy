import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useStore } from './store'
import Effects from './postprocessing/Effects'
import QualityGovernor from './postprocessing/QualityGovernor'
import GradeOverlay from './ui/GradeOverlay'
import DescentScene from './scenes/DescentScene'
import SessionStage from './scenes/SessionStage'
import RealAssetsTestScene from './scenes/RealAssetsTestScene'
import HUD from './ui/HUD'
import GazeWatch from './ui/GazeWatch'
import SceneFade from './ui/SceneFade'
import { lightGradeSettings } from './shaders/paletteTypes'
import { getAir } from './world/islandProfile'
import { pickCare, askLine, CARE_TUNING, careById } from './lib/care'

/** Stages during which the working session (and so the body-care clock) is running. */
const SESSION_STAGES: string[] = ['working', 'estimateReached', 'overtime']
/** ...and the ones in which the creature may speak up about the body. */
const ASK_STAGES: string[] = ['working', 'overtime']

function SessionClock() {
  const stage = useStore((s) => s.stage)
  const timeScale = useStore((s) => s.timeScale)
  const addElapsed = useStore((s) => s.addElapsed)
  const setStage = useStore((s) => s.setStage)
  const touchActivity = useStore((s) => s.touchActivity)

  useFrame((_, dt) => {
    if (stage === 'working' || stage === 'overtime') {
      addElapsed(dt * timeScale)
      const share = useStore.getState().elapsedSeconds / Math.max(1, useStore.getState().estimateMinutes * 60)
      if (stage === 'working' && share >= 1) setStage('estimateReached')
    }
    // The session clock runs through the whole working part of the day — including past the
    // estimate and while a request is open — because the body does not care about the estimate.
    if (SESSION_STAGES.includes(stage)) useStore.getState().tickSession(Math.min(dt, 0.05) * timeScale)
  })

  // global activity listeners
  useEffect(() => {
    const onActivity = () => touchActivity()
    window.addEventListener('mousemove', onActivity)
    window.addEventListener('keydown', onActivity)
    window.addEventListener('pointerdown', onActivity)
    return () => {
      window.removeEventListener('mousemove', onActivity)
      window.removeEventListener('keydown', onActivity)
      window.removeEventListener('pointerdown', onActivity)
    }
  }, [touchActivity])

  // The care scheduler: once a second, ask lib/care what (if anything) the creature should
  // wish for now. It only ever ASKS; it never moves the stage. A request is an overlay on
  // 'working' — the real desk stays in view — and only an open-space request, after the space
  // has been checked, brings the island back (see ui/SpaceCheck and the 'outing' stage).
  useEffect(() => {
    const id = setInterval(() => {
      const s = useStore.getState()
      // 'estimateReached' has its own question open ("Did you finish?"); two conversations at once is
      // exactly the interruption this is meant to avoid, so requests wait for the user to answer it
      if (!ASK_STAGES.includes(s.stage) || s.careRequest) return
      const idleSeconds = (Date.now() - s.lastActivityAt) / 1000
      const pick = pickCare(s.sessionSeconds, s.care, { idleSeconds })
      if (pick) s.askCare(pick, s.sessionSeconds)
    }, 1000)
    return () => clearInterval(id)
  }, [])

  // A request that is not answered quietly lapses and counts as "later": the creature is not
  // hurt and does not nag (CLAUDE.md: it never commands, the user is always in control).
  const careRequest = useStore((s) => s.careRequest)
  const careLater = useStore((s) => s.careLater)
  const gatePhase = useStore((s) => s.gate.phase)
  useEffect(() => {
    if (!careRequest) return
    // Once the user has said yes to a movement request the request is theirs, not ours: the
    // lapse timer must not run while the space is being scanned or during the outing itself.
    // (It used to be set when the request opened and never cancelled, so 28 s later it quietly
    // closed a request the user was in the middle of — the stretch vanished from the journal.)
    // The effect re-runs when the gate phase changes, which clears the timer set below.
    if (gatePhase === 'scanning' || gatePhase === 'blocked' || gatePhase === 'ready') return
    const id = setTimeout(() => careLater(useStore.getState().sessionSeconds), CARE_TUNING.lapseRealSeconds * 1000)
    return () => clearTimeout(id)
  }, [careRequest, careLater, gatePhase])

  return null
}

/**
 * Exposure is a property of the grade, not of the app: night needs a stop and a half more than day.
 * Written straight onto the renderer so it also survives the post-processing composer.
 */
function Exposure({ value }: { value: number }) {
  const gl = useThree((s) => s.gl)
  useLayoutEffect(() => {
    gl.toneMappingExposure = value
  }, [gl, value])
  return null
}

/** Dev only: exposes the renderer so diagnosis/lighting/hitch-probe*.mjs can watch program/texture/geometry growth. */
function DebugBridge() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  useLayoutEffect(() => {
    if (import.meta.env.DEV) {
      ;(window as any).__gl = gl
      ;(window as any).__scene = scene
      ;(window as any).__camera = camera
    }
  }, [gl, scene, camera])
  return null
}

/**
 * Aerial haze is a property of looking THROUGH air, and the distance fog approximates it only while the
 * camera sits inside the haze layer, which is where it was tuned (arrival, 1.5-2 m up). In the descent the
 * camera looks DOWN from 15+ m: the sea 25-40 m away is then fogged all the way to the sky's pale colour,
 * and the whole frame turns into one flat wash. Measured on the day descent: mean luma 169.7 / saturation
 * 0.51, and removing the fog entirely takes it to 123.3 / 0.73 — the fog was doing nearly all of it, while
 * moving the dome's own sun direction moved it by 0.6 (diagnosis/lighting, sky-measure.py).
 *
 * So during the descent the fog's far distance stretches with the camera's height above the water: the same
 * view from higher up sees the ground below through less air, which is what a haze layer actually does. At
 * ground level the factor is exactly 1, so every other stage keeps the grade's own fog numbers untouched.
 */
const FOG_ALT_START = 3   // metres above the waterline where the stretch starts (the arrival camera is below this)
const FOG_ALT_SPAN = 12   // metres over which it reaches full stretch
const FOG_ALT_K = 3.2     // how many times the far distance becomes at full stretch
/** `?altfog=0` keeps the old ground-level fog in every stage (A/B captures, and an escape hatch like ?rays=0). */
/** `?warmveg=0` skips the descent's pre-roll (A/B captures of the cloud-crossing hitch). */
const PREROLL_ENABLED = new URLSearchParams(window.location.search).get('warmveg') !== '0'
const ALT_FOG_ENABLED = typeof window === 'undefined' || new URLSearchParams(window.location.search).get('altfog') !== '0'

function AltitudeFog({ near, far, active }: { near: number; far: number; active: boolean }) {  useFrame(({ camera, scene }) => {
    const fog = scene.fog as THREE.Fog | null
    if (!fog || !(fog as any).isFog) return
    const t = active ? Math.min(1, Math.max(0, (camera.position.y - FOG_ALT_START) / FOG_ALT_SPAN)) : 0
    // both ends move together: the haze layer recedes as the camera climbs, so the ramp keeps its shape
    const k = 1 + t * (FOG_ALT_K - 1)
    fog.near = near * k
    fog.far = far * k
  })
  return null
}

export default function App() {
  const stage = useStore((s) => s.stage)
  const lightGrade = useStore((s) => s.lightGrade)
  const showRealAssetTest = useStore((s) => s.showRealAssetTest)
  const [minWaited, setMinWaited] = useState(false)
  const [gaveUp, setGaveUp] = useState(false)
  const descentWarm = useStore((s) => s.descentWarm)

  useEffect(() => {
    const t = setTimeout(() => setMinWaited(true), 450)
    // the loading screen waits for the descent's pre-roll (DescentScene), but never for ever
    const g = setTimeout(() => setGaveUp(true), 15000)
    return () => {
      clearTimeout(t)
      clearTimeout(g)
    }
  }, [])
  const loaded = minWaited && (descentWarm || gaveUp || !PREROLL_ENABLED || stage !== 'descent')

  // the place's own air (islandProfile.ts `air`): re-read when the destination changes
  const destId = useStore((s) => s.destination?.id)
  const settings = useMemo(() => ({ ...lightGradeSettings[lightGrade], ...getAir(lightGrade) }), [lightGrade, destId])
  const sunDir = useMemo(() => new THREE.Vector3(0.4, 0.8, 0.3), [])
  const roomLightColor = useMemo(() => new THREE.Color(settings.keyColor), [settings.keyColor])

  const is3DOutdoor = stage === 'descent' || stage === 'approach'
  const isDesk = ['deskIntro', 'ask', 'working', 'estimateReached', 'overtime', 'ending'].includes(stage)
  // Everything from arrival to the end of the session is one continuous stage:
  // the creature is mounted once and the world around it swaps (see
  // SessionStage.tsx). Only the opening descent and the stretch scene are
  // separate.
  const isSession = stage === 'approach' || isDesk || stage === 'outing'

  return (
    <>
      {!loaded && <LoadingScreen />}
      <Canvas
        shadows
        dpr={[1, 1.75]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        camera={{ fov: 42, near: 0.05, far: 600 }}
        style={{ opacity: loaded ? 1 : 0, transition: 'opacity 0.6s ease, filter 900ms ease', filter: settings.canvasFilter }}
      >
        <color attach="background" args={['#05060a']} />
        <fog attach="fog" args={[settings.fog, settings.fogNear, settings.fogFar]} />
        <AltitudeFog near={settings.fogNear} far={settings.fogFar} active={ALT_FOG_ENABLED && stage === 'descent'} />
          <DebugBridge />
        <Suspense fallback={null}>
          <SessionClock />
          <QualityGovernor />
          <Exposure value={settings.exposure} />
          {showRealAssetTest ? (
            <RealAssetsTestScene />
          ) : (
            <>
              {stage === 'descent' && <DescentScene sunDir={sunDir} />}
              {isSession && <SessionStage sunDir={sunDir} />}
            </>
          )}
          {/* shafts only where this island's sky is the backdrop: the approach and the outing, not the desk
              (island hidden) and not the space descent (no sky) */}
          <Effects dofEnabled={isDesk && stage !== 'outing'} raysEnabled={stage === 'approach' || stage === 'outing'} />
        </Suspense>
      </Canvas>
      <GradeOverlay />
      {/* the gaze dwell rule (lib/gaze.ts): one indirect line after the user has stared at one spot for five minutes */}
      <GazeWatch />
      <HUD />
      <SceneFade />
    </>
  )
}

function LoadingScreen() {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#05060a',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 50
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: '50%',
            background: 'radial-gradient(circle at 35% 35%, #ff9fc0, #d9668f 70%)',
            boxShadow: '0 0 24px 4px rgba(255,159,192,0.45)',
            animation: 'pulse 1.4s ease-in-out infinite'
          }}
        />
        <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, letterSpacing: '0.08em' }}>waking up the wilderness…</div>
      </div>
      <style>{`@keyframes pulse { 0%,100% { transform: scale(1); opacity: 0.85; } 50% { transform: scale(1.15); opacity: 1; } }`}</style>
    </div>
  )
}
