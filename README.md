# PARADISE LOST

An original open-world crime sandbox that runs in the browser, built with **three.js**.
Neon nights, pastel Art Deco, turquoise water, palm-lined boulevards: the fictional coastal
state of **Solara** and its capital **Port Solara**.

Almost everything you see and hear is generated in code when the game loads: the terrain,
roads, Art Deco and beach buildings, interiors behind the windows, vehicles, people, music
and sound effects. The downtown and city-core skyline uses a set of modelled buildings
(about 2.7 MB, CC-BY-4.0, see [CREDITS.md](CREDITS.md)).

## Play

- **Online:** GitHub Pages builds the game automatically (see *Deploy* below).
- **Locally:**
  ```bash
  npm install
  npm run dev        # http://localhost:5173
  npm run build      # static build in dist/
  npm test           # world-generation tests
  ```

A desktop browser with WebGL2 is required (Chrome, Edge or Firefox). A mid-range GPU
gives about 30–60 FPS. Lower the quality in **Esc → Settings** if needed.

## Controls

| On foot | |
|---|---|
| WASD | Move |
| Shift | Sprint |
| Space | Jump |
| Mouse | Look |
| F | Enter / exit vehicle (carjack included) |
| E | Interact (shops, missions, rentals, jobs, races) |
| RMB / LMB | Aim / shoot or punch |
| R | Reload |
| 1–6 / wheel | Weapons |
| G | Rob a store (while armed) |
| V | Camera mode |

| Vehicles | |
|---|---|
| W / S | Throttle / brake & reverse |
| A / D | Steer |
| Space | Handbrake |
| H | Horn / siren |
| Q / E | Radio station |
| Helicopter | W/S pitch · A/D roll · Q/E yaw · Space/Ctrl up/down |
| Plane | W/S throttle · ↑/↓ pitch · A/D roll · Q/E rudder |

