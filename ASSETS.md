# ASSETS.md

Every third-party asset bundled in this build, with source, license and how it is used.
Written 2026-11-22; supersedes the earlier version of this file, which claimed no
downloaded assets were in use. That claim had been false for some time.

## License summary

| Source | License | Attribution required |
|---|---|---|
| Poly Haven (textures, models, HDRIs) | CC0 | No |
| three.js example assets (Earth) | MIT | Yes, in practice (three.js copyright notice) |
| Solar System Scope (NASA-derived Earth imagery) | CC BY 4.0 | Yes |
| NASA Earth Observatory / Visible Earth (Blue Marble, Black Marble) | NASA media usage policy: generally public domain, credit requested | Credit NASA Earth Observatory |
| Kenney (audio) | CC0 | No |

CC0 assets do not legally require attribution, but the source URL is recorded here
anyway so the asset set can be reproduced.

---

## HDRIs — `public/assets/polyhaven/hdri/`

| File | Source | License | Used for |
|---|---|---|---|
| `belfast_sunset_puresky_2k.hdr` | https://polyhaven.com/a/belfast_sunset_puresky | CC0 | sunset light grade (`RealIsland` → `<Environment>`, `background` + IBL) |
| `citrus_orchard_puresky_2k.hdr` | https://polyhaven.com/a/citrus_orchard_puresky | CC0 | day light grade |
| `dikhololo_night_2k.hdr` | https://polyhaven.com/a/dikhololo_night | CC0 | night light grade |

## Ground textures — `public/assets/polyhaven/textures/`

Each set is `diffuse.jpg` + `normal.jpg` + `arm.jpg` (AO / roughness / metalness packed).

| Folder | Source | License | Used for |
|---|---|---|---|
| `leafy_grass/` | https://polyhaven.com/a/leafy_grass | CC0 | terrain zone A — open grass (recoloured to palette, see `TerrainSplatMaterial`) |
| `sparse_grass/` | https://polyhaven.com/a/sparse_grass | CC0 | terrain zone B — shaded mossy/undergrowth hollow |
| `aerial_grass_rock/` | https://polyhaven.com/a/aerial_grass_rock | CC0 | terrain zone C — exposed rock / lichen |
| `coast_sand_01/` | https://polyhaven.com/a/coast_sand_01 | CC0 | sand ring under and around the grass mound |
| `grass_ground/` | https://polyhaven.com/a/grass_ground | CC0 | **present but unused** — dry turf, superseded by `sparse_grass` for zone B |
| `wood_table_001/` | https://polyhaven.com/a/wood_table_001 | CC0 | **present but unused** — was for the desk scene, which now uses a real passthrough plate |
| `snow_01/` | https://polyhaven.com/a/snow_01 | CC0 | Dolomites terrain zone — snow ground |
| `snow_field_aerial/` | https://polyhaven.com/a/snow_field_aerial | CC0 | Dolomites outer snow plain (`Surround.tsx`); its normal map is skipped in snow mode (the 1.4 m repeat moired into stripes at distance) |
| `rock_face_03/` | https://polyhaven.com/a/rock_face_03 | CC0 | Dolomites exposed rock |
| `brown_mud_leaves_01/` | https://polyhaven.com/a/brown_mud_leaves_01 | CC0 | Ubud wet rainforest floor |
| `dry_ground_01/` | https://polyhaven.com/a/dry_ground_01 | CC0 | Serengeti terrain zone A (with `red_dirt_mud_01` as zones B/sand); also the outer plain (`Surround`) |
| `red_dirt_mud_01/` | https://polyhaven.com/a/red_dirt_mud_01 | CC0 | Serengeti ground |

## Models — `public/assets/polyhaven/models/`

All 1k glTF (`.gltf` + `.bin` + `textures/`), loaded through `GLTFLoader` and drawn with
`<Scatter>` instancing in `src/world/RealIsland.tsx`.

