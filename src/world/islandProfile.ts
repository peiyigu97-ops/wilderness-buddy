import type { Sector } from './panorama'

/**
 * Per-place island profile: what makes one destination's island a different place from another's.
 *
 * Until this module the island was ONE landform and ONE composition for every destination — only the
 * exact tree positions moved with the seed, so three places side by side were the same island recoloured.
 * A profile carries what makes places read as different at a glance:
 *
 *  1. shape     — the coastline (stretch / rotation / a bay bitten out of one side / the noise offset)
 *  2. sectors   — what is in each DIRECTION from the creature's spot (see panorama.ts): density of trees,
 *                 shrubs, flowers, rocks, the ground tint, the pond or lift
 *  3. scales    — how MANY of each kind there are overall. Density alone is not enough: Scatter keeps trying
 *                 until it has placed `count`, so "no trees here" would only push the same trees into
 *                 the one sector that allows them. The scale changes the count itself.
 *  4. climate   — which plants (`species`), which ground (`ground`: four textures and the three hues the
 *                 terrain shader recolours them with), what colour the grass is, and what surrounds the
 *                 island: the sea (`surround: null`) or land (`surround: { floor }`) — a plain that runs to
 *                 the horizon instead of water.
 *
 * Kyoto, and every destination without a profile, uses DEFAULT_PROFILE, which reproduces the original island
 * exactly (plain shape → the original arithmetic in heightAt; sectors null → panorama.ts's own SECTORS).
 *
 * The active profile is module state, set by store.ts the moment a destination is picked (before any scene
 * reads the island). Everything that caches island data must put `profileKey()` in its key.
 */

export interface ShapeParams {
  /** rotation of the stretch axes, radians */
  rot: number
  /** stretch along / across the rotated axes (1 = the original circle-ish island) */
  sx: number
  sz: number
  /** offset into the broad-landform noise (10 = the original island) */
  nx: number
  nz: number
  /** a bay bitten out of the island: centre, radius, depth */
  bay?: { cx: number; cz: number; r: number; depth: number }
  /** 0..1 (default 1): how much of the broad landform's relief is kept. A snowfield is drifted, not domed. */
  relief?: number
}

export interface CountScale {
  trees: number
  shrubs: number
  flowers: number
  rocks: number
}

/** The plant set the island draws. 'default' is the original temperate island. */
export type Species = 'default' | 'savanna' | 'alpine' | 'tropical'

export interface GroundLook {
  /** Poly Haven texture folder names under public/assets/polyhaven/textures: open ground, mossy hollow, rock, low ground */
  tex: { a: string; b: string; c: string; sand: string }
  /** the three hues the terrain shader recolours zones A/B/C onto (it keeps each texture's own luminance) */
  hues: { grass: string; moss: string; rock: string }
  /** gains and strengths, same meaning as TerrainSplatMaterial's defaults */
  grassGain: number
  mossGain: number
  tintK: number
  /** tint on the low-ground band (sand on an island; pale mud at a savanna waterhole) */
  sandTint?: string
  /**
   * the two heights (world y) over which the low-ground band fades into the grass. Default [0.015, 0.16] = a narrow rim; a
   * tropical beach wants a wide one rising up the shore ([0.02, 0.34]) so the grass does not end in a hard line.
   */
  sandBand?: [number, number]
  /** texture repeats across the island for the open-ground texture (default 18); lower = a larger tile, a fainter repeat */
  repeatA?: number
  /**
   * 0..1: how smooth the open ground is. Photographed snow carries every boot print and blown dimple of its source, and
   * tiled over a field they read as a grid of dots: this flattens the texture's own contrast and normal relief and breaks
   * the tile's colour blocks, so the surface is left with broad soft drifts. 0 = as photographed.
   */
  smooth?: number
  /** 0..1: how much the exposed rock zone is covered with the second texture (red earth instead of bleached stone) */
  redSoil?: number
}

export interface GrassLook {
  height: number
  width: number
  density: number
  seedHeads: number
  fadeFrom?: number
  /** fbm threshold below which grass is mostly rejected: grass grows in patches (a snowfield's tussocks); undefined = even */
  patchy?: number
  /** multiplies the grass's light and ambient colour at night: pale tips under the night exposure glow like paint otherwise */
  nightDim?: number
}

