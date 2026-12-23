import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { streamFor } from '../lib/rng'
import { useStore } from '../store'

/** Soft floating dust/pollen particles for atmospheric depth. */
export default function Particles({ count = 160, radius = 4, color = '#ffe6b0', maxHeight = 2.2 }: { count?: number; radius?: number; color?: string; maxHeight?: number }) {
  const ref = useRef<THREE.Points>(null)
  const islandSeed = useStore((s) => s.islandSeed)
  const { positions, speeds } = useMemo(() => {
    const rand = streamFor(islandSeed, 'dust')
    const positions = new Float32Array(count * 3)
    const speeds = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2
      const r = rand() * radius
      positions[i * 3] = Math.cos(a) * r
      positions[i * 3 + 1] = rand() * maxHeight
      positions[i * 3 + 2] = Math.sin(a) * r
      speeds[i] = 0.05 + rand() * 0.12
    }
    return { positions, speeds }
  }, [islandSeed, count, radius, maxHeight])

  useFrame((state, dt) => {
    if (!ref.current) return
    const pos = ref.current.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < count; i++) {
      let y = pos.getY(i) + speeds[i] * dt
      if (y > maxHeight) y = 0
      pos.setY(i, y)
      const x = pos.getX(i) + Math.sin(state.clock.elapsedTime * 0.3 + i) * 0.0015
      pos.setX(i, x)
    }
    pos.needsUpdate = true
  })

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={count} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial size={0.02} color={color} transparent opacity={0.55} depthWrite={false} sizeAttenuation />
    </points>
  )
}