**Compressed 2026-11-23** with `gltf-transform optimize` (`@gltf-transform/cli`,
Meshopt geometry compression + mesh simplification + texture recompression,
`--texture-compress auto`). Directory total: **257 MB → 52 MB** (-80%). Per the
CLAUDE.md requirement ("Compress and optimize assets: glTF-Transform with Draco or
Meshopt"). Worst offender before compression was `island_tree_03` at 85 MB
(80 MB `.bin` alone); after: 16 MB. Loading compressed files requires
`GLTFLoader.setMeshoptDecoder(MeshoptDecoder)` to be called before `.load()` —
already wired in both `Scatter` (`RealIsland.tsx`) and `RealAssetsTestScene.tsx`.
Verified visually after compression via `node scripts/island-check.mjs` — trees,
grass, rocks, sand all render correctly, no regressions.

| Folder | Source | License | Used for |
|---|---|---|---|
| `island_tree_01/` | https://polyhaven.com/a/island_tree_01 | CC0 | canopy, 10 instances |
| `island_tree_02/` | https://polyhaven.com/a/island_tree_02 | CC0 | canopy, 7 instances |
| `island_tree_03/` | https://polyhaven.com/a/island_tree_03 | CC0 | smaller inner canopy, 6 instances |
| `jacaranda_tree/` | https://polyhaven.com/a/jacaranda_tree | CC0 | wide dense-crown tree, 5 instances, sized by width. Slimmed from 3.86 M to 0.26 M triangles by `scripts/slim-models.mjs` (30 % of leaves kept and enlarged 3.2x, branches and trunk simplified on position-welded vertices). Original in `assets-src/models-before-slim/`, not shipped |
| `shrub_01/` | https://polyhaven.com/a/shrub_01 | CC0 | understory, 38 instances |
| `shrub_02/` | https://polyhaven.com/a/shrub_02 | CC0 | understory, 34 instances |
| `fern_02/` | https://polyhaven.com/a/fern_02 | CC0 | understory, 70 instances (sized by width — see note below) |
| `grass_medium_01/` | https://polyhaven.com/a/grass_medium_01 | CC0 | photogrammetry grass tufts, 120 instances |
| `grass_medium_02/` | https://polyhaven.com/a/grass_medium_02 | CC0 | photogrammetry grass tufts, 100 instances |
| `flower_gazania/` | https://polyhaven.com/a/flower_gazania | CC0 | flowering ground cover, 140 instances |
| `flower_ursinia/` | https://polyhaven.com/a/flower_ursinia | CC0 | flowering ground cover, 120 instances |
| `moss_01/` | https://polyhaven.com/a/moss_01 | CC0 | moss patches, 40 instances |
| `rock_07/` | https://polyhaven.com/a/rock_07 | CC0 | rocks, 26 instances |
| `rock_09/` | https://polyhaven.com/a/rock_09 | CC0 | rock variant, 20 instances |
| `rock_moss_set_01/` | https://polyhaven.com/a/rock_moss_set_01 | CC0 | mossy rocks, 18 instances |
| `coast_rocks_01/` | https://polyhaven.com/a/coast_rocks_01 | CC0 | shoreline rocks, 11 instances |
| `sand_rocks_small_01/` | https://polyhaven.com/a/sand_rocks_small_01 | CC0 | small stones on the sand ring, 22 instances |
| `fir_tree_01/` + `_b` / `_c` | https://polyhaven.com/a/fir_tree_01 | CC0 | Dolomites conifers. The source file holds **three trees in a row**; `scripts/slim-models.mjs` splits them into three files, each moved to its own origin (see the variant note below) |
| `pine_sapling_medium/` + `_b` / `_c` | https://polyhaven.com/a/pine_sapling_medium | CC0 | Dolomites pines, same three-variant split |
| `pachira_aquatica_01/` + `_b` / `_c` / `_d` | https://polyhaven.com/a/pachira_aquatica_01 | CC0 | Ubud rainforest canopy tree — stands in for a palm, Poly Haven has none (honest gap, see the handoff doc). Four variants split |
| `calathea_orbifolia_01/` + `_b` / `_c` | https://polyhaven.com/a/calathea_orbifolia_01 | CC0 | Ubud understory leaves, three variants split |
| `anthurium_botany_01/` + `_b` / `_c` | https://polyhaven.com/a/anthurium_botany_01 | CC0 | Ubud understory, three variants split |
| `namaqualand_boulder_03/`, `namaqualand_boulder_05/` | https://polyhaven.com/a/namaqualand_boulder_03 , .../namaqualand_boulder_05 | CC0 | Serengeti boulders; recoloured grey and reused as Dolomites rocks (no dedicated snow-rock asset) |
| `searsia_burchellii/`, `searsia_lucida/` | https://polyhaven.com/a/searsia_burchellii , .../searsia_lucida | CC0 | Serengeti scrub |
| `wild_rooibos_bush/` | https://polyhaven.com/a/wild_rooibos_bush | CC0 | Serengeti scrub |
| `othonna_cerarioides/` | https://polyhaven.com/a/othonna_cerarioides | CC0 | Serengeti succulent ground cover |
| `dead_quiver_trunk/` | https://polyhaven.com/a/dead_quiver_trunk | CC0 | **present but unused** — tried as savanna deadwood |
| `island_tree_01_dense/`, `island_tree_02_dense/`, `island_tree_03_dense/`, `jacaranda_tree_dense/` | same as the non-dense entries above | CC0 | **present but unused** — uncompressed-density copies kept for the real-asset test scene |

> Variant note (a trap worth keeping): Poly Haven's sapling/tree files often pack **3–4 variants into one glTF, laid out in a row along one axis**. `<Scatter>` instantiates the whole scene as one unit, so an unsplit file plants "a whole row" at one point (in Ubud this put trees in the sea). `scripts/slim-models.mjs` now has a `VARIANTS` table that splits each one into `<name>`, `<name>_b`, `<name>_c`… with its origin re-centred, and `RealIsland.tsx` makes one `Scatter` call per variant. Check any new model's node tree before adding it.

> Sizing note: `Scatter` derives scale from the model's bounding box against a target
> world size, because these assets ship in wildly inconsistent units (`coast_rocks_01`
> is 59 units wide in its own file, `rock_07` is 0.17). `fern_02` must be sized by
> `sizeAxis="width"` — its own model is a low, wide clump (~2 wide × 0.43 tall), so
> sizing by height blows its spread up to about half the island's radius.

## NASA Earth maps (the opening descent's planet) — `public/assets/earth/`

Added 2026-11-24. Originals live in `assets-src/earth/` (not shipped); `scripts/process-earth-maps.py`
regenerates the shipped files from them. NASA's pages say the imagery is generally in the public
domain with a request for credit; **the exact usage-policy text could not be fetched when these
were chosen, so confirm it at https://visibleearth.nasa.gov/image-use-policy before any public
release.** Credit line to use: *Imagery: NASA Earth Observatory — Blue Marble (R. Stöckli, R.
Simmon), Black Marble (NASA Earth Observatory / NOAA NGDC).*

| Shipped file | Source | Used for |
|---|---|---|
| `earth_day_4096.jpg` (4096x2048) | Blue Marble Next Generation with topography and bathymetry, April 2004, 5400x2700, resampled — https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/april/world.topo.bathy.200404.3x5400x2700.jpg | planet surface colour |
| `earth_lights_bm_3600.png` (3600x1800, 1 channel) | Black Marble 2012 — https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/79000/79765/dnb_land_ocean_ice.2012.3600x1800.jpg ; lights isolated from the red channel | city lights, shown only on the night side |
| `earth_clouds_nasa_2048.jpg` (2048x1024) | Blue Marble cloud composite — https://assets.science.nasa.gov/content/dam/science/esd/eo/content-feature/bluemarble/images/cloud_combined_2048.jpg | both cloud layers and the cloud shadows on the surface |
| `earth_specular_2048.jpg` | three.js examples (MIT), unchanged | land/sea mask for the ocean glint |

The older `earth_atmos_2048.jpg`, `earth_normal_2048.jpg`, `earth_lights_2048.png`,
`earth_clouds_1024.png`, `earth_clouds_2k.jpg` and `earth_daymap_2k.jpg` are no longer referenced by
the app; they are kept only so older screenshots can be reproduced.

Honest limit: a 4096-wide day map is ~10 km per texel at the equator. The planet is therefore faded out
by camera altitude (DescentScene) before its texels become visible, and the cloud deck covers that
hand-over.

## Earth imagery

| File | Source | License | Used for |
|---|---|---|---|
| `public/assets/earth/earth_atmos_2048.jpg` | three.js examples | MIT | globe day map |
| `public/assets/earth/earth_normal_2048.jpg` | three.js examples | MIT | globe normal map |
| `public/assets/earth/earth_specular_2048.jpg` | three.js examples | MIT | globe ocean specular |
| `public/assets/earth/earth_lights_2048.png` | three.js examples | MIT | globe city lights |
| `public/assets/earth/earth_clouds_1024.png` | three.js examples | MIT | globe cloud shell |
| `public/assets/earth/earth_daymap_2k.jpg` | Solar System Scope (NASA data) | CC BY 4.0 | **present but unused** — superseded by the three.js set |
| `public/assets/earth/earth_clouds_2k.jpg` | Solar System Scope (NASA data) | CC BY 4.0 | **present but unused** |

## Audio — `public/assets/audio/`

Empty. The mute toggle exists in the UI but no sound is wired up; no CC0 pack was
successfully downloaded (Kenney direct links returned 403).

Housekeeping note (2026-12-05): the folder used to hold `_raw/rpg-audio.zip`, which was
**not a zip** — it was the 7 KB HTML of Kenney's 403 error page saved under a `.zip` name,
and because it sat inside `public/` it was being shipped in every build. It has been moved
out of the shipped tree to `assets-src/audio/_kenney-403-errorpage.zip`; delete it whenever
real audio lands. If a real pack is added later, register it here with its source and licence.

## User-supplied

| File | Note |
|---|---|
| `public/assets/desk-plate.*` | Optional real desk photograph used as the MR passthrough plate in the desk scene. If absent, a clearly marked placeholder is drawn. Recorded here as the user's own material. |

## npm package licenses (code, not content)

| Package | License | Use |
|---|---|---|
| three.js | MIT | 3D engine |
| @react-three/fiber | MIT | React renderer for three.js |
| @react-three/drei | MIT | helpers (OrbitControls, ContactShadows, shaderMaterial, Environment) |
| @react-three/postprocessing / postprocessing | MIT | Bloom/DOF/Vignette/Noise/ToneMapping effects |
| zustand | MIT | state store |
| react / react-dom | MIT | UI |
| playwright (dev) | Apache-2.0 | self-review screenshots |

## Fonts

- **Inter** (Google Fonts, OFL) — loaded via `@import` in `src/style.css` from
  `fonts.googleapis.com`. Requires network access on first load; no local copy is bundled.
