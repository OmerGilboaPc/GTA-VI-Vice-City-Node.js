// One-click scenarios: set up hard-to-reach situations in seconds (time, weather, place, vehicle,
// wanted level, mission stage...). Add a scenario whenever a feature creates a new situation.
import { START } from '../Game.js';
import { teleport, soft } from './sections.js';

const poi = (g, type, i = 0) => g.world.P.pois.filter((p) => p.type === type)[i];
const district = (g, key) => (g.world.labels || g.world.computeLabels()).find((d) => d.key === key);
function reset(g) {
  if (g.missions.active) { g.missions.cleanup(); g.missions.active = null; }
  if (g.jobs.active) g.jobs.end(false);
  if (g.races.active) g.races.end(null, false);
  if (g.player.dead) { const P = g.player; P.dead = false; P.health = P.maxHealth; g.gfx.grade.uniforms.uWasted.value = 0; }
  g.wanted.reset(); g.timeScale = 1; g.weather.locked = false;
  document.getElementById('ui').classList.remove('nohud');
}
function world(g, hour, weather) { g.sky.hour = hour; g.weather.set(weather, true); g.weather.locked = true; g.sky.updateEnv(true); }
function drive(g, model, opts = {}) {
  if (g.player.vehicle) g.player.exitVehicle(true);
  const v = g.cheats.spawnVehicle(model, opts);
  if (!v) throw soft('Could not place the vehicle');
  if (opts.air) { v.pos.y = opts.air; v.grounded = false; v.rotorSpeed = 1; v.engineOn = true; if (v.type === 'plane') { v.vel.set(Math.sin(v.heading) * 45, 0, Math.cos(v.heading) * 45); v.throttle = 0.8; } }
  g.player.enterVehicle(v);
  return v;
}
function stars(g, n) { g.cheats.noWanted = false; g.wanted.forceLevel(n); g.wanted.spot(g.player.pos); }
const stepOf = (g, id, pred) => { const m = g.missions.list.find((x) => x.id === id); return [m, m.steps.findIndex(pred)]; };

