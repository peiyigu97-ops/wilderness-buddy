import * as THREE from 'three'

/**
 * Camera framing the island scene starts from. Shared between SessionStage (which
 * takes over the camera at the end of the descent) and cameraPath (whose last
 * keyframe must land on it exactly). Kept in its own module so neither depends on
 * the other: both import it, and a change here moves both ends of the seam
 * together instead of leaving a visible jump in what is meant to be one take.
 */
/**
 * Where the user stands on an OUTING (the wilderness coming back for stretching, walking...).
 *
 * The opening camera is outside the island, on its south edge, looking in — right for the
 * arrival, and for nothing else: turned left, right or behind, it sees only sea (measured:
 * 0% land in those directions). An outing is a panorama the user turns their head in, so the
 * camera has to be INSIDE the island. This is the spot that scored best: at least 48% land in
 * every one of eight directions. The camera sits there at eye height and is the user's head;
 * the creature stands a few steps ahead of it.
 */
export const OUTING_SPOT = {
  x: -0.2,
  z: 0.0,
  /**
   * Eye height above the ground. This island is a diorama: its trees are only 1.15-1.75 tall and the
   * creature about 0.5. A first version used a "human" 1.55, which put the camera INSIDE the
   * canopy — every direction was branches — and a full tree-height above the creature, who then
   * fell out of the bottom of the frame. At 0.7 the user stands among the trunks, a little above
   * the creature, which is the scale the rest of the world is built at.
   */
  eye: 0.7
}

export const ISLAND_CAM = {
  pos: new THREE.Vector3(0, 2.0, 4.9),
  look: new THREE.Vector3(0, 0.6, 1.7),
  fov: 42
}
