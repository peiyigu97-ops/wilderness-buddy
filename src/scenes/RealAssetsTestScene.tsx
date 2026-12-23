import { useEffect, useMemo, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

/**
 * Proof-of-concept: real CC0 assets (Poly Haven HDRI + photogrammetry
 * tree/rock/grass models) instead of hand-coded procedural shaders, to test
 * whether real-asset image-based lighting gets closer to the reference
 * fidelity than the shader-only approach. Not wired into the main stage flow
 * — reachable only via the dev panel for comparison screenshots.
 */
export default function RealAssetsTestScene() {
  const { gl, scene, camera } = useThree()
  const [tree, setTree] = useState<THREE.Group | null>(null)
  const [rock, setRock] = useState<THREE.Group | null>(null)
  const [grassTuft, setGrassTuft] = useState<THREE.Group | null>(null)

  useEffect(() => {
    camera.position.set(0, 2, 6)
    camera.lookAt(0, 0.8, 0)
  }, [camera])

  useEffect(() => {
    gl.toneMappingExposure = 1.0
    const pmrem = new THREE.PMREMGenerator(gl)
    pmrem.compileEquirectangularShader()
    new RGBELoader().load('/assets/polyhaven/hdri/belfast_sunset_puresky_2k.hdr', (hdr) => {
      const envMap = pmrem.fromEquirectangular(hdr).texture
      scene.environment = envMap
      // Deliberately NOT using the raw HDRI as scene.background: Poly Haven HDRIs
      // are physically-exposed and the sky/sun region is many times brighter than
      // LDR white, so showing it directly blows out the whole frame even through
      // ACES tonemapping. Use it only for lighting/reflections; keep a plain
      // background so the lit geometry is actually visible for this comparison.
      scene.background = new THREE.Color('#bcd4e8')
      hdr.dispose()
      pmrem.dispose()
    })

    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    loader.load('/assets/polyhaven/models/island_tree_01/island_tree_01_1k.gltf', (g) => setTree(g.scene))
    loader.load('/assets/polyhaven/models/coast_rocks_01/coast_rocks_01_1k.gltf', (g) => setRock(g.scene))
    loader.load('/assets/polyhaven/models/grass_medium_01/grass_medium_01_1k.gltf', (g) => setGrassTuft(g.scene))
  }, [gl, scene])

  const grassInstances = useMemo(() => {
    const pts: [number, number, number, number][] = []
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2
      const r = Math.random() * 3.5
      pts.push([Math.cos(a) * r, 0, Math.sin(a) * r, Math.random() * Math.PI * 2])
    }
    return pts
  }, [])

  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[6, 64]} />
        <meshStandardMaterial color="#6a8f52" roughness={0.95} />
      </mesh>

      {tree && (
        <>
          <primitive object={tree.clone()} position={[-1.2, 0, -1]} scale={1.3} />
          <primitive object={tree.clone()} position={[1.6, 0, -2]} scale={0.9} rotation={[0, 1.2, 0]} />
        </>
      )}
      {rock && (
        <>
          <primitive object={rock.clone()} position={[1.3, 0, 1.2]} scale={0.6} />
          <primitive object={rock.clone()} position={[-1.8, 0, 1.6]} scale={0.4} rotation={[0, 0.6, 0]} />
        </>
      )}
      {grassTuft &&
        grassInstances.map(([x, y, z, r], i) => (
          <primitive key={i} object={grassTuft.clone()} position={[x, y, z]} rotation={[0, r, 0]} scale={0.8 + Math.random() * 0.4} />
        ))}

      <directionalLight position={[3, 5, 2]} intensity={2.2} color="#ffd9a0" castShadow />
      <OrbitControls makeDefault enableDamping target={[0, 0.8, 0]} />
    </>
  )
}
