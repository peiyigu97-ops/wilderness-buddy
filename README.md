# Wilderness Buddy · 旷野搭子

**A calm companion for getting started, staying present and taking care of yourself.**

![Wilderness Buddy island environment](media/hero-island.jpg)

![Interaction design](https://img.shields.io/badge/Interaction%20Design-Research%20&%20Prototype-296b67) ![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white) ![Three.js](https://img.shields.io/badge/Three.js-WebGL-1c2630?logo=three.js) ![Status](https://img.shields.io/badge/Status-Course%20Prototype-f2a5af) ![Code license](https://img.shields.io/badge/Code%20License-MIT-2ea44f)

[中文项目介绍](#中文项目介绍) · [Try the prototype](#run-locally) · [Interaction architecture](#02--interaction-architecture) · [Asset credits](ASSETS.md)

> Information Architecture Design course, Oct–Dec 2026. Portfolio case study and interactive browser prototype co-created by [Peiyi Gu](https://github.com/peiyigu97-ops) and [sakura060228](https://github.com/sakura060228), with an AI-assisted design and development workflow. Inspired by spatial computing; this is not a native visionOS application or a medical product.

## 01 / The design question

For students and young knowledge workers who struggle to begin a task, an ordinary timer can become one more demand. How might we reduce the cost of starting, make passing time tangible and offer companionship without introducing surveillance, pressure or penalties?

Wilderness Buddy introduces **Pip (小栖)**, a small virtual companion that asks what the user wants to do and how long to stay together. It stays nearby while the user works, makes time visible as a growing terrain, and occasionally asks for shared care activities instead of issuing commands.

| Friction | Design response |
| --- | --- |
| A task feels too broad to begin | A short task-and-duration dialogue, with one next action as the design intent |
| Time is difficult to estimate | A visual terrain grows as the session progresses |
| A reminder feels like pressure | Optional requests, with accept / later / ignore choices |
| Working alone feels isolating | Quiet companion presence, without scoring or streaks |

## 02 / Interaction architecture

![State and interaction flow](media/session-flow.svg)

The central flow is a session state machine. Rather than force a new workflow at each reminder, body-care requests run as an independent scheduler during working and overtime. For movement, a simulated space-check gate leads into a short landscape outing and then returns to the session.

![Companion arrives on the island](media/companion-arrival.jpg)

| Start | Care and return |
| --- | --- |
| Arrival, task and time estimate, quiet co-presence | ![Actual browser prototype care flow](media/care-flow.gif) |

The animation above is captured from the browser prototype. Voice choices, gaze dwell and room sensing use simulated inputs; the interaction logic runs locally.

## 03 / Visual system & spatial experience

The environment and character were developed together: a soft felt-like companion, natural terrain, atmospheric lighting and a restrained interface. The opening descent connects a real-world globe to a small, personal wilderness.

![Pip among the trees](media/pip-in-wilderness.jpg)

| Day | Night |
| --- | --- |
| ![Island lighting study at day](media/island-day.jpg) | ![Island lighting study at night](media/island-night.jpg) |
| **Grassland / sunset study** | **Alpine / daylight study** |
| ![Grassland](media/grassland-sunset.jpg) | ![Alpine](media/alpine-day.jpg) |

These landscape images are design and rendering studies from the course's wider presentation. The bundled real-time browser prototype is a separate, simplified implementation; not all study scenes are available in it.

## 04 / From concept to prototype

| Character material experiment | Descent and handover development |
| --- | --- |
| ![Fur material iteration](media/fur-material-study.jpg) | ![Earth-to-island development contact sheet](media/descent-sequence.jpg) |

We iterated from an information architecture and interaction storyboard to procedural materials, spatial scenes, a working state machine and reproducible screenshots. AI-assisted coding accelerated implementation, while visual checks, state transitions and explicit limitations remained part of the design review.

The course presentation also explored a passthrough-style workspace and a session memory view; the curated example below is a **presentation concept frame**, not a claim that the browser prototype has a persistent journal or actual headset passthrough.

![Session memory concept from the presentation](media/session-memory-screen.jpg)

## 05 / Implementation

| Layer | Approach |
| --- | --- |
| UI and session state | React, TypeScript, Zustand; session timer and state transitions |
| Real-time 3D | Three.js, React Three Fiber, shader materials, light grades and instanced vegetation |
| Care logic | Time-driven request scheduler; accepts, defers and ignores without penalizing the user |
| Prototype controls | Keyboard, mouse and preset dialogue; development panel for deterministic review |
| Asset pipeline | Optimized glTF, environment maps, attribution for third-party assets |

Core entry: `src/App.tsx`. Session data: `src/store.ts`. Care and space checks: `src/lib/care.ts`, `src/lib/safetyGate.ts`. Scene and visual components: `src/scenes/`, `src/world/`, `src/materials/`, `src/ui/`.

## Run locally

Prerequisites: Node.js 20+ recommended, a desktop browser with WebGL support. The repository contains the scoped interactive prototype and its runtime assets, not the full course archive or film-production project.

```bash
npm ci
npm run dev
```

Open the URL printed by Vite. The desktop prototype is designed for a 16:9 viewport. Press `D` for the demo controls and stage jumps; hold `Space` or select a preset answer to simulate voice input. Use `?dest=kyoto&hour=3` for a reproducible place/time selection. Use the low quality option if real-time rendering is slow.

```bash
npm run build
npm run preview
```

**Scope and limitations:** no real speech recognition, eye tracking, room scanning, cloud AI, headset integration, audio engine or clinical effectiveness testing. Pointer input and predefined responses stand in for sensors. The scene uses a simulated workspace rather than headset passthrough; session history is in-memory. The choice of place changes the light/name and selected environment parameters, not a verified geographic recreation. The prototype can be computationally demanding.

## 中文项目介绍

旷野搭子由 [古珮依](https://github.com/peiyigu97-ops) 与 [sakura060228](https://github.com/sakura060228) 共同创作，是面向任务启动困难、时间感知困难和低压力陪伴需求的信息架构设计课程作品。核心是数字生命体「小栖」：以简短问答帮助开启任务，用时间地形显示时间流逝，并通过可拒绝的请求式互动邀请休息和身体照护。用户不会因为推迟、忽略或离开而被打分或惩罚。

项目从场景及交互研究、架构梳理、角色与空间视觉迭代，推进到 React / TypeScript / Three.js 可交互网页原型。仓库保留经过整理的设计案例、运行原型及其必要资源。语音、眼动和空间扫描均为模拟输入；不代表实际的 visionOS 应用或医疗干预产品。演示片中的场景展示与实时原型区分标注。

## Credits & rights

Course project co-creators: [Peiyi Gu](https://github.com/peiyigu97-ops) and [sakura060228](https://github.com/sakura060228). AI-assisted prototyping; third-party assets remain under their respective terms. Environment assets: [Poly Haven](https://polyhaven.com/license), CC0. Earth imagery: NASA Earth Observatory, Blue Marble (R. Stöckli, R. Simmon), Black Marble (NASA Earth Observatory / NOAA NGDC), and three.js example maps. See [ASSETS.md](ASSETS.md) and [NASA media use guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/). No affiliation or endorsement is implied. External materials, personal desk recordings, raw research and unrelated course files are not included. **Original prototype code is released under the [MIT License](LICENSE).** This software license does not extend to the original design artwork, presentation images, screenshots, video/animation or other media in `media/`, which retain their respective rights. Third-party runtime assets remain subject to their own licenses and credits in [ASSETS.md](ASSETS.md); the [three.js MIT notice](licenses/third-party/three-js-MIT.txt) is reproduced separately.
