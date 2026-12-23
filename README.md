# Wilderness Buddy · 旷野搭子

**A low-pressure spatial companion for the difficult moment before starting a task.**

![Three worlds, one companion — actual presentation frame](media/evolution/three-worlds-hero.jpg)

![Interaction design](https://img.shields.io/badge/Interaction%20Design-Research%20%26%20Prototype-296b67) ![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white) ![Three.js](https://img.shields.io/badge/Three.js-WebGL-1c2630?logo=three.js) ![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white) ![Code license](https://img.shields.io/badge/Code%20License-MIT-2ea44f)

[中文设计复盘](docs/zh-design-evolution.md) · [Development case study](docs/development-evolution.md) · [World atlas](#04--four-places-three-times-three-views) · [Run locally](#run-locally)

**Oct–Dec 2026 | Information Architecture Design | Co-created by [Peiyi Gu](https://github.com/peiyigu97-ops) and [sakura060228](https://github.com/sakura060228).**

A spatial interaction-design concept and working WebGL prototype. The project investigates how task initiation, time awareness and self-care might be supported through companionship without turning work into another obligation. It was not built as a diagnostic tool, a native visionOS app or a clinical intervention.

## 01 / From the problem to the concept

The original idea was a **human body-doubling service**. But requiring a person to match, wait, speak or be watched created exactly the friction we were trying to remove. Five early iterations and three concept directions led to a different premise: *Pip is already there when you arrive.*

| Design decision | Why it evolved |
| --- | --- |
| Human matching → on-demand digital companion | Eliminate scheduling and social pressure at the point of initiation. |
| Multiplayer growth / rewards → no punishment | The companion supports a real-world activity; no streaks, coins or competitive score in the final concept. |
| Timer → a visible time terrain | Make estimated time and elapsed time perceptible without constantly reading digits. |
| Separate “borrow a body” concept → reciprocal companionship | Pip accompanies the user, then occasionally asks for water, a break or movement; the user can decline. |

The four mechanisms (time awareness, task clarification, quiet co-presence, body-care requests) belong to the **same experience**, not four disconnected features. Detailed concept convergence, research boundaries and the October–December timeline are in the [development case study](docs/development-evolution.md).

![Original hand-drawn storyboard: Earth, wilderness, Pip and the desktop](media/evolution/original-storyboard.jpg)

*October 15: the original hand-drawn journey already established the Earth-to-island descent, the companion's continuous presence and the transition between virtual and physical space.*

## 02 / Turning ideas into information architecture

![Four-screen information architecture and information inheritance](media/evolution/information-architecture.svg)

We translated this narrative into a **28-screen visionOS-inspired wireframe** (Full Space, Mixed Space and Shared Space), then condensed the product around four information states: Arrive → Clarify → Work → Reflect. The early wireframe retained a no-task branch; the full experience allows the user to work or simply stay with Pip.

| Original storyboard → wireframe | From wireframe to visual language |
| --- | --- |
| ![Early opening wireframe](media/evolution/wireframe-opening.jpg) | ![Spatial session state and transitions](media/session-flow.svg) |

[Inspect the full original 28-screen wireframe](media/evolution/wireframe-28-screens.jpg) · [Annotated hand-drawn storyboard](media/evolution/annotated-storyboard.jpg)

The location is one shared record; it becomes the terrain, then the place on a session map. A task estimate becomes a visible time indicator and later the planned-versus-actual comparison. Care prompts run independently of the main state machine, so they do not force the user to abandon the work state. The presentation's clock pauses for care and resumes without resetting.

## 03 / Pip and the time terrain evolve together

![Form exploration to shell-fur character](media/evolution/pip-evolution.jpg)

The character evolved from geometric silhouettes and smooth luminous spheres to a soft, tactile body using **layered shell fur**. We retained a small scale, expressive eyes and simple movement so Pip feels present without becoming another system that demands attention.

![Two-dimensional clock evolving into one tactile three-dimensional object](media/evolution/time-terrain-evolution.jpg)

The **time terrain** underwent a parallel evolution:

1. A hand-drawn planar outline with a simple fill.
2. Actual island silhouette sampled from the height field; fill level selected by a quantile of the sampled terrain, so elapsed share corresponds to the lit area rather than a straight wipe.
3. In the final film, a **129 × 129 sampled 3D mesh** with rounded shoreline, low-relief surface, side-wall thickness and distinct lake geometry. Its top uses Pip's short-fur shader; a sorted illumination key makes the area fill continuously. The lake remains separate. One clock goes from in-session to paused, resumes after a break, and reappears as the same object in the summary.

The open browser prototype includes the height-field-based 2D clock (`src/lib/islandOutline.ts`, `src/lib/islandLight.ts`, `src/ui/TerrainOutline.tsx`). The plush clock and scripted continuity are from the separate December presentation renderer, documented in [the film architecture case study](docs/development-evolution.md#6-film-architecture); the private source-plate footage is not distributed.

## 04 / Four places, three times, three views

<p align="center"><img src="media/evolution/three-worlds.gif" alt="Actual color animated scene showing three Pip companions at different locations and light conditions" width="720" /></p>

*December film excerpt: Dolomites by day, Kyoto at sunset, and Serengeti at night. The three companions move in sync. This replaces the earlier gray care-flow development GIF.*

The shipped prototype has a 53-destination pool with deterministic seeds and approximate local solar position. Four distinctive showcase environments were refined: Kyoto (temperate, default profile), Ubud (tropical), Serengeti (savanna), and the Dolomites (alpine). The following **36 actual project renders** document four places × three light grades × three camera perspectives; they are not conceptual AI image mockups. Click each atlas for the original enlarged contact sheet.

### Landscape overview · 12 renders
[![Four landscapes in day, sunset and night](media/evolution/world-atlas-1.jpg)](media/evolution/world-atlas-1.jpg)

### Eye-level experience · 12 renders
[![Eye-level Pip and terrain, 12 combinations](media/evolution/world-atlas-2.jpg)](media/evolution/world-atlas-2.jpg)

### Character & material detail · 12 renders
[![Close views showing fur, vegetation and lighting](media/evolution/world-atlas-3.jpg)](media/evolution/world-atlas-3.jpg)

These worlds are **stylized place-inspired environments**, not surveyed geographic replicas. The wider destination pool uses shared/default profiles when a bespoke environment does not exist.

## 05 / Visual fidelity is an engineering problem

![Actual environment evolution from geometric concept, asset proof of concept, lighting development and refined Ubud](media/evolution/environment-stages.jpg)

*The original 6 Nov concept environment, real-asset proof of concept, early terrain/lighting development, and a later location-specific render are different historical stages. The matched-location evidence follows below.*

![Actual matched-view before-and-after captures: Ubud and Dolomites](media/evolution/scene-evolution.jpg)

*Same location / view type, early and late development captures from the archived numbered iteration folders. Ubud iteration 01 → 29; Dolomites iteration 01 → 30. No image generation or retouching was used to manufacture the difference.*

The visual system evolved from the first procedural scene into an asset-based and physically motivated renderer. Each major visual issue became a specific technical problem, rather than another pass of color tweaking.

| Problem | Intervention | Evidence in the code |
| --- | --- | --- |
| Artificial, uniformly lit vegetation | PBR materials, blended terrain zones, canopy-normal shaping, light transmission and shadow-map sampling | [`TerrainSplatMaterial.ts`](src/materials/TerrainSplatMaterial.ts), [`foliageWind.ts`](src/materials/foliageWind.ts), [`GrassMaterial.ts`](src/materials/GrassMaterial.ts) |
| Water with abrupt color bands and implausible waves | Coastline distance field, depth-dependent Beer–Lambert absorption, Fresnel reflection, foam/caustic cues and explicit sea-shadow sampling | [`WaterMaterial.ts`](src/materials/WaterMaterial.ts), [`Water.tsx`](src/world/Water.tsx), [`coastline.ts`](src/lib/coastline.ts) |
| Flat trees, grass and sea moving independently | Shared wind field with changing gusts; per-material response for bending, canopy movement and water | [`wind.ts`](src/lib/wind.ts), [`foliageWind.ts`](src/materials/foliageWind.ts) |
| Sunset color appearing disconnected from the terrain | Approximate astronomical solar position, location-specific palettes, coordinated sky, key light, shadows, material response and exposure | [`destination.ts`](src/lib/destination.ts), [`islandProfile.ts`](src/world/islandProfile.ts), [`spaceGrade.ts`](src/lib/spaceGrade.ts) |
| One island for every destination; discontinuity during descent | Seeded location profiles; shared height field; one camera path; scene prewarming and cached CPU geometry | [`RealIsland.tsx`](src/world/RealIsland.tsx), [`cameraPath.ts`](src/lib/cameraPath.ts), [`islandCache.ts`](src/lib/islandCache.ts) |

These are **real-time visual approximations**, not full scientific simulations. We evaluated WebGPU/alternative game-engine pipelines but chose to maintain the proven React/Three.js WebGL architecture instead of rebuilding the project under a tight course schedule.

### Measured engineering iterations

| Archived measurement | Earlier | After intervention |
| --- | ---: | ---: |
| Intel UHD iGPU, 720p island frame rate | ~5 fps | ~16–18 fps (High), ~26 fps (Low) |
| Triangles per frame, same optimization round | ~116M | ~11.7M |
| CPU long task at ~22 s descent handoff, separate archived discrete-GPU test | 682–703 ms | No task >100 ms in five runs; remaining fragments 60–76 ms |

Numbers come from historical `CHANGELOG` / `HANDOFF` / QA reports, not a benchmark of the current GitHub build or a guarantee on other hardware. The team isolated GPU selection, shadow passes, draw calls, asset complexity and CPU rebuilds before choosing optimizations. See [development notes](docs/development-evolution.md#4-rendering-and-performance) for the experiments and rejected strategies.

## 06 / JavaScript architecture and deterministic interaction

![Browser runtime and source-driven film architecture](media/evolution/runtime-architecture.svg)

| Layer | Design and implementation |
| --- | --- |
| Data and state | React + TypeScript + Zustand; one destination and seed; stage state machine; reusable session record |
| Scene rendering | React Three Fiber / Three.js; persistent canvas; environment, character, UI, shading and effects separated into modules |
| Interaction logic | Pure functions for care scheduling, simulated gaze dwell, safety gate and quality decisions, independently testable |
| Real-time tuning | GPU classification/quality ceilings; adaptive resolution and tier governor; stage prewarming; pure-data caches |
| December film renderer (separate production system) | Source-driven timeline, 3 time domains, one continuous Pip path, one clock, mathematically projected rail windows, chapter overlays and reversible shot checks |

![Final presentation summary: estimated and actual time, world map and plush island clock](media/evolution/session-summary-plush.jpg)

The browser build stores a limited local history (destination, estimate, actual minutes and timestamp) in `localStorage`; no keystrokes, task-content recording, cloud AI or real-world sensor capture. Its summary is functional. The illustrated December summary is the more polished presentation variant. [Read the architecture and verification details](docs/development-evolution.md).

## Run locally

Node.js 20+ recommended, desktop browser with WebGL. This repository contains the scoped interactive prototype and the required runtime assets, not the full course archive or film-production project.

```bash
npm ci
npm run dev
```

Open Vite's local URL. Use `D` for the demo controls and stage jumps; hold `Space` or select a preset answer to simulate voice. `?dest=kyoto&hour=3` pins a place and UTC hour. Use the adaptive or low quality mode on less powerful hardware.

```bash
npm run build
npm run preview
```

Voice, gaze, room scanning and the real-world desk are simulated; no native visionOS integration, medical efficacy evidence, real safety detection or headset passthrough is claimed. The research report proposed usability testing of time comprehension, task initiation and interruption preferences; these outcomes were not clinically demonstrated.

## 中文项目介绍

旷野搭子从真人 body doubling 的匹配门槛出发，经过多人游戏化、混合现实、随机旷野开场等多轮构思，最后把「借身体」融合进 AI 数字生命体 Pip 的陪伴逻辑。我们把手绘故事板转为 28 屏线框、四屏信息架构，再通过 React / TypeScript / Three.js 做成可运行的 3D 浏览器原型，逐步完善物理启发的光、水、风、植被和毛绒材质，最后用独立的源码驱动时间轴完成演示视频。时间地形也从平面图形演化成与 Pip 同材质的立体毛绒岛屿。

[完整中文设计与技术复盘](docs/zh-design-evolution.md) · [技术源码与实现边界](docs/development-evolution.md)

## Co-creators & credits

**[Peiyi Gu](https://github.com/peiyigu97-ops) × [sakura060228](https://github.com/sakura060228).** Both contributed to research and concept iteration. Peiyi's documented responsibilities included hand-drawn storyboarding, interactive prototype implementation, visual QA and video production; the co-creator contributed to research, moodboard and competitive/needs analysis and video production. Development used CLI agents and human review; it is a designed and iteratively validated prototype, not an unaided manual implementation.

Original prototype code is released under the [MIT License](LICENSE). Design artwork, screenshots, presentation images and animation retain their respective rights; third-party assets are governed by their own terms. [Poly Haven](https://polyhaven.com/license) CC0; NASA Earth Observatory Blue Marble (R. Stöckli, R. Simmon), Black Marble (NASA Earth Observatory / NOAA NGDC), and three.js example maps. See [ASSETS.md](ASSETS.md), [NASA media use guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/), [three.js MIT notice](licenses/third-party/three-js-MIT.txt) and [NOTICE.md](NOTICE.md). No endorsement is implied. No private source footage, personal research records or raw chats are included.
