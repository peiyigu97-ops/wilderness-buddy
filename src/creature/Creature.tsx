import { useMemo, useRef, useState, forwardRef, useImperativeHandle } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import ShellFur, { type FurClearing } from '../materials/ShellFur'
import { useStore, Expression } from '../store'

export interface CreatureHandle {
  walkTo: (p: THREE.Vector3) => void
  /**
   * Place the creature at a horizontal world position immediately, cancelling
   * any walk in progress. Height is deliberately not settable here: the frame
   * loop owns `position.y` (it is the walk bounce / idle floor), so a vertical
   * move has to come from a parent group. SessionStage's handover uses this to
   * drive the creature across the island-to-desk swap.
   */
  setXZ: (x: number, z: number) => void
  /** 0..1: how far into a stretch it is — arms reach up and the body grows tall. Smoothed inside. */
  setStretch: (amount: number) => void
  /**
   * Let a caller own the creature's placement and tell it HOW to look while it is
   * placed: position (local x/z), which way to face, whether it is walking, and how
   * fast (world units per second, for the pace of the gait). The creature keeps doing
   * what only it can do — the bob, the squash-and-stretch, the turning, the blinking —
   * but does not choose where it goes. Used for the walk-in, which a pure function of
   * a clock places so that it is identical in real time, frozen for a screenshot, and
   * across the descent -> arrival stage swap (lib/creatureWalk.ts).
   */
  drive: (x: number, z: number, heading: number, moving: boolean, speed?: number) => void
  /**
   * Hold each eye open/closed regardless of the blink timer (null = let it blink by itself).
   * Values are eye scale-Y (1 open, 0.12 closed — the same as a blink). Screen-left / screen-right
   * as seen from the front. Used for a wink in the demo-video poses (pip-studio).
   */
  setEyes: (screenLeft: number | null, screenRight: number | null) => void
  group: THREE.Group | null
}

const bodyGeo = new THREE.SphereGeometry(0.5, 48, 48)
const armGeo = new THREE.CapsuleGeometry(0.09, 0.18, 6, 10)
const legGeo = new THREE.CapsuleGeometry(0.1, 0.16, 6, 10)

/**
 * Where the fur parts: exactly around each eye and the mouth, like a plush toy's sewn-on
 * features nestled in the felt. The eyes protrude only ~2 cm past the skin and the mouth
 * barely at all, while the shells reach 9 cm out — without these the face sits under a
 * dozen opaque shells and reads as specks up close (owner, 12-12: "Pip 还是比较粗糙").
 * Units: the body sphere has radius 0.5, so tangent units = object units / 0.5.
 * The ellipses hug the feature (a round patch twice its size read as a blush).
 */
const EYE_HALF = 0.05 / 0.5           // visible eye cap ≈ 0.048 past the skin
function eyeClearing(x: number, open: number): FurClearing {
  return { dir: new THREE.Vector3(x, 0.08, 0.42).normalize(), halfW: EYE_HALF, halfH: EYE_HALF * Math.max(0.3, Math.min(1.15, open)), feather: 0.35 }
}
/** mouth ellipse per expression: centre (object x, y) and half extents, from expressionMouth() + the 0.012 tube */
function mouthClearing(e: Expression): FurClearing {
  const m: Record<string, [number, number, number]> = {
    happy: [-0.142, 0.092, 0.032],
    wanting: [-0.08, 0.06, 0.06],
    curious: [-0.08, 0.05, 0.05],
    sleepy: [-0.036, 0.062, 0.024],
    neutral: [-0.138, 0.062, 0.022]
  }
  const [y, hw, hh] = m[e] ?? m.neutral
  return { dir: new THREE.Vector3(0, y, 0.48).normalize(), halfW: hw / 0.5, halfH: hh / 0.5, feather: 0.45 }
}

/**
 * The companion creature: round pink-coral body, two glossy dot eyes, a small
 * mouth, stubby limbs. Shell-textured fur (see ShellFur/FurMaterial). No
 * accessories, no clothing, per CLAUDE.md.
 */
