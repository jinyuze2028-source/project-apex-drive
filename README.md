# Project Apex Drive

An open-source 3D racing and driving simulator built with Three.js, TypeScript and Rapier. Drive a Ferrari F40 or the fictional Nissan GT-R R35 Rally Edition on the 5.014 km Alpine Proving Ground.

**Version 0.2.0 candidate** · **[Play the live demo](https://project-apex-drive-955.netlify.app/)** · [Contribute](CONTRIBUTING.md) · [Asset credits](THIRD_PARTY_NOTICES.md)

## Screenshots

| Ferrari F40 | Nissan GT-R Rally Edition |
| --- | --- |
| ![F40 exterior](docs/screenshots/f40.jpg) | ![GT-R exterior](docs/screenshots/r35.jpg) |
| ![F40 cockpit](docs/screenshots/f40-cockpit.jpg) | ![GT-R cockpit](docs/screenshots/r35-cockpit.jpg) |
| ![Vehicle showroom](docs/screenshots/showroom.jpg) | ![Alpine mountain circuit](docs/screenshots/circuit.jpg) |
| ![Wet cockpit and wipers](docs/screenshots/rain-cockpit.jpg) | ![Photo mode](docs/screenshots/photo-mode.jpg) |

## Features

- Both cars have interactive cockpit instruments, animated controls, real-time mirrors and synthesized engine audio. Cockpit, chase, hood and orbit cameras are available.
- The F40 models rear-wheel drive and a five-speed gearbox. The GT-R models all-wheel drive and a six-speed gearbox. Both support manual and automatic operation.
- The showroom supports vehicle selection, orbit, zoom and close-up views. The track records lap times, three sectors and theoretical best time, and renders dynamic tire marks.
- Choose Clear, Overcast, Light Rain or Rain in the garage Settings. Wet asphalt affects grip and material roughness, with rain streaks, an approximate windscreen wipe overlay and tire spray.
- A bounded 10 Hz personal-best recording stores pose and wheel motion locally in IndexedDB. The ghost and live delta use the same vehicle, circuit, weather and physics revision. Complete a valid lap to unlock replay.
- Pause to enter Photo mode or replay a valid lap. Photo mode supports orbit, zoom, FOV, exposure and PNG capture. Replay offers timeline, playback speed and mounted/trackside views.
- Four graphics presets, full-screen, HUD visibility and standard-mapped gamepad driving are available. F2 displays estimated tire temperature, wear, slip and contact state.
- In-game Help and Settings explain the controls and support keyboard remapping, cockpit tutorials and independently saved driver-arm visibility.

## Getting started

Install [Node.js 26](https://nodejs.org/) and Git. The browser needs WebGL 2. The reference models and thermal values target a stable driving experience, and are approximate simulation estimates. Run these commands in a terminal.

```sh
git clone https://github.com/jinyuze2028-source/project-apex-drive.git
cd project-apex-drive
npm ci
npm run assets:fetch
npm run dev
```

Open [http://127.0.0.1:4177/](http://127.0.0.1:4177/). The asset command fetches checksum-verified vehicle GLBs. Attribution, licensing and manual setup are in [Third-party notices](THIRD_PARTY_NOTICES.md).

```sh
npm run build
npm test
npm run test:handling
node scripts/quality-physics.mjs
npm run preview -- --port 4194
```

To run a headless end-to-end check with the preview running, use `node scripts/production-smoke.mjs http://127.0.0.1:4194/ test-evidence/production r35`. Replace `r35` with `f40` for the F40. On macOS the tests detect Google Chrome. Elsewhere run `npx playwright-core install chromium`, or set `CHROME_PATH` to a local Chrome binary.

## Default controls

| Keys | Action |
| --- | --- |
| W / S, A / D, arrow keys | Throttle, brake, steer. Hold brake after stopping for automatic reverse. |
| Space, R, Esc | Handbrake, reset car, pause |
| C, O, G, V, F2 | Cycle cameras, orbit, gear-gate view, recenter, telemetry |
| T, Q, E | Switch automatic/manual while stopped, downshift, upshift |
| M, N | Traction control, ABS (GT-R) |
| L, B, I | Headlights, wiper mode, ignition |
| F, P | Driver arms, pop-up lamps or auxiliary lamps |
| Z, X, H, K | Left signal, right signal, hazards, parking brake (F40) |

Right-drag to look around the cockpit. A standard-mapped gamepad uses the left stick, RT for throttle, LT for brake and A for handbrake. Weather selection is available in garage Settings. Timing records for v0.2.0 have a separate namespace because tire behavior changed; v0.1.0 records remain in browser storage. Open **Help → Controls** to see current bindings and **Settings → Keyboard bindings** to change them.

## Stack and layout

Three.js renders through WebGL. TypeScript implements the game, Rapier 3D supplies dynamics, Vite builds the app, Web Audio synthesizes vehicle sound and Netlify serves production.

| Path | Purpose |
| --- | --- |
| `src/main.ts`, `src/style.css`, `index.html` | Game loop, UI and Settings |
| `src/vehicle.ts`, `src/vehicle-spec.ts`, `src/rally-dynamics.ts` | Vehicle physics, specifications and AWD |
| `src/car-visual.ts`, `src/rally-visual.ts`, `src/*cabin.ts` | Vehicle rendering and cockpit |
| `src/chase-camera.ts`, `src/mirrors.ts`, `src/showroom.ts` | Cameras, mirrors and showroom |
| `src/track.ts`, `src/environment.ts`, `src/lap-timing.ts` | Circuit, environment and lap timing |
| `src/tire-state.ts`, `src/weather.ts`, `src/ghost.ts` | Estimated tire state, weather and lap recording / playback |
| `src/engine-audio.ts`, `public/assets/` | Audio synthesis and game assets |
| `scripts/`, `.github/` | Asset setup, tests and collaboration checks |

## Roadmap

Proposed work includes additional vehicles and rally circuits, AI opponents, online multiplayer, gradual weather transitions and time of day, independent wheel rotational dynamics, refined terrain and buildings, calibrated tire measurements and browser performance improvements. These are planning items.

## Contributing and license

Fork the repository and target `develop` in a pull request. Maintainers review promotion to `main`. See the [contributor guide](CONTRIBUTING.md), [release and rollback guide](docs/RELEASING.md) and [changelog](CHANGELOG.md).

See [0.2.0 changes and known limitations](CHANGELOG.md).

Original source is licensed under [MIT](LICENSE). MIT allows use, modification and redistribution if the copyright and license notices are retained. It provides the software as-is. Third-party assets retain the terms listed in [Third-party notices](THIRD_PARTY_NOTICES.md). Contributors are credited in Git history.
