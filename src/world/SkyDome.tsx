import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import '../materials/SkyMaterial'
import { lightGradeSettings, LightGradeKey } from '../shaders/paletteTypes'
import { getAurora, getAir, getStars } from './islandProfile'

/** `?sky=old` draws the original sky (flat blue with faint blobs) for A/B comparison */
const OLD_SKY = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('sky') === 'old'

export default function SkyDome({ grade = 'sunset', sunDir, amountRef }: { grade?: LightGradeKey; sunDir: THREE.Vector3; amountRef?: { current: number } }) {
  const matRef = useRef<any>(null)
  const air = getAir(grade)
  const settings = { ...lightGradeSettings[grade], ...air }

  useFrame((state) => {
    if (matRef.current) {
      matRef.current.uTime = state.clock.elapsedTime
      matRef.current.uAmount = amountRef ? amountRef.current : 1
      matRef.current.uSunDir = sunDir
      matRef.current.uAurora = grade === 'night' ? getAurora() : 0
      matRef.current.uStarAmount = grade === 'night' ? 0.9 : grade === 'sunset' ? 0.08 : 0.0
      // how clear this place's night is (islandProfile.ts `stars`); 1 everywhere except the clear, dark places
      matRef.current.uStarClear = grade === 'night' ? getStars() : 1
    }
  })

  return (
    <mesh scale={[1, 1, 1]}>
      <sphereGeometry args={[500, 32, 32]} />
      {/* @ts-ignore */}
      <skyMaterial
        ref={matRef}
        side={THREE.BackSide}
        depthWrite={false}
        uTop={new THREE.Color(settings.sky[1])}
        uBottom={new THREE.Color(settings.sky[0])}
        uSunColor={new THREE.Color(settings.sun)}
        uCloudCoverage={OLD_SKY ? (grade === 'night' ? 0.2 : 0.28) : grade === 'night' ? 0.24 : 0.36}
        uFog={new THREE.Color(settings.fog)}
        uSkyNew={OLD_SKY ? 0 : 1}
        // start from the CURRENT brightness: the material's own default is 1, so a dome mounted while the sky is meant to
        // be nearly black (the outing begins, p ~ 1) drew one frame of full sky before useFrame lowered it
        uAmount={amountRef ? amountRef.current : 1}
      />
    </mesh>
  )
}
