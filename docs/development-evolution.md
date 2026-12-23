# Development evolution · Wilderness Buddy

A retrospective reconstructed from the co-creators' October–December 2026 concept documents, hand-drawn storyboard, original browser wireframe, prototype changelog and QA reports, numbered scene captures, film handoff notes and relevant design-review conversations. The images are genuine project artifacts; this is an account of the team's decisions, not a release-note reconstruction or a claim that every historical feature is present in every build.

[Back to the project](../README.md) | [中文设计复盘](zh-design-evolution.md)

## 1. Concept convergence: from body doubling to Pip

| Date / evidence | Decision | What the concept deliberately changed |
| --- | --- | --- |
| 09 Oct, body-doubling concept v1–v5 | Human pairing → shared world → MR presence → accessible arrival | Early matching and group growth were interesting but imposed social and scheduling steps before the actual task. The fixed-time entry was rejected. |
| 10–14 Oct, three-direction concept v2–v5 | Wilderness Buddy, Borrow a Body, and Window-side concepts | Body care and task initiation were recognized as two sides of the same initiation difficulty. Borrow a Body becomes a fourth module within Wilderness Buddy. A different trauma-related Window-side concept was not implemented. |
| 15–17 Oct, storyboard & design rationale | One private virtual companion, without scores, penalties or matching | The geographic journey becomes an invitation into a session; a question about task and duration replaces finding a partner. Pip can ask for mutual care, not order the user around. |
| 21 Oct, original 28-screen wireframe | Full Space, Mixed Space and Shared Space | Turn a story into states, entry and exit conditions, attention hierarchy, and task/no-task branches. |
| 05–06 Nov, scope plan and visual keyframes | Select the implementable browser experience | Mouse interaction/preset dialogue stand in for headset input. Iteration on core interaction, character and environment, later extending to the care flow. |
| 21 Nov–05 Dec, prototype engineering | Persistent real-time 3D canvas and robust travel → task → care → return flow | Replace fragile visual shortcuts, introduce shared world data and physical-inspired shading, benchmark, then capture four bespoke environments in three light grades. |
| 06–16 Dec, film production | Continuous narrative, reusable spatial windows, one clock, shared visual language | Code-driven sequencing, spatial geometry and explicit QA across shots. The flat clock becomes a plush material object; the summary reuses the same object. |

![Original hand-drawn storyboard](../media/evolution/original-storyboard.jpg)

The initial body-doubling premise is a design direction, not a measured treatment effect. Research notes considered task initiation, time estimation, social pressure, supportive reminders, body cues and a minimal data strategy. In the final report, the proposed validation concerned time perception, the experience of starting, and interruption preference. We did not convert those proposals into claims of demonstrated efficacy.

## 2. Information architecture: one narrative, multiple states

![Information architecture](../media/evolution/information-architecture.svg)

The 28-screen wireframe is a historical interaction proposal, including a task/no-task split and spatial mode changes. [See the entire original artifact](../media/evolution/wireframe-28-screens.jpg). The reduced architecture gives each screen an information job:

| Screen | Input / decision | Persistent information | Why |
| --- | --- | --- | --- |
| Start | Enter session; random world | Destination, seed, location/context | Begin without finding a person or setting up a task list. |
| Greeting | Task / no-task intent and duration | One next action as a design objective; estimated time | Separate clarification from actual work. |
| Work | Start, continue, finish, respond to Pip | Task entry, time terrain, optional prompts | Keep the real work central. The companion is mostly quiet. |
| Reflection | Finish now or continue | Actual vs. estimate, visited destination, history | Reflection without an efficiency score or punitive streak. |

In the browser, `src/store.ts` maintains the destination and stage state. It coordinates `descent → approach → deskIntro → ask → working → estimateReached → overtime/ending`, with an optional `outing` branch. `src/lib/care.ts` implements a time-driven request scheduler as a separate process; `src/lib/safetyGate.ts` is an explicit simulated gate before movement, and `src/lib/gaze.ts` evaluates a pointer-based dwell with a wider rearm radius. The request can be accepted, deferred, ignored or refused. The design proposes real gaze/voice/space inputs; the actual prototype does not collect those sensor signals.