export interface IslandProfile {
  id: string
  shape: ShapeParams
  /** null = use the default composition in panorama.ts */
  sectors: Sector[] | null
  counts: CountScale
  /** multiplies how many grass sites there are (1 = as before) */
  grass: number
  /** 0..1: how much bare rock the ground shows beyond steep banks (0 = as before) */
  dry: number
  /** cap on the mossy ground zone (0.7 = as before); higher = wetter, darker ground */
  moss: number
  species: Species
  /** null = the original textures and hues */
  ground: GroundLook | null
  /** null = the original green blades. `alt` is the second tip colour the grass drifts to in broad patches. */
  grassColors: { base: string; tip: string; alt?: string } | null
  /**
   * null = the original short lawn. Otherwise the tall layer is taller / wider / denser than the lawn and a share of
   * the clumps carry a seed head (the thing that makes a savanna read as savanna).
   */
  grassLook: GrassLook | null
  /** null = the original green foliage: the colour the leaf shader pulls tree crowns toward, and the warm backlit glow */
  foliage: { green: string; backlit: string } | null
  /** a tint multiplied over ALL foliage (shrubs and trees alike): a dry place's scrub is dusty, not blue-green */
  foliageTint: string
  /** a tint multiplied over the boulders/rocks the island plants */
  rockTint: string
  /** now that the ground is red earth, the "beach" band at the waterline is a pale mud ring, not pure red */
  sandHue: string
  /** 0..1: how much the ground's red earth is laid over the rock zone (red soil instead of bleached stone) */
  redSoil: number
  /** null = the sea's own palette. Otherwise the water is this place's: a muddy savanna waterhole, a lake, … */
  waterColors: { shallow: string; mid: string; deep: string; foam: string } | null
  /**
   * null = the sea. Otherwise land runs out from the island at height `floor`, as a plain that fogs out into the horizon.
   * `color` is the far ground's tint and `tex` its texture: chosen to continue the colour of the grass and soil on the
   * island, so the near grass and the far ground read as one landscape.
   */
  surround: { floor: number; color: string; tex: string } | null
  /** grass is planted out to RADIUS * this (1 = the island only; a plain needs more so the lawn does not end in a ring) */
  grassReach: number
  /**
   * null = no mountains. Otherwise a ring of massifs rises from the surrounding land (world/Peaks.tsx): the far
   * landscape a snowfield needs to be a place rather than a flat white plane. `start` is the distance from the
   * island where the ground begins to climb; `height` the tallest summit; `snowLine` the height above which
   * the gentler faces hold snow (sheer faces stay bare rock at any height).
   */
  peaks: { start: number; height: number; seed: number; snowLine: number; rock: string; snow: string } | null
  /** 0..1: strength of the aurora in the night sky (high latitudes); 0 = none */
  aurora: number
  /**
   * How clear the night sky is: 1 = the default faint pinpricks of a humid valley; above 1 the stars get brighter, a
   * second layer of larger soft stars appears, and a faint band of the Milky Way. A dry, dark savanna with no city
   * for a hundred kilometres is one of the clearest skies on Earth, so it is the place where the stars should read.
   */
  stars: number
  /**
   * What the ground, the plain and the mountains are multiplied by in a given light grade, replacing the grade's own
   * terrainTint. Snow is white: a warm multiply on its albedo makes the SHADOWS warm too, while at a real snowfield sunset
   * only the lit snow is gold and the shaded snow is blue. A cool albedo lets the warm key light do the gold.
   */
  gradeTint: Partial<Record<string, string>>
  /**
   * Per-grade overrides of the air: fog colour and reach, and the sky's two colours. Clear cold air at high latitude
   * scatters far less than the island's default haze (tuned for a humid temperate valley): a longer reach keeps the
   * mountains' own colour, and a more saturated horizon keeps the sunset's gold.
   */
  air: Partial<Record<string, { fog?: string; fogNear?: number; fogFar?: number; sky?: [string, string] }>>
  /**
   * The light the sunlit ground throws back up onto whatever stands on it: `color` is the ground's own colour and `k` how
   * much of the sun it returns (lawn ~0.7, dry straw ~1, snow ~2: snow returns most of what lands on it, which is why a
   * shaded rock on a snowfield is luminous blue rather than black). Only the shade sides and undersides of the plants and
   * rocks take it (materials/foliageWind.ts `uBounce`); it is what gives a shadow side its colour.
   */
  bounce: { color: string; k: number }
}