export const SCENARIOS = [
  ['Pursuit', 'Night storm police chase (5★)', (g) => { world(g, 23, 'storm'); teleport(g, 180, -160); drive(g, 'super', { color: 0xff3fa4 }); stars(g, 5); }],
  ['Pursuit', 'Daytime 2★ chase downtown', (g) => { world(g, 14, 'clear'); teleport(g, 180, -160); drive(g, 'muscle'); stars(g, 2); }],
  ['Pursuit', 'Boat chase with marine patrol (3★)', (g) => { world(g, 16, 'clear'); const m = poi(g, 'marina'); teleport(g, m.x, m.z); drive(g, 'speedboat'); stars(g, 3); }],
  ['Pursuit', 'Helicopter escape (4★)', (g) => { world(g, 20, 'cloudy'); teleport(g, 180, -160); drive(g, 'heli', { air: 90 }); stars(g, 4); }],
  ['Pursuit', 'On foot, cops closing in (2★)', (g) => { world(g, 12, 'clear'); teleport(g, 180, -160); stars(g, 2); g.wanted.spawnCar(); g.wanted.spawnCar(); }],
  ['Story', 'Heist: vault hold', (g) => { const [m, k] = stepOf(g, 'heist', (s) => s.t === 'hold'); g.missions.jumpTo(m, k); }],
  ['Story', 'Heist: boat getaway (4★)', (g) => { const [m, k] = stepOf(g, 'heist', (s) => s.t === 'goto' && s.veh === 'boat'); g.missions.jumpTo(m, k); }],
  ['Story', 'The Ledger: warehouse shoot-out', (g) => { const [m, k] = stepOf(g, 'ledger', (s) => s.t === 'fight'); g.missions.jumpTo(m, k); }],
  ['Story', 'Rocco: car chase', (g) => { const [m, k] = stepOf(g, 'rocco', (s) => s.t === 'chase'); g.missions.jumpTo(m, k); }],
  ['Story', 'Final mission briefing', (g) => { const m = g.missions.list[g.missions.list.length - 1]; g.missions.jumpTo(m, 0); }],
  ['Story', 'Story complete (free roam)', (g) => { g.state.data.missions.done = g.missions.list.map((m) => m.id); g.activities.refreshBlips(); }],
  ['Combat', 'Low health shoot-out', (g) => { world(g, 21, 'clear'); g.player.health = 20; g.player.armor = 0; g.combat.give('pistol', 60); g.combat.select('pistol'); const p = g.player.pos; g.missions.spawnHostiles(p.x + 16, p.z + 16, 4, false); }],
  ['Combat', 'Fully armed vs 8 guards', (g) => { for (const w of ['smg', 'shotgun', 'rifle', 'launcher']) g.combat.give(w, 300); g.combat.select('rifle'); g.player.armor = 100; const p = g.player.pos; g.missions.spawnHostiles(p.x + 20, p.z + 20, 8, true); }],
  ['Combat', 'Store robbery', (g) => { const s = poi(g, 'store'); teleport(g, s.x, s.z); g.combat.give('pistol', 60); g.combat.select('pistol'); g.activities.startRobbery(s); }],
  ['Vehicles', 'Jet ski at noon', (g) => { world(g, 12.5, 'clear'); const b = poi(g, 'beachRental'); teleport(g, b.x, b.z); drive(g, 'jetski'); }],
  ['Vehicles', 'Stunt plane over the bay', (g) => { world(g, 17.8, 'clear'); teleport(g, 1100, -800); drive(g, 'stunt', { air: 220 }); }],
  ['Vehicles', 'Airport runway takeoff', (g) => { world(g, 9, 'clear'); teleport(g, -2380, -1500); drive(g, 'stunt'); }],
  ['Vehicles', 'Rainy night drive', (g) => { world(g, 22.5, 'rain'); teleport(g, 1875, -600); drive(g, 'sports', { color: 0xff3fa4 }); }],
  ['Vehicles', 'Speedway hot lap', (g) => { const s = poi(g, 'speedway'); world(g, 15, 'clear'); if (s) teleport(g, s.x, s.z); drive(g, 'super'); }],
  ['Vehicles', 'Swamp airboat', (g) => { world(g, 8, 'cloudy'); const d = district(g, 'swamp'); teleport(g, d.x, d.z); drive(g, 'airboat'); }],
  ['Look', 'Dusk on Ocean Drive (no HUD)', (g) => { world(g, 18.5, 'clear'); const d = district(g, 'deco'); teleport(g, d.x, d.z); document.getElementById('ui').classList.add('nohud'); }],
  ['Look', 'Neon night on the beach', (g) => { world(g, 22, 'clear'); const d = district(g, 'deco'); teleport(g, d.x, d.z); }],
  ['Look', 'Downtown at noon', (g) => { world(g, 12.5, 'clear'); teleport(g, 180, -160); }],
  ['Look', 'Storm over Sunset Heights', (g) => { world(g, 16, 'storm'); const d = district(g, 'heights'); teleport(g, d.x, d.z); }],
  ['Look', 'Skyline from the bay (helicopter)', (g) => { world(g, 19, 'clear'); teleport(g, 900, -300); drive(g, 'heli', { air: 140 }); }],
  ['Architecture', 'Ocean Drive Art Deco at noon', (g) => { world(g, 12, 'clear'); teleport(g, 1989, 198); }],
  ['Architecture', 'Ocean Drive hotels at dusk', (g) => { world(g, 18.6, 'clear'); teleport(g, 1975, 60); }],
  ['Architecture', 'Ocean Drive neon at night', (g) => { world(g, 22, 'clear'); teleport(g, 1975, 60); }],
  ['Architecture', 'Calle Sol storefronts', (g) => { world(g, 15, 'clear'); teleport(g, -701, 193); }],
  ['Architecture', 'Suburban street (ranch & MiMo houses, yards)', (g) => { world(g, 16, 'clear'); teleport(g, -1824, 1622); }],
  ['Architecture', 'Mediterranean houses (Grove)', (g) => { world(g, 10, 'clear'); teleport(g, -29, 1496); }],
  ['Architecture', 'Key West conch houses', (g) => { world(g, 17, 'clear'); teleport(g, 1794, 4112); }],
  ['Architecture', 'Calle Sol arcades at dusk (shop signs)', (g) => { world(g, 19.2, 'clear'); teleport(g, -1175, 370); }],
  ['Architecture', 'Eastside brick blocks', (g) => { world(g, 10, 'clear'); teleport(g, -797, -2456); }],
  ['Architecture', 'Sunset Heights condo balconies', (g) => { world(g, 17.5, 'clear'); teleport(g, 320, 897); }],
  ['Architecture', 'Twisting & pinwheel condos (helicopter)', (g) => { world(g, 16, 'clear'); teleport(g, 360, 980); drive(g, 'heli', { air: 120 }); }],
  ['Architecture', 'Terraced pyramid towers (helicopter)', (g) => { world(g, 11, 'clear'); teleport(g, -870, 1640); drive(g, 'heli', { air: 90 }); }],
  ['Architecture', 'Tiered & setback towers (helicopter)', (g) => { world(g, 12, 'clear'); teleport(g, 640, 270); drive(g, 'heli', { air: 110 }); }],
  ['Architecture', 'Downtown glass towers (helicopter)', (g) => { world(g, 16, 'clear'); teleport(g, 420, -420); drive(g, 'heli', { air: 150 }); }],
  ['Architecture', 'Design Quarter offices', (g) => { world(g, 14, 'clear'); teleport(g, 110, -1715); }],
  ['Look', 'Golden hour skyline (helicopter, long shadows)', (g) => { world(g, 18.3, 'clear'); teleport(g, 700, -900); drive(g, 'heli', { air: 120 }); }],
  ['Look', 'Residential street at noon (grass, poles, wires)', (g) => { world(g, 12, 'clear'); teleport(g, -1800, 1630); }],
  ['Look', 'Downtown glass at sunset', (g) => { world(g, 18.8, 'clear'); teleport(g, 230, -60); }],
  ['Architecture', 'Ironworks warehouses', (g) => { world(g, 13, 'clear'); teleport(g, -1855, -4438); }],
  ['World', 'Rush hour downtown', (g) => { world(g, 8.5, 'clear'); teleport(g, 180, -160); g.traffic.density = 2.5; g.peds.density = 2.5; }],
  ['World', 'Empty city (performance baseline)', (g) => { g.traffic.density = 0; g.peds.density = 0; for (const v of [...g.traffic.cars]) g.vehicles.remove(v); for (const p of g.peds.list) p.gone = true; }],
  ['World', 'Busy beach day', (g) => { world(g, 13, 'clear'); const d = district(g, 'midbeach'); teleport(g, d.x, d.z); g.peds.density = 2.5; }],
  ['Edge cases', 'Get WASTED', (g) => { g.player.die('debug'); }],
  ['Edge cases', 'Get BUSTED', (g) => { stars(g, 1); g.wanted.bust(); }],
  ['Edge cases', 'Swimming far from shore', (g) => { if (g.player.vehicle) g.player.exitVehicle(true); teleport(g, 1100, -1200); }],
  ['Edge cases', 'Broke with 5★', (g) => { g.state.data.money = 0; stars(g, 5); }],
  ['Edge cases', 'Fresh start', (g) => { world(g, 17.6, 'clear'); g.weather.locked = false; teleport(g, START.x, START.z); }],
];

