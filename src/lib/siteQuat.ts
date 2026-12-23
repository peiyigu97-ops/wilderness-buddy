import * as THREE from 'three'

/**
 * Orienting the Earth so any latitude/longitude faces the lens, north up.
 *
 * Verified against the real textures (descent research, §10.9): for
 * SphereGeometry the surface point at (lat, lon) is
 *     ( cos lat cos lon,  sin lat,  -cos lat sin lon )
 * i.e. longitude 0 is +X, 90 E is -Z, 180 is -X, and u = (lon + 180) / 360,
 * v = (lat + 90) / 180 — which is exactly an equirectangular map with u = 0 at
 * 180 W. Kyoto lands on Honshu, Cape Town on the tip of Africa and Greenwich on
 * the centre meridian of earth_atmos_2048.jpg.
 */
const D = Math.PI / 180

export const dirOf = (latDeg: number, lonDeg: number) =>
  new THREE.Vector3(Math.cos(latDeg * D) * Math.cos(lonDeg * D), Math.sin(latDeg * D), -Math.cos(latDeg * D) * Math.sin(lonDeg * D))

/**
 * Quaternion that rotates the planet so (lat, lon) points at `toward` and north
 * is up. The default `toward` is +Y: in the descent's landing frame the island
 * is at the origin and the planet is the sphere directly under it, so the site
 * must face straight up the world Y axis.
 */
export function siteQuat(latDeg: number, lonDeg: number, toward = new THREE.Vector3(0, 1, 0), northToward = new THREE.Vector3(0, 0, -1)): THREE.Quaternion {
  const a = latDeg * D
  const o = lonDeg * D
  const U = dirOf(latDeg, lonDeg) // up at the site, in the planet's own frame
  const E = new THREE.Vector3(-Math.sin(o), 0, -Math.cos(o)) // east
  const N = new THREE.Vector3(-Math.sin(a) * Math.cos(o), Math.cos(a), Math.sin(a) * Math.sin(o)) // north

  const Zw = toward.clone().normalize()
  const Yw = northToward.clone().sub(Zw.clone().multiplyScalar(northToward.dot(Zw))).normalize()
  const Xw = Yw.clone().cross(Zw)

  const body = new THREE.Matrix4().makeBasis(E, N, U)
  const world = new THREE.Matrix4().makeBasis(Xw, Yw, Zw)
  return new THREE.Quaternion().setFromRotationMatrix(world.multiply(body.transpose()))
}