`SessionSummary` and the store's `wb.sessions.v2` retain up to 60 limited local records: place identity/coordinates of the *selected virtual destination*, estimate, actual session duration and timestamp; no actual GPS position, typed contents, cloud tracking or scoring. This is the browser feature, not literal persistence of the polished film summary screen.

## 3. Visual direction: from shape studies to tactile continuity

![Pip form and material exploration](../media/evolution/pip-evolution.jpg)

Early shape explorations used geometric motifs, rounded luminous bodies and reduced facial expression. The final Pip combines a pink plush body, compact proportions, facial cues and subtle idle/walking expressions. Short procedural fur is rendered as layered shells with strand/noise masking, wrap light and a Fresnel edge; the scene's grass and foliage share the organic motion and lighting vocabulary. The goal was to make the companion look like part of its environment, rather than a flat sticker on top of the interface.

### A clock that belongs to the world

![Planar-to-plush clock evidence, actual development frames and final film crops](../media/evolution/time-terrain-evolution.jpg)

- **Early 2D:** a drawn silhouette and linear fill. Later `islandOutline.ts` traces the real waterline of the selected height field instead of using a generic shape.
- **Height-driven 2D:** `islandLight.ts` samples a 160×160 raster in the outline's coordinate box. Flood fill separates outside sea from interior water. Quantiles of the sampled terrain determine the fill cut; time share and lit area are coupled, not simply a vertical mask. `TerrainOutline.tsx` paints the changing boundary and soft highlight.
- **Final film 3D:** `film/island.ts` samples a 129×129 grid from the same island height field; builds the top, side wall and a separate lake with mass and relief; uses a 46-degree presentation tilt and `ShellFur` material (short plush fibers). An illumination key combines position and some terrain height; its sorted quantile selects the proportion of lit land samples. The lake is excluded and the boundary softens around the cut. This is an area-based approximation on the uniform grid, not an exact geodesic surface-area calculation.
- **Continuity:** one session clock begins with hands returning to work; it holds during the optional care break, continues afterward and never resets at scene transitions. Working, paused and break labels are driven by the film's same time source. The final summary renders the same plush geometry and shader instead of replacing it with the older 2D icon.

The public browser uses the height-field 2D implementation. The 3D clock was part of the final source-driven film system, whose associated camera plates and renderer are not distributed here.

## 4. Rendering and performance

![Historical environment concept and implementation stages](../media/evolution/environment-stages.jpg)

![Genuine matched scene comparisons](../media/evolution/scene-evolution.jpg)

### From early scene to physical-inspired shading

The prototype's historical version labels below are from the development changelog, not Git tags. The repository holds a scoped later code snapshot.

| Historical milestone | Why the previous result fell short | Technical change |
| --- | --- | --- |
| v0.1 (first playable) | Low-poly desk, generic islands, flat procedural Earth/atmosphere; basic stage progression | Vite + React + TS + R3F; single canvas; Zustand stage model; shell-fur, procedural grass and simple postprocessing. |
| v0.3 / v0.3.5 (22–23 Nov) | Fog hid the globe; harsh atmosphere; grass did not receive shadows; foliage looked sparse; water moiré | CC0 HDRIs / glTF/PBR assets and Earth maps; Fresnel falloff instead of rigid rim; multilayer terrain splat; shadow sampling for custom grass, alpha changes, scale tuning, refined fur noise, water aliasing attenuation. |
| v0.4 / v0.5 (24–25 Nov) | Opening looked like unrelated shots; single scripted care beat | C2 camera spline and place-oriented planet; seeded scene, gradual descent, creature continuity; separate time-based care scheduler and safety-gated outing. |
| v0.6 / v0.7 (26 Nov) | UI overlap; excessive geometry and static uniform movement | Projected place label, layout anchors, permission to continue; mesh simplification, single-pass draw, shadow policy and shared irregular wind. |
| v0.8 / v0.9 (26 Nov) | Light grade did not change the scene coherently; water gradient looked painted | Coordinated palette/exposure/sky/ground/sea; relief-derived time terrain, summary, unified glass components; coastal distance field, Beer–Lambert attenuation, canopy normals and backlit translucency. |
| 27–29 Nov | Incorrect GPU selection, excessive fog altitude, mismatched sun and a hitch at 22s | Identify GPU; quality governor, altitude-adjusted fog, sun-position A/B, scene prewarming and pure-data caches. |
| 30 Nov–05 Dec | All scenes shared too much of the same look | Place-specific terrain, vegetation, climate, horizon, light grade and water differences. Iterated Kyoto, Ubud, Serengeti and Dolomites across viewpoints and day/sunset/night. |

