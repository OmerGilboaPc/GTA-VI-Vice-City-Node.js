# PARADISE LOST: working rules

An original open-world crime sandbox made with three.js and Vite, deployed to GitHub Pages.

- **Setting:** the fictional state of Solara and its city, Port Solara.
- **Original content only:** never use names, maps or brands from GTA, Vice City or Leonida.
- **Where names live:** every in-world name is in `src/config/names.js`.

## Every feature must be testable from the debug menu

The debug menu (F1 or `) exists so any situation can be tested in seconds instead of hours of play.
**When you add or change a feature, you must also:**

1. **Register debug entries for it.** Call `game.debug.section('<Section>').group('<Group>')`, then any of `.button / .toggle / .slider / .select / .text / .info / .list / .custom`.
   - Use an existing section when one fits: Player, Teleport, Weapons, Vehicles, Wanted, Missions, Activities, World, People & AI, Graphics, Camera & HUD, Audio, Save & Cheats, Performance, Log.
   - Built-in entries live in `src/debug/sections.js`. A new system may instead register its own entries from its constructor.
   - Expose its state with `.info(...)`, so it can be pinned to the watch panel.
   - Add a way to start, stop or skip it, and to jump to each of its stages (see `missions.jumpTo`).
   - Add tuning sliders for its important numbers.
   - Mark destructive actions with `{ danger: true }` so the smoke test skips them.
2. **Add a scenario** to `SCENARIOS` in `src/debug/scenarios.js` if the feature creates a new situation, such as a new mission, vehicle class, weather type or district.
3. **Add a cheat code** to `CHEAT_LIST` in `src/gameplay/Cheats.js` when a player-facing cheat fits.
   - Cheats are a game feature, entered in the phone's Cheats app. They are separate from the debug menu.
   - Add new codes to `REVEAL_ORDER` so progress reveals them.
   - Debug-only switches go in the `Cheats` flags, not in `CHEAT_LIST`.
4. **Render features:**
   - Register a toggle and the main sliders in the Graphics section.
   - Give the feature a flag in `src/config/quality.js`.

## Input and UI rules

- **Gameplay input:** read it with `input.key / hit / btn / click / wheel / pad*`. These return nothing while a UI panel is open (`input.blocked`).
- **UI hotkeys:** menu, phone and debug hotkeys use `input.ui(code)`.
- **Panels that take the mouse:**
  - Call `input.unlock()` when the panel opens.
  - When it closes, call `menus.relock()`, never `input.lock()` directly.
  - Make sure no text field keeps focus after it closes.
  - Count the panel in `Menus.panelOpen`.
- **Simulation timing:** use the scaled `dt` (`game.timeScale`). HUD and audio use real time.

## Checks before committing

- `npm test` runs the vitest unit tests.
- `npm run build`.
- With `npx vite preview --port 4173` running, `node tools/debug-smoke.mjs` runs:
  - every debug action, cheat and scenario;
  - the phone and cheat-entry flow.
  
  It must report no FAIL lines.

## Git

- Develop on the assigned `claude/*` branch.
- The site deploys when `main` is pushed.
