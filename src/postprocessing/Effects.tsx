import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  EffectComposer,
  Bloom,
  DepthOfField,
  Vignette,
  Noise,
  ChromaticAberration,
  SMAA,
  ToneMapping,
  N8AO,
  GodRays
} from '@react-three/postprocessing'
import { BlendFunction, KernelSize, LUT3DEffect, ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { useStore } from '../store'
import { TIERS } from '../lib/quality'
import { gradeMix } from '../lib/spaceGrade'
import { GRADE_LUT, createGradeLut, fillGradeLut, mixParams, type GradeParams } from '../lib/gradeLut'

/**
 * Where the visible sun sits, as a direction from the camera — NOT the key light's direction.
 *
 * The key light (RealIsland SUN_BY_GRADE) puts the day sun off to the LEFT of the arrival camera, the night one
 * BEHIND it, and the sunset one 18 degrees above the top of the frame, because those angles are what give the
 * shadows their length and direction. God rays need the disc inside or just above the frame, so the shafts get their own
 * vector and the lighting keeps its composition. Only the sunset shows shafts: at 5 degrees of elevation they
 * work, at 13 the frame blows out, and at 22 nothing happens at all (measured, diagnosis/lighting/fx-out).
 */
const SHAFT_SUN: Partial<Record<'day' | 'sunset' | 'night', { dir: [number, number, number]; radius: number; color: string }>> = {
  sunset: { dir: [0.3, 0.09, -0.95], radius: 70, color: '#ffb07a' }
}

/** A sun the GodRays effect can see: a transparent, depth-less sphere far out along the shaft direction. */
function ShaftSun({ cfg, meshRef, amountRef }: { cfg: { dir: [number, number, number]; radius: number; color: string }; meshRef: React.MutableRefObject<THREE.Mesh | null>; amountRef: { current: number } }) {
  const camera = useThree((s) => s.camera)
  const dir = useMemo(() => new THREE.Vector3(...cfg.dir).normalize(), [cfg])
  useFrame(() => {
    // follows the camera, so it reads as a sky object rather than an island object
    meshRef.current?.position.copy(camera.position).addScaledVector(dir, 400)
    // the shafts fade in and out with the stage instead of switching (the sun orb and the rays used to appear in one frame)
    const m = meshRef.current?.material as THREE.MeshBasicMaterial | undefined
    if (m) m.opacity = amountRef.current
  })
  return (
    <mesh ref={meshRef} scale={cfg.radius} frustumCulled={false} renderOrder={-1}>
      <sphereGeometry args={[1, 24, 24]} />
      <meshBasicMaterial color={cfg.color} transparent opacity={0} depthWrite={false} toneMapped={false} fog={false} />
    </mesh>
  )
}

/** `?lut=0` turns the composer's colour grade off (A/B, and a way out if a driver misbehaves). */
const LUT_ENABLED = typeof window === 'undefined' || new URLSearchParams(window.location.search).get('lut') !== '0'
const RAYS_ENABLED = typeof window === 'undefined' || new URLSearchParams(window.location.search).get('rays') !== '0'
const GRADE_FADE_S = 0.9
/** how long the shafts and the depth of field take to come in or go out */
const RAMP_S = 0.9
const DOF_BOKEH = 2.5

/**
 * The colour grade, one LUT3DEffect and one texture for the whole session. A grade change does not swap the
 * texture (that would recompile the pass): it refills the same texture from parameters interpolated over
 * 0.9 s, which is what the CSS filter transition used to do. ~5 ms of CPU per frame, only while fading.
 */
function useGradeLut() {
  const grade = useStore((s) => s.lightGrade)
  const fx = useMemo(() => new LUT3DEffect(createGradeLut(GRADE_LUT[useStore.getState().lightGrade]), { blendFunction: BlendFunction.NORMAL }), [])
  const cur = useRef<GradeParams>(GRADE_LUT[grade])
  const anim = useRef<{ from: GradeParams; to: GradeParams; t: number } | null>(null)
  useLayoutEffect(() => {
    anim.current = { from: cur.current, to: GRADE_LUT[grade], t: 0 }
  }, [grade])
  useFrame((_, dt) => {
    // 0 in space, 1 elsewhere (lib/spaceGrade.ts): a uniform, so it costs nothing
    fx.blendMode.opacity.value = gradeMix.v
    const a = anim.current
    if (!a) return
    a.t = Math.min(1, a.t + dt / GRADE_FADE_S)
    const e = a.t * a.t * (3 - 2 * a.t)
    cur.current = a.t >= 1 ? a.to : mixParams(a.from, a.to, e)
    fillGradeLut(fx.lut as any, cur.current)
    if (a.t >= 1) anim.current = null
  })
  return fx
}

/**
 * The post stack, chosen by the quality tier (lib/quality.ts):
 *   minimal   tone mapping + SMAA + vignette         (integrated GPUs, "Low")
 *   standard  + bloom, grain                         ("Medium")
 *   full      + chromatic aberration, depth of field at the desk, hardware MSAA    ("High", "Ultra")
 *
 * MSAA history: an earlier note here said `multisampling={4}` + <Bloom> rendered a black frame "on this
 * GPU/driver" and forced 0. That was observed while Chrome was silently running on the Intel iGPU. A
 * minimal reproduction (diagnosis/msaa) renders correctly with MSAA 0/4/8, Bloom on/off, on BOTH the Intel
 * iGPU and the RTX 4070, so it is enabled on the tiers that can afford it. scripts/msaa-check.mjs re-checks
 * the REAL scene for a black frame on every tier: run it again after touching this file or three.
 */
export default function Effects({
  focusDistance = 0.02,
  dofEnabled = false,
  raysEnabled = false
}: {
  focusDistance?: number
  dofEnabled?: boolean
  /** true only while the island's own sky is on screen (approach, outing), never in the space descent */
  raysEnabled?: boolean
}) {
  const quality = useStore((s) => s.quality)
  const grade = useStore((s) => s.lightGrade) as 'day' | 'sunset' | 'night'
  const sunRef = useRef<THREE.Mesh | null>(null)
  const shaft = SHAFT_SUN[grade]
  const raysWanted = RAYS_ENABLED && raysEnabled && !!shaft && TIERS[quality].postStack !== 'minimal'
  // Shafts and depth of field used to be switched by the stage: one frame from nothing to the full effect (a visible
  // cut when the outing starts or ends, measured in the recordings). Each now has an amount that eases to its target
  // over RAMP_S; the effect stays mounted until the amount is back at 0, so the pass is not rebuilt mid-fade.
  const raysAmt = useRef(0)
  const dofAmt = useRef(0)
  const dofRef = useRef<any>(null)
  const [raysMounted, setRaysMounted] = useState(raysWanted)
  const [dofMounted, setDofMounted] = useState(dofEnabled)
  useFrame((_, dt) => {
    const step = Math.min(dt, 0.05) / RAMP_S
    raysAmt.current += Math.max(-step, Math.min(step, (raysWanted ? 1 : 0) - raysAmt.current))
    dofAmt.current += Math.max(-step, Math.min(step, (dofEnabled ? 1 : 0) - dofAmt.current))
    const rm = raysWanted || raysAmt.current > 0.001
    const dm = dofEnabled || dofAmt.current > 0.001
    if (rm !== raysMounted) setRaysMounted(rm)
    if (dm !== dofMounted) setDofMounted(dm)
    if (dofRef.current) dofRef.current.bokehScale = DOF_BOKEH * dofAmt.current
  })
  const rays = raysMounted && !!shaft && TIERS[quality].postStack !== 'minimal' && RAYS_ENABLED
  // the wrapper rebuilds its effect whenever its props change, so the element is built once
  const raysFx = useMemo(
    () => (
      <GodRays sun={sunRef} samples={50} density={0.96} decay={0.93} weight={0.22} exposure={0.4} clampMax={1}
        blur kernelSize={KernelSize.SMALL} resolutionScale={0.5} blendFunction={BlendFunction.SCREEN} />
    ),
    []
  )
  const tier = TIERS[quality]
  const lutFx = useGradeLut()
  const lut = LUT_ENABLED ? <primitive object={lutFx} /> : <></>

  // ChromaticAberration takes a Vector2, not an array.
  const caOffset = useMemo(() => new THREE.Vector2(0.0006, 0.0006), [])

  if (tier.postStack === 'minimal') {
    return (
      <EffectComposer key={`fx-${quality}`} multisampling={0}>
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        {lut}
        <SMAA />
        <Vignette eskil={false} offset={0.3} darkness={0.25} />
      </EffectComposer>
    )
  }

  if (tier.postStack === 'standard') {
    return (
      <>
      {rays && shaft && <ShaftSun cfg={shaft} meshRef={sunRef} amountRef={raysAmt} />}
      <EffectComposer key={`fx-${quality}`} multisampling={tier.msaa}>
        {rays ? raysFx : <></>}
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        {lut}
        {tier.msaa === 0 ? <SMAA /> : <></>}
        <Bloom intensity={0.35} luminanceThreshold={0.9} luminanceSmoothing={0.25} mipmapBlur />
        <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.045} />
        <Vignette eskil={false} offset={0.3} darkness={0.25} />
      </EffectComposer>
      </>
    )
  }

  return (
    // `key`: the composer allocates its render targets (and the MSAA sample count) once, so a tier change
    // must build a new one.
    <>
    {rays && shaft && <ShaftSun cfg={shaft} meshRef={sunRef} amountRef={raysAmt} />}
    <EffectComposer key={`fx-${quality}`} multisampling={tier.msaa}>
      {/* god rays add light in HDR before the tone map; the effect sorts ahead of ToneMapping in its pass */}
      {rays ? raysFx : <></>}
      {/* Ambient occlusion, first in the chain so it reads the untouched depth buffer and writes linear HDR.
          aoRadius is in WORLD units and the island is only 3.6 across: the wrapper's default of 5 would
          occlude nothing and everything at once. `quality` recompiles the shader, so it is fixed per mount
          (that is also why the composer is keyed on the tier). Half resolution on 'high', full on 'ultra'.
          The water is transparent but writes depth, so watch it for AO banding when this is retuned. */}
      {tier.ao === 'off' ? <></> : (
        <N8AO
          aoRadius={0.4}
          distanceFalloff={1.2}
          // 2.2 (the diagnosis's first guess) darkened the whole frame and speckled the grass:
          // this only deepens contact, it does not shade broad surfaces.
          intensity={0.85}
          quality="medium"
          denoiseSamples={8}
          denoiseRadius={6}
          halfRes={tier.ao === 'half'}
          color="#101828"
        />
      )}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        {lut}
      {/* With hardware MSAA the edges are already resolved; SMAA on top only softens textures. */}
      {tier.msaa === 0 ? <SMAA /> : <></>}
      <Bloom intensity={0.35} luminanceThreshold={0.9} luminanceSmoothing={0.25} mipmapBlur />
      {dofMounted ? <DepthOfField ref={dofRef} focusDistance={focusDistance} focalLength={0.02} bokehScale={0.001} /> : <></>}
      <ChromaticAberration
        offset={caOffset}
        radialModulation={false}
        modulationOffset={0}
        blendFunction={BlendFunction.NORMAL}
      />
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.045} />
      <Vignette eskil={false} offset={0.3} darkness={0.25} />
    </EffectComposer>
    </>
  )
}