export function registerScenarios(dbg, g) {
  const sc = dbg.section('Scenarios', { icon: '🎬', order: 0 });
  sc.group('').info('Tip', () => 'Each scenario resets missions, jobs, races and wanted level first.');
  let group = null;
  for (const [grp, label, fn] of SCENARIOS) {
    if (grp !== group) { sc.group(grp); group = grp; }
    sc.button(label, () => { reset(g); fn(g); g.debugMenu.close(); }, { danger: grp === 'Edge cases' && /WASTED|BUSTED/.test(label) });
  }
}

export function registerLog(dbg, g) {
  const lg = dbg.section('Log', { icon: '☰', order: 15 });
  lg.group('Events & errors')
    .info('Errors', () => `${g.debugLog.errorCount}`)
    .toggle('Verbose (include jumps, shots, hits)', () => g.debugLog.verbose, (v) => { g.debugLog.verbose = v; })
    .button('Clear log', () => g.debugLog.clear())
    .button('Throw a test error', () => { setTimeout(() => { throw soft('Debug test error'); }); }, { danger: true })
    .custom('Recent', (el) => { el.className = 'dbg-log'; }, {
      update: (el) => {
        const L = g.debugLog.entries, n = L.length;
        if (el._n === n && el._e === g.debugLog.errorCount) return;
        el._n = n; el._e = g.debugLog.errorCount;
        el.innerHTML = L.slice(-120).reverse().map((e) => `<div class="${e.kind}"><i>${e.t.toFixed(1)}</i><b>${e.name}</b> ${String(e.info).replace(/[<>&]/g, '')}</div>`).join('');
      },
    });
}

export function registerPhone(dbg, g) {
  const ph = dbg.section('Camera & HUD');
  ph.group('Phone').list('Open phone app', () => ['home', 'contacts', 'jobs', 'races', 'props', 'radio', 'cheats'].map((a) => ({ label: a, run: () => { g.debugMenu.close(); g.phone.open(a); } })));
}
