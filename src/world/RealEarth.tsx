import { useMemo, useRef } from 'react'
import { useFrame, useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import '../materials/AtmosphereMaterial'
import '../materials/EarthSurfaceMaterial'
import '../materials/EarthCloudMaterial'
import { siteQuat } from '../lib/siteQuat'

/**
 * The Earth: a lit surface, two layers of real cloud, and a thin atmosphere.
 *
 * Built from NASA maps (ASSETS.md): the Blue Marble Next Generation day map, the
 * Black Marble city lights and the Blue Marble cloud composite. The surface and the
 * clouds are shaded by their own materials (EarthSurfaceMaterial / EarthCloudMaterial)
 * rather than stock Phong/Standard ones — see those files for what each adds.
 *
 * IMPORTANT: every material here sets `fog={false}`. The app's global scene fog
 * (src/App.tsx) is tuned for ground-level atmospheric depth (near 4, far 26 units)
 * for the island/desk scenes. The planet is far past that falloff in the space
 * views, so with fog on the whole sphere silently renders as nearly 100% fog colour
 * instead of its own material, no matter what that material is. Fog belongs to
 * "inside the atmosphere", not "looking at a planet from space".
 *
 * Frames. The outer group is the planet's own position. Inside it:
 *   site frame   turns the planet so the destination faces +Y (lib/siteQuat.ts)
 *     spin frame the "map flip" spin about the planet's own pole
 *       surface + clouds
 * The atmosphere and the sun are outside both, so the terminator stays put while the
 * surface turns under it.
 */
export default function RealEarth({
  position = [0, 0, -30] as [number, number, number],
  radius = 5,
  sunDir,
  fadeRef,
  site,
  spinRef
}: {
  position?: [number, number, number]
  radius?: number
  /** Direction TO the sun, in WORLD space. */
  sunDir: THREE.Vector3
  /** 1 = fully shown, 0 = gone. Lets the descent dissolve the planet into the cloud deck. */
  fadeRef?: { current: number }
  /** Where on Earth the descent lands: this point is turned to face +Y, north toward -Z. */
  site?: { lat: number; lon: number }
  /** Extra spin about the planet's own pole, radians; 0 = settled on the site. Read every frame. */
  spinRef?: { current: number }
}) {
  const surfaceRef = useRef<any>(null)
  const lowRef = useRef<any>(null)
  const highRef = useRef<any>(null)
  const atmoRef = useRef<any>(null)
  const spinGroup = useRef<THREE.Group>(null)
  const lowShell = useRef<THREE.Mesh>(null)
  const highShell = useRef<THREE.Mesh>(null)

  const [dayMap, specularMap, lightsMap, cloudsMap] = useLoader(THREE.TextureLoader, [
    '/assets/earth/earth_day_4096.jpg',
    '/assets/earth/earth_specular_2048.jpg',
    '/assets/earth/earth_lights_bm_3600.png',
    '/assets/earth/earth_clouds_nasa_2048.jpg'
  ])
  useMemo(() => {
    dayMap.colorSpace = THREE.SRGBColorSpace
    // anisotropy matters near the limb, where the texture is seen very obliquely
    for (const t of [dayMap, specularMap, lightsMap, cloudsMap]) {
      t.anisotropy = 8
      t.wrapS = THREE.RepeatWrapping
      t.wrapT = THREE.ClampToEdgeWrapping
    }
  }, [dayMap, specularMap, lightsMap, cloudsMap])

  const qSite = useMemo(() => (site ? siteQuat(site.lat, site.lon) : new THREE.Quaternion()), [site?.lat, site?.lon])
  const sun = useMemo(() => sunDir.clone().normalize(), [sunDir.x, sunDir.y, sunDir.z])
  const highOffset = useMemo(() => new THREE.Vector2(0.37, 0), [])
  const atmoColor = useMemo(() => new THREE.Color('#9fd0ff'), [])

  useFrame((_, dt) => {
    const f = fadeRef ? fadeRef.current : 1
    const spin = spinRef ? spinRef.current : 0
    if (spinGroup.current) spinGroup.current.rotation.y = spin

    // Two cloud layers drift at different rates: as the camera moves the nearer layer
    // slides over the farther one, which is what reads as depth.
    if (lowShell.current) lowShell.current.rotation.y += dt * 0.0035
    if (highShell.current) highShell.current.rotation.y += dt * 0.0052

    if (surfaceRef.current) {
      surfaceRef.current.uSunDir = sun
      surfaceRef.current.uOpacity = f
      surfaceRef.current.transparent = f < 0.999
    }
    if (lowRef.current) {
      lowRef.current.uSunDir = sun
      lowRef.current.uOpacity = f
    }
    if (highRef.current) {
      highRef.current.uSunDir = sun
      highRef.current.uOpacity = f
    }
    if (atmoRef.current) atmoRef.current.uIntensity = 1.0 * f
  })

  return (
    <group position={position}>
      <group quaternion={qSite}>
        <group ref={spinGroup}>
          {/* surface */}
          <mesh>
            <sphereGeometry args={[radius, 128, 128]} />
            {/* @ts-ignore */}
            <earthSurfaceMaterial ref={surfaceRef} uDay={dayMap} uSpec={specularMap} uLights={lightsMap} uClouds={cloudsMap} uSunDir={sun} fog={false} />
          </mesh>

          {/* low cloud layer (~19 km): the main deck */}
          <mesh ref={lowShell} scale={1.003} renderOrder={2}>
            <sphereGeometry args={[radius, 96, 96]} />
            {/* @ts-ignore */}
            <earthCloudMaterial ref={lowRef} uClouds={cloudsMap} uSunDir={sun} uCoverage={1.0} uDetail={1.0} transparent depthWrite={false} fog={false} />
          </mesh>

          {/* high cloud layer (~30 km): thinner, whiter, a different drift and a
              different slice of the same map so it does not simply repeat the low one */}
          <mesh ref={highShell} scale={1.0048} renderOrder={3}>
            <sphereGeometry args={[radius, 96, 96]} />
            {/* @ts-ignore */}
            <earthCloudMaterial
              ref={highRef}
              uClouds={cloudsMap}
              uSunDir={sun}
              uCoverage={0.55}
              uUvScale={1.7}
              uUvOffset={highOffset}
              uDetail={1.0}
              transparent
              depthWrite={false}
              fog={false}
            />
          </mesh>
        </group>
      </group>

      {/* atmosphere: a thin glow at the limb. Rotation-invariant, so outside the frames. */}
      <mesh scale={1.09}>
        <sphereGeometry args={[radius, 96, 96]} />
        {/* @ts-ignore */}
        <atmosphereMaterial
          ref={atmoRef}
          uColor={atmoColor}
          uShell={1.09}
          uFalloff={2.6}
          uIntensity={1.0}
          side={THREE.BackSide}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          fog={false}
        />
      </mesh>

      <ambientLight intensity={0.05} color="#889ac2" />
    </group>
  )
}