| General | |
|---|---|
| M | Map (click to set a GPS waypoint) |
| T | Phone (contacts, jobs, races, camera, cheats) |
| J | Start a side job (in a taxi, cruiser, ambulance or van) · quit the current job or race |
| Esc / P | Pause menu: settings, save / load, controls |
| F1 or ` | Debug menu |
| F3 | Performance overlay |
| F9 | Free camera |

A gamepad (standard layout) is supported.

## Cheat codes

Open the phone (T) → **Cheats** and type a code (or tap a known one). There are 33 codes covering the player, weapons, wanted level, time, weather, vehicles, money and chaos. Every code starts hidden. One is revealed for every 3 seashells and every 3 graffiti tags you find, and two for each story mission you finish. Typing any correct code also adds it to the list. Toggle codes, such as god mode, turn off when entered again.

## Debug menu

Press **F1** or **`** for the developer debug menu, which lets you test any feature or situation without playing for hours. It is a searchable side panel (press **/** to search):
- **Scenarios:** 33 one-click setups, such as a night storm chase at 5 stars, the heist vault hold, the boat getaway, a stunt plane over the bay, dusk on Ocean Drive, rush hour and getting wasted or busted.
- **Gameplay:** player (god mode, noclip, health, outfits), teleport (districts, every place, bookmarks; Shift+click on the pause map), weapons, vehicles (spawn any of the 22, repair, tune, physics), wanted level and police, missions (start, pass, fail, jump to any step), jobs, races, mini-games, collectibles and properties.
- **World:** time, game speed, weather, crowds and AI.
- **Rendering and tools:** graphics (every render feature and its settings, debug views such as collision shapes, the chunk grid and the road graph), camera and HUD, audio, save export and import, cheats, performance counters and a live event and error log.

Right-click a control to add it to **Favorites**, or right-click a live value to pin it to the on-screen **watch** panel. Turn off **Pause** to tweak things while the game runs.

`node tools/debug-smoke.mjs` (with `npx vite preview --port 4173` running) loads the game headless. It runs every debug action, cheat code and scenario, plus the phone's code-entry flow, and fails on any error.

## What's in the world

- **Districts:** Downtown glass towers, Sunset Heights wave-balcony towers, Coral Beach Art Deco hotels and Ocean Drive, Calle Sol, the Design Quarter, Canal Isles mansions, Port Island and its cranes and cruise ship, the airport, the Sawgrass Speedway, Mangrove Flats swamp, and The Keys island chain.
- **Living city:** traffic with signals and junctions, pedestrians and beach crowds, AI boats, seagulls, dolphins, flamingos and gators. Day and night cycle, plus dynamic weather (rain, storms, lightning, wet roads).
- **Vehicles:** sports cars, supercars, sedans, SUVs, pickups, muscle cars, taxis, police cars, vans, ambulances, buses and golf carts. On the water: speedboats, cruisers, yachts, jet skis, kayaks, airboats, police and fishing boats. In the air: helicopters, a seaplane and a stunt plane.
- **Police:** wanted levels of 1–5 stars. Patrol cars chase you along the road network and officers chase you on foot. A helicopter with a spotlight joins in, plus police boats on the water. When they lose sight of you they search an area; leave it to escape. You can be busted, or wasted.
- **Story:** six original missions. *Welcome Back*, *Hot Wheels*, *Uncle Teo's Run*, *Bad Company*, *Yacht Rock* and *Paradise Lost*.
- **Jobs:** taxi, pizza delivery, vigilante, paramedic, lifeguard.
- **Races:** four street races, the speedway (3 laps), a boat race, a jet-ski race, and helicopter and stunt-plane ring courses.
- **Mini-games:** basketball, darts, pier fishing, and the *Neon Drift* arcade cabinet.
- **Economy:** stores (shop or rob), gun shops, clothing (8 outfits), and vehicle customs (paint, engine and grip upgrades, respray). Rentals at marinas, beaches, the heliport and the airport. Properties: safehouses for saving, and businesses that pay income.
- **Secrets:** 40 hidden seashells, 30 rival graffiti tags, stunt-jump bonuses and phone cheats.
- **Radio:** four procedurally composed stations: synthwave, latin, hip-hop and lo-fi.

## Tech

- three.js r187 (WebGL2), Vite. No server is needed; the build is static.
- Deterministic, seeded world generation (about 1.5 s) covering terrain, coastline, the road graph, lots, buildings and points of interest.
- Streaming in 400 m chunks with distance LOD. Instanced vegetation, props, vehicles and people.
- Building facades use a shader with procedural windows, *interior mapping* (fake rooms behind the glass), lit windows at night and neon trims.
- About 460 lots use modelled buildings. `tools/optimize-models.mjs` bakes, re-scales, simplifies and meshopt-compresses the sources in `Models/` into `public/models/`. At runtime all their textures share two texture arrays, so each chunk's model buildings render in one draw call, with pastel tints and lit windows at night.
- Buildings: real photo-scanned PBR materials (16 CC0 sets from Poly Haven, fetched by `tools/fetch-materials.mjs`) shade every procedural building, road and lawn. Stucco and plaster are tinted to each building's pastel and get normal maps, AO and rain streaks. Windows are parallax-recessed with frames and mullions, with fake rooms behind the glass.
- A 3D facade kit is built near the camera in time-sliced steps: sills, lintels, Art Deco eyebrows, MiMo ribbon ledges, shutters, window AC units, curtain-wall fins, balcony parapets, storefront awnings and signs, parapet coping, plinths, porches, garage doors and warehouse door frames and docks. It reads where the shader draws each window from `src/world/buildings/facadeLayout.js`, so the pieces line up exactly.
- Screen-space ambient occlusion (N8AO) on High and Ultra.
- Lighting: Khronos Neutral tone mapping, a world-space occlusion map baked from building footprints, and sun shadows that follow the camera.
- At night a pool of real point lights, from street lamps, Art Deco neon, car headlights and police light bars, follows the camera and lights every surface. The player's car has a spotlight headlight, which casts shadows on Ultra.
- Reflections: a cube-map capture around the camera, refreshed one face per frame, makes glass, car paint and wet roads reflect the city. A planar mirror makes the bay reflect the skyline, sunsets and neon.
- Atmosphere pass (uses scene depth): ground-hugging height fog, sun haze, god rays at sunrise and sunset, and a night glow over the skyline.
- Post-processing: bloom, color grading, sharpening, MSAA and SMAA or FXAA, speed blur and raindrops on the lens. Wet roads ripple in the rain, and lightning lights the scene. Contact shadows ground cars and people. Dynamic resolution keeps the frame rate up.

To re-run the model pipeline after changing `Models/` or the prototype table: `node tools/optimize-models.mjs`.
- WebAudio synthesis for engines, sirens, guns, ambience and the music.

## Deploy (GitHub Pages)

`.github/workflows/pages.yml` builds and deploys on every push. One-time setup in the
repository:

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. If deploying from a non-default branch, allow it under **Settings → Environments → github-pages → Deployment branches** (or merge to `main`).

The game is then served at `https://<owner>.github.io/<repo>/`.

## Originality

PARADISE LOST is an original game. All names, places, characters, brands and stations are
fictional and live in `src/config/names.js`.