const DEFAULT_SHAPE: ShapeParams = { rot: 0, sx: 1, sz: 1, nx: 10, nz: 10 }
const ONE: CountScale = { trees: 1, shrubs: 1, flowers: 1, rocks: 1 }

export const DEFAULT_PROFILE: IslandProfile = {
  id: 'default',
  shape: DEFAULT_SHAPE,
  sectors: null,
  counts: ONE,
  grass: 1,
  dry: 0,
  moss: 0.7,
  species: 'default',
  // Kyoto's ground is the original palette, but written out explicitly so the beach can have its own colour and a wider
  // band: with `ground: null` the shore kept the default [0.015, 0.16] rim and the panorama's green tint painted it
  // khaki, so the island ended in a hard muddy edge instead of a beach that hands over to the sea. Every hue, gain and
  // strength below is the shader's own default — only `sandTint` and `sandBand` are new, so the meadow is unchanged.
  ground: {
    tex: { a: 'leafy_grass', b: 'sparse_grass', c: 'aerial_grass_rock', sand: 'coast_sand_01' },
    hues: { grass: '#39ac3c', moss: '#1b6f36', rock: '#8e9490' },
    grassGain: 1.35,
    mossGain: 1.45,
    tintK: 0.82,
    // a cool pale grey-sand, deliberately greyer than the tropical places' warm white: Kyoto's shore should read as a
    // temperate beach (shell grit and river silt), not as the Ubud lagoon's coral sand
    sandTint: '#ddd9c8',
    sandBand: [0.02, 0.235]
  },
  grassColors: null,
  grassLook: null,
  foliage: null,
  foliageTint: '#ffffff',
  rockTint: '#ffffff',
  sandHue: '#ffffff',
  redSoil: 0,
  waterColors: null,
  surround: null,
  grassReach: 1,
  peaks: null,
  aurora: 0,
  stars: 1,
  gradeTint: {},
  air: {},
  bounce: { color: '#7fc45a', k: 0.7 }
}

/**
 * Santorini — a caldera. Dry, open, stony, hardly any trees; warm sandy ground. The bay is bitten out of the
 * +X side, which is exactly where the default composition keeps its pond (bearing 95), so "right = water" holds.
 * (No longer one of the film's three places; kept as a worked example of an island-in-the-sea profile.)
 */
const SANTORINI: IslandProfile = {
  ...DEFAULT_PROFILE,
  id: 'santorini',
  shape: { rot: 0, sx: 1, sz: 1, nx: 31, nz: 17, bay: { cx: 2.1, cz: 0.5, r: 2.0, depth: 1.05 } },
  sectors: [
    { id: 'meadow', bearing: 0, spread: 62, lift: 0.0, trees: 0.0, shrubs: 0.18, flowers: 0.55, rocks: 0.75, tint: [1.14, 1.02, 0.8] },
    { id: 'pond', bearing: 95, spread: 52, lift: -0.05, trees: 0.0, shrubs: 0.1, flowers: 0.1, rocks: 1.0, tint: [1.1, 1.0, 0.86] },
    { id: 'rise', bearing: 185, spread: 58, lift: 0.35, trees: 0.08, shrubs: 0.2, flowers: 0.1, rocks: 1.0, tint: [1.05, 0.96, 0.82] },
    { id: 'forest', bearing: 275, spread: 56, lift: 0.1, trees: 0.3, shrubs: 0.6, flowers: 0.3, rocks: 0.5, tint: [1.0, 0.97, 0.82] }
  ],
  counts: { trees: 0.12, shrubs: 0.45, flowers: 0.6, rocks: 1.7 },
  grass: 0.35,
  dry: 0.65
}

/**
 * Ubud — tropical. An oblong island in the sea, dense and wet: a thick canopy behind and to the left, ferns and
 * moss all round, a lagoon on the right. Deep green ground.
 */
