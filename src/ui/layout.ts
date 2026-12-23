/**
 * Where the buttons and panels that answer the creature start, measured from the left edge of the window.
 *
 * At the desk the creature sits left of centre and its size follows the window HEIGHT (the camera's
 * field of view is vertical), so its right-hand edge is about `50% - 12vh`. Controls that were centred
 * on the window, or at 66%, landed on its fur at 1280x720 ("Finished / A little more time", the care
 * answers) and touched its arm below ~800 px wide (the scan panel). Starting at `50% - 4vh` keeps a gap
 * of about 8vh at any window size, and the buttons then read as the creature holding something out to you.
 *
 * Use this for anything that appears next to the creature while the desk view is up. Things that belong
 * to the screen rather than to the creature (the region card, the mute button, the creature's own speech
 * bubble at the top) keep their own places.
 */
export const RESPONSE_LEFT = 'calc(50% - 4vh)'

/** Width available to the right of RESPONSE_LEFT, less a 24 px margin, for panels that must not run off the window. */
export const RESPONSE_MAX_WIDTH = 'calc(50vw + 4vh - 24px)'
