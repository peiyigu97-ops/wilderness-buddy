import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { fbm2D } from '../lib/noise'
import '../materials/TerrainMaterial'
import '../materials/WaterMaterial'
import GrassField from './GrassField'

const RADIUS = 3.6
const SEGMENTS = 96

function heightAt(x: number, z: number): number {
  const d = Math.hypot(x, z)
  const islandMask = THREE.MathUtils.smoothstep(RADIUS, RADIUS * 0.35, d)
  const n = fbm2D(x * 0.35 + 10, z * 0.35 + 10, 5)
  const base = (n * 0.5 + 0.5) * 0.9
  return Math.max(0, base * islandMask - d * 0.015)
}

function buildGridIsland() {
  const size = RADIUS * 2.2
  const geo = new THREE.PlaneGeometry(size, size, SEGMENTS, SEGMENTS)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const y = heightAt(x, z)
    pos.setY(i, y)
  }
  geo.computeVertexNormals()
  return geo
}

export { heightAt }

export default function Island({
  lightDir,
  lightColor,
  ambient,
  grassCount = 3500
}: {
  lightDir?: THREE.Vector3
  lightColor?: string
  ambient?: string
  grassCount?: number
}) {
  const geo = useMemo(() => buildGridIsland(), [])
  const terrainMatRef = useRef<any>(null)
  const waterMatRef = useRef<any>(null)

  useFrame((state) => {
    if (terrainMatRef.current) {
      terrainMatRef.current.uTime = state.clock.elapsedTime
      if (lightDir) terrainMatRef.current.uLightDir = lightDir
    }
    if (waterMatRef.current) {
      waterMatRef.current.uTime = state.clock.elapsedTime
    }
  })

  return (
    <group>
      <mesh geometry={geo} receiveShadow castShadow>
        {/* @ts-ignore */}
        <terrainMaterial ref={terrainMatRef} lightColor={lightColor} ambient={ambient} />
      </mesh>

      {/* water surrounding the island, UV.y encodes distance-from-shore */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <ringGeometry args={[RADIUS * 0.75, RADIUS * 3.2, 64, 24]} />
        {/* @ts-ignore */}
        <waterMaterial ref={waterMatRef} transparent />
      </mesh>

      <GrassField radius={RADIUS * 0.95} count={grassCount} heightAt={heightAt} lightDir={lightDir} lightColor={lightColor} ambient={ambient} />
    </group>
  )
}