const UBUD: IslandProfile = {
  ...DEFAULT_PROFILE,
  id: 'ubud',
  shape: { rot: 0.12, sx: 1.1, sz: 0.62, nx: 63, nz: 5 },
  sectors: [
    { id: 'meadow', bearing: 0, spread: 62, lift: 0.0, trees: 0.85, shrubs: 1.0, flowers: 0.15, rocks: 0.1, tint: [0.8, 0.98, 0.8] },
    { id: 'pond', bearing: 95, spread: 52, lift: 0.04, trees: 0.45, shrubs: 1.0, flowers: 0.25, rocks: 0.3, tint: [0.78, 1.0, 0.92] },
    { id: 'rise', bearing: 185, spread: 58, lift: 0.5, trees: 1.0, shrubs: 0.7, flowers: 0.1, rocks: 0.2, tint: [0.72, 0.93, 0.74] },
    { id: 'forest', bearing: 275, spread: 56, lift: 0.15, trees: 1.0, shrubs: 1.0, flowers: 0.1, rocks: 0.15, tint: [0.7, 0.9, 0.72] }
  ],
  counts: { trees: 1.5, shrubs: 1.6, flowers: 0.5, rocks: 0.5 },
  moss: 0.95,
  species: 'tropical',
  // wet, dark forest floor: leaf litter in the hollows, moss on the rock, deep greens
  ground: {
    tex: { a: 'leafy_grass', b: 'brown_mud_leaves_01', c: 'aerial_grass_rock', sand: 'coast_sand_01' },
    hues: { grass: '#2f9440', moss: '#1f7a3e', rock: '#6f7a68' },
    grassGain: 1.35,
    mossGain: 1.3,
    tintK: 0.88,
    sandTint: '#f8f3e4',
    sandBand: [0.02, 0.34]
  },
  // lush, tall blades: dark at the root, sunlit yellow-green at the tip (the tropical references' fronds).
  // The tip was '#9bc25e' — at blade scale, right in front of the lens, that read as neon rather than as sunlit
  // grass (the owner: "前景草偏饱和"). Pulled toward olive: same brightness, less chroma, so the meadow stays
  // warm-lit instead of glowing.
  grassColors: { base: '#1a4a22', tip: '#9dba6b', alt: '#548a52' },
  grassLook: { height: 1.1, width: 1.2, density: 1.0, seedHeads: 0 },
  // backlit lifted: with the sun now BEHIND the island (SUN_BY_GRADE), the fronds we see are the ones facing away
  // from it, and they were reading as dark cards. The translucent-leaves term scales with this colour, so this is
  // the place-local knob for "sun behind the leaf" — no change to the shared shader.
  foliage: { green: '#37953c', backlit: '#a8dd80' },
  foliageTint: '#f0ffe6',
  // a tropical lagoon, clear to the seabed: mint in the shallows, saturated cyan, deep teal-blue beyond
  waterColors: { shallow: '#79eadb', mid: '#0f9fc4', deep: '#08466e', foam: '#f4fffd' },
  // tropical light: a deep blue zenith, a pale mint horizon, and a thinner haze than the temperate places so the colours stay
  // clean (the references are high-key and saturated; the default grade's 62 m fog greys the sea out)
  air: {
    day: { sky: ['#d4f2ff', '#1f63cd'], fog: '#dcf3f7', fogNear: 18, fogFar: 115 }
  },
  bounce: { color: '#6fd060', k: 0.8 }
}

/**
 * Serengeti — African savanna. NO SEA: the island is a patch of the plain and the plain runs to the horizon.
 * Dry golden grass, red earth, a few thorny trees, a kopje (rock outcrop) behind and a waterhole to the right.
 * The shape is only the outline of "your patch" for the time terrain (lib/islandOutline.ts reads islandHeightAt).
 */
