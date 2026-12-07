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
| J | Quit the current job or race |
| Esc / P | Pause menu: settings, save / load, controls |
| F3 | Performance overlay |
| F9 | Free camera |

A gamepad (standard layout) is supported.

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
- Lighting: Khronos Neutral tone mapping, a world-space occlusion map baked from building footprints, and sun shadows that follow the camera.
- Post-processing: bloom, color grading, vignette, SMAA or FXAA. Dynamic resolution keeps the frame rate up.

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