### How actual physical ideas translate into real-time code

**Environment and lighting.** `src/lib/destination.ts` approximates solar elevation and azimuth from latitude, longitude, UTC time, declination and equation of time. A single destination record provides the place and grade; `siteQuat.ts` defines the landing frame. `spaceGrade.ts`, `paletteTypes.ts` and `world/islandProfile.ts` coordinate the scene instead of applying unrelated color filters. Altitude-dependent fog was introduced because distant atmospheric haze otherwise erased the island from above. The alpine profile preserves a cool snow albedo so sunlight, not a permanent yellow texture, produces warm highlights.

**Water.** `lib/coastline.ts` bakes a coastline/shore-field texture. The water shader uses a depth proxy (not measured real bathymetry), with exponential per-channel attenuation inspired by Beer–Lambert transmission, a Fresnel reflection term and surface cues (foam, caustics and wave roughness). The custom shader would not automatically receive three.js shadows; `Water.tsx` passes the directional-light shadow map/matrix to the material each frame. Underwater color attenuation and sky reflection are handled separately so an island shadow does not erroneously remove reflected sky. A debug shadow mask was more reliable than subtracting two moving water images, whose foam was changing.

**Ground, leaves and grass.** `TerrainSplatMaterial` mixes real texture zones by elevation and spatial noise. `GrassMaterial` is a custom shader: grass receives scene shadows, rather than floating in a uniform unlit color. `foliageWind.ts` shapes canopy normals toward the crown, adds a backlit-translucency term and instance-level hue variation. These approximations improve lit-versus-shadowed leaf volumes without a full light-transport simulation.

**Weather and motion.** `wind.ts` defines one changing gust/front field shared by foliage, grass and water, with material-specific response. Wind is not a fixed-speed sine for all objects. Distinct biome profiles select scatter, grass species/scale, soil/snow/shore palettes, surrounding terrain and local look. Kyoto uses a default temperate profile; Ubud, Serengeti and Dolomites have specific profiles (the code also contains Santorini). The 53-place selector does not imply 53 custom-built biomes or a real weather feed.

**Camera & scene continuity.** A common `cameraPath.ts` and shared state coordinate Earth, clouds, island arrival and companion handover. Prewarming geometry/uploads and carrying the same seeded data across stages reduce visible jumps. The design objective was one continuous camera gesture, not teleporting between unrelated screenshots.

### Measurements and decisions

| Archived test environment / method | Baseline | Result after the recorded intervention |
| --- | ---: | ---: |
| Intel UHD, 1280×720, v0.6 → v0.7 island | ~5 fps | ~16–18 High, ~26 Low fps |
| Geometry complexity in the same v0.7 round | ~116M triangles/frame | ~11.7M triangles/frame |
| 22-second descent handoff, separate archived discrete-GPU CPU profile; cache disabled vs enabled | 686, 682, 703 ms | No long task >100 ms in five runs; remaining 60–76 ms fragments |

The logged v0.7 interventions included retaining fewer/enlarged leaf cards, simplifying rock/tree meshes, Meshopt, a single-pass option for double-sided transparent foliage, and fewer shadow casters. Measurements are historical records with hardware/settings stated; the repository is not a universal 60-fps claim. The later audit found that default browser GPU selection could be the integrated adapter even when requesting high performance. `QualityGovernor.tsx` + `quality.ts` use renderer classification, quality ceilings, rolling frame times, resolution scaling and tier hysteresis. A first-use compilation/upload pause was not solved by calling `renderer.compile` alone; prewarming moved actual uploads behind a loading screen, trading extra load time for a smoother camera move.

The 22s CPU profile separated grass placement, coastline field baking, geometry creation and model placement. The same island was built twice during handover. We cached deterministic terrain grid, shore-field, scatter, grass positions and matrices (`islandCache.ts`); GPU resources remain owned/disposed by components. Reported cache-off vs cache-on measurements isolate the CPU rebuild, not all frame times.