const SERENGETI: IslandProfile = {
  ...DEFAULT_PROFILE,
  id: 'serengeti',
  // dry savanna, no city light for a hundred kilometres: the clearest night sky of the four places
  stars: 3.2,
  shape: { rot: 0.3, sx: 1.12, sz: 0.92, nx: 22, nz: 44 },
  sectors: [
    { id: 'meadow', bearing: 0, spread: 62, lift: 0.0, trees: 0.1, shrubs: 0.3, flowers: 0.4, rocks: 0.15, tint: [1.08, 1.0, 0.86] },
    { id: 'pond', bearing: 95, spread: 52, lift: -0.1, trees: 0.05, shrubs: 0.35, flowers: 0.2, rocks: 0.8, tint: [1.0, 0.98, 0.92], basin: { r: 1.6, radius: 0.95, depth: 0.8 } },
    { id: 'rise', bearing: 185, spread: 58, lift: 0.55, trees: 0.15, shrubs: 0.3, flowers: 0.05, rocks: 1.0, tint: [1.0, 0.92, 0.84] },
    { id: 'forest', bearing: 275, spread: 56, lift: 0.08, trees: 0.65, shrubs: 0.7, flowers: 0.2, rocks: 0.3, tint: [1.04, 0.98, 0.86] }
  ],
  counts: { trees: 1, shrubs: 1, flowers: 0.5, rocks: 1 },
  grass: 1,
  dry: 0.2,
  moss: 0.9,
  species: 'savanna',
  ground: {
    tex: { a: 'dry_ground_01', b: 'red_dirt_mud_01', c: 'aerial_grass_rock', sand: 'red_dirt_mud_01' },
    hues: { grass: '#c9a955', moss: '#9a5a36', rock: '#a39a8c' },
    grassGain: 1.3,
    mossGain: 1.25,
    tintK: 0.7,
    sandTint: '#d8c7a2',
    redSoil: 0.75
  },
  // olive at the root, GOLD at the tip (not bleached white straw), drifting to green-gold in broad patches: the savanna
  // that reads as alive is the one where the dry season has not yet won — the previous pale straw over khaki read as a
  // dead field from the arrival camera
  grassColors: { base: '#6b7527', tip: '#efcf74', alt: '#a8b355' },
  // nightDim: pale gold tips under the night exposure read as glowing paint (same problem the dolomites tussock had);
  // 0.42 keeps the field legible as grass at night without it becoming the brightest thing in the frame
  grassLook: { height: 1.9, width: 1.1, density: 0.6, seedHeads: 0.14, fadeFrom: 4.4, nightDim: 0.42 },
  // dusty grey-green scrub, warm backlit glow; the waterline is pale mud; the ground takes its red earth over the rock zone
  foliage: { green: '#8d8f5a', backlit: '#d8c48e' },
  foliageTint: '#ecd9b6',
  rockTint: '#d9c7a8',
  sandHue: '#d8c7a2',
  redSoil: 0.75,
  waterColors: { shallow: '#9c8f63', mid: '#6d6a48', deep: '#3f4030', foam: '#cfc4a3' },
  surround: { floor: 0.22, color: '#bfae6c', tex: 'dry_ground_01' },
  grassReach: 2.6,
  bounce: { color: '#e4c17c', k: 1.2 }
}

/**
 * Dolomites — alpine. NO SEA: a snowfield in a high valley, ringed by pale limestone walls. Where Serengeti is open
 * and flat, this is enclosed: a dense fir grove on the left, a frozen lake on the right, a scree-and-boulder slope
 * behind, the front an open snowfield with a few dwarf pines. The island is stretched the other way from the
 * savanna (tall, not wide) so the three outlines differ at a glance.
 */
const DOLOMITES: IslandProfile = {
  ...DEFAULT_PROFILE,
  id: 'dolomites',
  shape: { rot: -0.5, sx: 0.85, sz: 1.2, nx: 91, nz: 37, relief: 0.3 },
  sectors: [
    { id: 'meadow', bearing: 0, spread: 62, lift: 0.0, trees: 0.12, shrubs: 0.4, flowers: 0.0, rocks: 0.3, tint: [0.98, 1.0, 1.04] },
    { id: 'pond', bearing: 95, spread: 52, lift: -0.1, trees: 0.1, shrubs: 0.2, flowers: 0.0, rocks: 0.6, tint: [0.92, 0.98, 1.08], basin: { r: 1.5, radius: 0.9, depth: 0.7 } },
    { id: 'rise', bearing: 185, spread: 58, lift: 0.28, trees: 0.25, shrubs: 0.3, flowers: 0.0, rocks: 1.0, tint: [0.94, 0.96, 1.0] },
    { id: 'forest', bearing: 275, spread: 56, lift: 0.1, trees: 1.0, shrubs: 0.9, flowers: 0.0, rocks: 0.35, tint: [0.92, 0.97, 1.02] }
  ],
  counts: { trees: 1, shrubs: 1, flowers: 0, rocks: 1.2 },
  grass: 0.2,
  dry: 0.35,
  moss: 0.9,
  species: 'alpine',
  ground: {
    // open ground = trodden snow, hollow = wind-scoured snow over scrub (patchy), rock = limestone scree
    tex: { a: 'snow_01', b: 'dry_ground_01', c: 'rock_face_03', sand: 'snow_01' },
    repeatA: 9,
    smooth: 0.85,
    hues: { grass: '#aebccd', moss: '#8a9095', rock: '#807b78' },
    grassGain: 0.85,
    mossGain: 1.1,
    tintK: 0.8,
    sandTint: '#cfdcea'
  },
  // dead alpine tussock showing through the snow: short, sparse, straw-grey
  grassColors: { base: '#6b6246', tip: '#d4c79c', alt: '#a39870' },
  grassLook: { height: 0.75, width: 1.3, density: 1.9, seedHeads: 0, fadeFrom: 2.4, patchy: 0.02, nightDim: 0.3 },
  foliage: { green: '#3f5a46', backlit: '#9fb08a' },
  foliageTint: '#d4dee6',
  rockTint: '#b4bcc8',
  sandHue: '#cfdcea',
  redSoil: 0,
  // a frozen lake: pale grey-blue (real ice would need the water surface reworked, see HANDOFF)
  waterColors: { shallow: '#a9bcc6', mid: '#6f8797', deep: '#43586a', foam: '#e8f0f5' },
  surround: { floor: 0.22, color: '#ffffff', tex: 'snow_01' },
  grassReach: 2.2,
  peaks: { start: 34, height: 40, seed: 7, snowLine: 6, rock: '#6a6258', snow: '#dde6f2' },
  aurora: 1,
  gradeTint: { day: '#d3d9e0', sunset: '#e3e9fb', night: '#8fa6cf' },
  air: {
    day: { fogNear: 16, fogFar: 100 },
    // low sun, thin dry air: a deep blue overhead running to saturated orange at the horizon, and a fog that reaches far
    // enough for the ranges to keep their own colour (the lit faces gold, the shaded faces blue)
    sunset: { fog: '#ff8a3c', fogNear: 18, fogFar: 120, sky: ['#ff8a3c', '#12286f'] },
    night: { fogNear: 14, fogFar: 90 }
  },
  bounce: { color: '#cfe0ff', k: 2.0 }
}

