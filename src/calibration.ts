import * as THREE from 'three'

/**
 * Desk-plate calibration. Tune these by eye once a real desk photo exists at
 * public/assets/desk-plate.jpg — they control where virtual objects sit
 * relative to the photographed desk plane so scale/perspective line up with
 * the monitor and keyboard in the photo. See README "Replace assets".
 */
export const deskCalibration = {
  /** If/when a real photo plate is used, its world transform. */
  photoPlane: {
    position: new THREE.Vector3(0, 0.9, -1.4),
    rotation: new THREE.Euler(0, 0, 0),
    scale: new THREE.Vector2(3.6, 2.0)
  },
  monitorZ: -0.55,
  mugPosition: new THREE.Vector3(0.75, 0.07, 0.2),
  creaturePosition: new THREE.Vector3(-0.55, 0.03, -0.15)
}