We considered WebGPU migration, other engines and third-party rendering strategies. Rewriting GLSL, upgrading dependencies and migrating the working R3F/WebGL flow would have taken substantial time and had uncertain benefits, so the team borrowed rendering ideas, retained the working architecture and documented actual licenses instead of silently copying a third-party game.

## 5. Visual QA: not just a new render

The team made repeatable screenshots across the four selected locations, three light grades and multiple arrival/oblique/eye-level views. The archived 05 Dec capture report records **12 full-flow recordings** (four locations × three grades), with 1920×1080 at 30 fps capture and reported absence of page errors; this is an archived render-recording result, not interactive real-time 30 fps on every device. The 36 images below are independent angle/lighting stills for visual comparison.

- [12 overview renders](../media/evolution/world-atlas-1.jpg)
- [12 eye-level renders](../media/evolution/world-atlas-2.jpg)
- [12 close-up renders](../media/evolution/world-atlas-3.jpg)

Historical checks include 11 wind checks, 17 projected-location-label checks, 27 simulated-gaze logic checks, and 15 care-flow assertions recorded in the changelog/handoffs. Those development scripts were not all included in the scoped public source package. The release itself was built locally with `npm run build`; the initial browser smoke test mounted the canvas with no page error or failed asset response. This does not establish wearable, clinical or end-to-end sensor validation.

## 6. Film architecture

![Browser runtime vs separate film architecture](../media/evolution/runtime-architecture.svg)

The December presentation was developed as a **source-driven renderer**, not just an edited screen recording. It was a separate system in the course archive. This architecture is documented here for the design narrative; private camera plates, original film files and the film-production code are intentionally not included in the distributable browser prototype.

| Domain | Original source-module roles | Why it matters |
| --- | --- | --- |
| Time | `chapters.ts`: display time R vs original timeline T; mid-section t = T − PRE in `prelude.ts` | Insert explanatory chapter holds without drifting the underlying scene/character clock. Freeze original time; the chapter still has its own display time. |
| Character | `pipPath.ts`: continuous `pipFilm(T)` and split-screen twin path | Avoid abrupt character teleportation at transitions. |
| Session continuity | `timeline.ts`: task/care timing, work estimate and `clockShare`; `wild.ts`/`finish.ts`: break/return/finish | One clock pauses, resumes and reaches the summary with the same geometry. |
| Spatial window system | `rail.ts`: pose, projective quadrilateral/homography; `railSwitch.ts`: curved slots and easing; `portal.tsx`: scene transitions | Windows rotate on a real arc with consistent perspective/size, rather than arbitrary CSS translations. |
| Composition | `FilmDemo.tsx`, `finishScene.tsx`, `film.css` | Render each image as a function of time, separate presentation annotations from in-world UI, and reuse the same visual components. |

The team established fixed-time screenshots and transition junction checks, including frame difference/heatmaps and A/B tests on arc movement, fading, depth blur, window overlap, Pip jump trajectory and continuity of the time object. Examples of decisions: reject widening a panel simply to hide whitespace; replace a rigid snowfield ring by diagnosing the underlying geometry edge; test real optical refraction against CSS glass for the presentation and choose a coherent visual layer rather than reusing every prototype experiment.

![Presentation summary with the same tactile island clock](../media/evolution/session-summary-plush.jpg)

### Evidence provenance and scope

- 09–17 Oct: body-doubling concept v1–v5, multi-concept v2–v6, demand/design rationale and hand-drawn storyboard.
- 21 Oct–06 Nov: original 28-screen browser wireframe, four-week implementation plan, keyframes and Pip form explorations.
- 21 Nov–05 Dec: prototype `CHANGELOG`, `PLAN`, `QUALITY-REPORT`, `HANDOFF`; numbered scene iterations including Ubud 01/29 and Dolomites 01/30; actual rendering atlas.
- 06–16 Dec: storyboard and film architecture, process images, numbered film handoffs through 14, source-driven film implementation and final v17 frames.
- Project report: December final presentation v39, including the four-screen information architecture, role divisions and proposed validation.

Synthesis is published; raw private notes, conversation logs, participant records and non-public camera footage are not. The figures show original project artifacts, not synthetic reconstructed “before” screenshots. Code license and assets' separate rights are documented in [NOTICE](../NOTICE.md) and [ASSETS](../ASSETS.md).