const PROFILES: Record<string, IslandProfile> = { santorini: SANTORINI, ubud: UBUD, serengeti: SERENGETI, dolomites: DOLOMITES }

interface ActiveShape extends ShapeParams {
  /** true when this is the original island: heightAt then uses the original arithmetic, bit for bit */
  plain: boolean
  cos: number
  sin: number
}

const activeShape = (p: ShapeParams): ActiveShape => ({
  ...p,
  plain: p === DEFAULT_SHAPE,
  cos: Math.cos(p.rot),
  sin: Math.sin(p.rot)
})

let current: IslandProfile = DEFAULT_PROFILE
let shape: ActiveShape = activeShape(DEFAULT_SHAPE)

/** Switch the active profile. Unknown ids get the default island. Call before anything reads the island. */
export function setIslandProfile(destinationId: string): void {
  current = PROFILES[destinationId] ?? DEFAULT_PROFILE
  shape = activeShape(current.shape)
}

/** Part of every cache key that holds island data. */
export const profileKey = (): string => current.id
export const getShape = (): ActiveShape => shape
export const getProfileSectors = (): Sector[] | null => current.sectors
export const getCountScale = (): CountScale => current.counts
export const getGrassScale = (): number => current.grass
export const getGroundMix = (): { dry: number; moss: number } => ({ dry: current.dry, moss: current.moss })
export const getSpecies = (): Species => current.species
export const getGroundLook = (): GroundLook | null => current.ground
export const getGrassColors = (): { base: string; tip: string; alt?: string } | null => current.grassColors
export const getGrassLook = (): GrassLook | null => current.grassLook
/** Height of the land that surrounds the island, or null when the island sits in the sea. */
export const getSurroundFloor = (): number | null => (current.surround ? current.surround.floor : null)
export const getSurroundLook = (): { floor: number; color: string; tex: string } | null => current.surround
export const getFoliageLook = (): { green: string; backlit: string } | null => current.foliage
export const getFoliageTint = (): string => current.foliageTint
export const getRockTint = (): string => current.rockTint
export const getSandHue = (): string => current.sandHue
export const getRedSoil = (): number => current.redSoil
export const getWaterColors = (): { shallow: string; mid: string; deep: string; foam: string } | null => current.waterColors
export const getGrassReach = (): number => current.grassReach
export const getAir = (grade: string): NonNullable<IslandProfile['air'][string]> => current.air[grade] ?? {}
export const getAurora = (): number => current.aurora
export const getStars = (): number => current.stars
export const getBounce = (): { color: string; k: number } => current.bounce
/** the ground's light-grade multiplier for this place: its own override if it has one, else the grade's */
export const getGradeTint = (grade: string, fallback: string): string => current.gradeTint[grade] ?? fallback
export const getPeaks = (): IslandProfile['peaks'] => current.peaks