const Creature = forwardRef<CreatureHandle, {
  scale?: number
  lightDir?: THREE.Vector3
  lightColor?: string
  ambient?: string
  rimTint?: string
  shellCount?: number
  onArrive?: () => void
}>(function Creature(
  { scale = 1, lightDir, lightColor, ambient, rimTint = '#ffe6d8', shellCount = 20, onArrive },
  ref
) {
  const group = useRef<THREE.Group>(null)
  const bob = useRef(0)
  const [target, setTarget] = useState<THREE.Vector3 | null>(null)
  const [blinkT, setBlinkT] = useState(0)
  const expression = useStore((s) => s.expression)
  const nextBlinkAt = useRef(2 + Math.random() * 3)
  const squash = useRef(1)
  /** Set while a caller is driving the creature (see CreatureHandle.drive). */
  const driven = useRef<{ heading: number; moving: boolean; speed: number } | null>(null)
  /** target and smoothed stretch amount (see CreatureHandle.setStretch) */
  const stretchTarget = useRef(0)
  const stretchNow = useRef(0)
  const armL = useRef<THREE.Mesh>(null)
  const armR = useRef<THREE.Mesh>(null)
  const [eyeHold, setEyeHold] = useState<[number | null, number | null]>([null, null])

  useImperativeHandle(ref, () => ({
    setEyes: (l: number | null, r: number | null) => setEyeHold([l, r]),
    walkTo: (p: THREE.Vector3) => {
      driven.current = null
      setTarget(p.clone())
    },
    drive: (x: number, z: number, heading: number, moving: boolean, speed = 0.5) => {
      driven.current = { heading, moving, speed }
      setTarget(null)
      if (!group.current) return
      group.current.position.x = x
      group.current.position.z = z
    },
    setStretch: (a: number) => {
      stretchTarget.current = Math.min(1, Math.max(0, a))
    },
    setXZ: (x: number, z: number) => {
      driven.current = null
      setTarget(null)
      if (!group.current) return
      group.current.position.x = x
      group.current.position.z = z
    },
    group: group.current
  }))

  useFrame((_state, rawDt) => {
    if (!group.current) return
    // A stalled frame (shader compile, tab switch) reports a delta of seconds;
    // unclamped, the walk jumps straight to its target. Same 50 ms bound the
    // handover uses.
    const dt = Math.min(rawDt, 0.05)
    bob.current += dt

    // walking toward target
    let moving = false
    if (target && group.current) {
      const pos = group.current.position
      const dir = new THREE.Vector3().subVectors(target, pos)
      dir.y = 0
      const dist = dir.length()
      if (dist > 0.05) {
        dir.normalize()
        const speed = 1.1
        pos.addScaledVector(dir, Math.min(speed * dt, dist))
        const targetAngle = Math.atan2(dir.x, dir.z)
        group.current.rotation.y = THREE.MathUtils.damp(group.current.rotation.y, targetAngle, 6, dt)
        moving = true
      } else {
        setTarget(null)
        onArrive?.()
      }
    }

    // driven by a caller: it chose the position, so only the body language is ours
    let gait = 9
    const d = driven.current
    if (d) {
      moving = d.moving
      // a slow stroll gets a slow, easy step; a brisk one a quick patter
      gait = THREE.MathUtils.clamp(2.5 + d.speed * 9, 3.5, 9)
      if (d.moving) group.current.rotation.y = THREE.MathUtils.damp(group.current.rotation.y, d.heading, 7, dt)
      else group.current.rotation.y = THREE.MathUtils.damp(group.current.rotation.y, d.heading, 4, dt)
    }

    // a deliberate stretch: smoothed so a caller can hand it any curve without a pop
    stretchNow.current = THREE.MathUtils.damp(stretchNow.current, stretchTarget.current, 6, dt)
    const st = stretchNow.current
    // the arms rise (centre up, tips out) and the body grows tall
    if (armL.current && armR.current) {
      armL.current.position.y = THREE.MathUtils.lerp(-0.05, 0.34, st)
      armR.current.position.y = THREE.MathUtils.lerp(-0.05, 0.34, st)
      armL.current.rotation.z = THREE.MathUtils.lerp(0.5, 0.85, st)
      armR.current.rotation.z = THREE.MathUtils.lerp(-0.5, -0.85, st)
    }

    // squash & stretch while moving, slow breathing while idle
    const breath = Math.sin(bob.current * 1.1) * 0.02
    const moveBounce = moving ? Math.abs(Math.sin(bob.current * gait)) * 0.06 : 0
    const targetSquash = (moving ? 1 - moveBounce * 0.5 : 1 + breath) + st * 0.2
    squash.current = THREE.MathUtils.damp(squash.current, targetSquash, 8, dt)
    group.current.scale.set(scale / Math.sqrt(squash.current), scale * squash.current, scale / Math.sqrt(squash.current))
    group.current.position.y = moving ? Math.abs(Math.sin(bob.current * gait)) * 0.04 : 0

    // blink timer
    nextBlinkAt.current -= dt
    if (nextBlinkAt.current <= 0 && blinkT <= 0) {
      setBlinkT(0.12)
      nextBlinkAt.current = 2.5 + Math.random() * 4
    }
    if (blinkT > 0) setBlinkT((b) => Math.max(0, b - dt))
  })

  const eyeScaleY = blinkT > 0 ? 0.12 : expressionEyeScale(expression)
  const eyeL = eyeHold[0] ?? eyeScaleY
  const eyeR = eyeHold[1] ?? eyeScaleY
  const mouthShape = expressionMouth(expression)
  const clearings = useMemo(
    () => [eyeClearing(-0.16, eyeL), eyeClearing(0.16, eyeR), mouthClearing(expression)],
    [eyeL, eyeR, expression]
  )

  return (
    <group ref={group}>
      {/* body */}
      <ShellFur
        geometry={bodyGeo}
        count={shellCount}
        furLength={0.09}
        colorBase="#d9668f"
        colorTip="#ff9fc0"
        rim={rimTint}
        lightDir={lightDir}
        lightColor={lightColor}
        ambient={ambient}
        clearings={clearings}
      />

      {/* eyes */}
      <group position={[0, 0.08, 0.42]}>
        <Eye x={-0.16} scaleY={eyeL} />
        <Eye x={0.16} scaleY={eyeR} />
      </group>

      {/* mouth */}
      <mesh position={[0, -0.08, 0.47]} rotation={[0, 0, mouthShape.rotation]}>
        <torusGeometry args={[mouthShape.radius, 0.012, 8, 24, mouthShape.arc]} />
        <meshStandardMaterial color="#5a2436" roughness={0.6} />
      </mesh>

      {/* stubby arms */}
      <mesh ref={armL} geometry={armGeo} position={[-0.42, -0.05, 0.05]} rotation={[0, 0, 0.5]} castShadow>
        <meshStandardMaterial color="#e27ba0" roughness={0.9} />
      </mesh>
      <mesh ref={armR} geometry={armGeo} position={[0.42, -0.05, 0.05]} rotation={[0, 0, -0.5]} castShadow>
        <meshStandardMaterial color="#e27ba0" roughness={0.9} />
      </mesh>

      {/* stubby legs */}
      <mesh geometry={legGeo} position={[-0.18, -0.52, 0]} castShadow>
        <meshStandardMaterial color="#e27ba0" roughness={0.9} />
      </mesh>
      <mesh geometry={legGeo} position={[0.18, -0.52, 0]} castShadow>
        <meshStandardMaterial color="#e27ba0" roughness={0.9} />
      </mesh>
    </group>
  )
})

