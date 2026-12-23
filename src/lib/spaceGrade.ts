/**
 * How much of the colour grade (the LUT in postprocessing/Effects.tsx) is applied, 0..1.
 *
 * The grades were fitted on the island's own frames, and their `lift` raises the blacks (the day grade adds
 * +0.15 to the red of pure black). The opening frames are space: a near-black background, and lifting that
 * turned the cosmos wine-red. So the descent owns this value: 0 while the camera is in space, easing to 1 as it
 * nears the cloud deck, and everything else (the island, the desk) runs at 1.
 */
export const gradeMix = { v: 1 }
