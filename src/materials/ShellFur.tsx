import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import './FurMaterial'

/**
 * A spot where the fur parts down to the skin: centre direction (object space) and an ellipse
 * in unit-sphere tangent units (half-width, half-height), with a feathered edge (fraction of the ellipse).
 */
export interface FurClearing {
  dir: THREE.Vector3
  halfW: number
  halfH: number
  feather: number
}

/**
 * Renders `count` shells of the given geometry with the fur shader, each shell
 * offset further along the normal. Shell count (and therefore fidelity/cost)
 * drops with camera distance — call with a lower `count` for LOD.
 */
export default function ShellFur({
  geometry,
  count = 16,
  furLength = 0.08,
  colorBase = '#d9668f',
  colorTip = '#ff9fc0',
  rim = '#ffe6d8',
  rimIntensity = 1.2,
  lightDir,
  lightColor,
  ambient,
  windStrength = 0.12,
  strandScale = 42,
  clearings
}: {
  geometry: THREE.BufferGeometry
  count?: number
  furLength?: number
  colorBase?: string
  colorTip?: string
  rim?: string
  rimIntensity?: number
  lightDir?: THREE.Vector3
  lightColor?: string
  ambient?: string
  windStrength?: number
  strandScale?: number
  /** Up to 3 spots where the fur parts down to the skin (see FurMaterial uClear*). */
  clearings?: FurClearing[]
}) {
  const refs = useRef<any[]>([])
  const shells = useMemo(() => Array.from({ length: count }, (_, i) => i / Math.max(1, count - 1)), [count])
  const clear = useMemo(() => {
    const list = (clearings ?? []).slice(0, 3)
    const dirs = [0, 1, 2].map((i) => (list[i] ? list[i].dir.clone().normalize() : new THREE.Vector3(0, 0, 1)))
    const axes = [0, 1, 2].map((i) => (list[i] ? new THREE.Vector3(list[i].halfW, list[i].halfH, list[i].feather) : new THREE.Vector3(0, 0, 0)))
    return { count: list.length, dirs, axes }
  }, [clearings])

  useFrame((state) => {
    refs.current.forEach((mat) => {
      if (!mat) return
      mat.uTime = state.clock.elapsedTime
      if (lightDir) mat.uLightDir = lightDir
    })
  })

  return (
    <>
      {shells.map((shell, i) => (
        <mesh key={i} geometry={geometry} castShadow={i === count - 1} receiveShadow>
          {/* @ts-ignore */}
          <furMaterial
            ref={(r: any) => (refs.current[i] = r)}
            uShell={shell}
            uShellCount={count}
            uFurLength={furLength}
            uColorBase={new THREE.Color(colorBase)}
            uColorTip={new THREE.Color(colorTip)}
            uRim={new THREE.Color(rim)}
            uRimIntensity={rimIntensity}
            uLightColor={new THREE.Color(lightColor ?? '#fff3d6')}
            uAmbient={new THREE.Color(ambient ?? '#5b5aa8')}
            uWindStrength={windStrength}
            uStrandScale={strandScale}
            uClearCount={clear.count}
            uClearDir={clear.dirs}
            uClearAxes={clear.axes}
          />
        </mesh>
      ))}
    </>
  )
}