function Eye({ x, scaleY }: { x: number; scaleY: number }) {
  return (
    <group position={[x, 0, 0]} scale={[1, scaleY, 1]}>
      <mesh>
        <sphereGeometry args={[0.065, 20, 20]} />
        <meshPhysicalMaterial color="#0c0c10" roughness={0.08} clearcoat={1} clearcoatRoughness={0.05} />
      </mesh>
      <mesh position={[0.02, 0.025, 0.05]}>
        <sphereGeometry args={[0.015, 8, 8]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
    </group>
  )
}

function expressionEyeScale(e: Expression) {
  switch (e) {
    case 'sleepy':
      return 0.4
    case 'happy':
      return 1.1
    case 'curious':
      return 1.15
    default:
      return 1
  }
}

function expressionMouth(e: Expression): { radius: number; arc: number; rotation: number } {
  switch (e) {
    case 'happy':
      return { radius: 0.09, arc: Math.PI * 0.8, rotation: Math.PI }
    case 'wanting':
      return { radius: 0.05, arc: Math.PI * 1.6, rotation: Math.PI * 0.5 }
    case 'curious':
      return { radius: 0.04, arc: Math.PI * 2, rotation: 0 }
    case 'sleepy':
      return { radius: 0.06, arc: Math.PI * 0.6, rotation: 0 }
    default:
      return { radius: 0.07, arc: Math.PI * 0.6, rotation: Math.PI }
  }
}

export default Creature
