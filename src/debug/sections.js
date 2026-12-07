// Built-in debug sections: one place that exposes every gameplay system to the debug menu.
// New features add their own entries (here or from their own module via game.debug.section(...)).
import { WEAPONS } from '../gameplay/Combat.js';
import { OUTFITS, PAINTS } from '../gameplay/Activities.js';
import { CAR_TYPES, BOAT_TYPES, AIR_TYPES } from '../vehicles/models.js';
import { VPHYS } from '../vehicles/Vehicle.js';
import { QUALITY_PRESETS } from '../config/quality.js';
import { NAMES } from '../config/names.js';
import { START } from '../Game.js';
import { formatMoney } from '../core/math.js';
import { setWireframe, bookmarks, exportSave, importSave } from './DebugTools.js';

const SFX = ['explosion', 'punch', 'swing', 'ping', 'empty', 'reload', 'equip', 'splash', 'crash', 'horn', 'cash', 'checkpoint', 'wanted', 'busted', 'wasted', 'pass', 'fail', 'jump', 'pickup', 'door', 'bounce', 'swish', 'reel', 'hit'];
const POI_LABELS = { store: 'Stores', clothes: 'Clothing', customs: 'Customs', guns: 'Gun shops', hospital: 'Hospitals', police: 'Police', bar: 'Bars', arcade: 'Arcades', pizza: 'Pizza', taxi: 'Taxi depots', gym: 'Gyms', gas: 'Gas stations', court: 'Courts', marina: 'Marinas', seaplane: 'Seaplane', beachRental: 'Beach rentals', pier: 'Piers', heliport: 'Heliports', airport: 'Airport', speedway: 'Speedway', property: 'Properties' };
const f1 = (v) => Number(v).toFixed(1);
// a precondition message ("No mission running"): shown in the menu, not counted as a bug by the smoke test
export const soft = (msg) => Object.assign(new Error(msg), { soft: true });

// ---------- shared helpers ----------
export function teleport(g, x, z, y) {
  const P = g.player, v = P.vehicle;
  if (v) {
    const gy = v.type === 'boat' ? 0 : Math.max(0, g.world.heightAt(x, z)) + 0.8;
    v.pos.set(x, y ?? (v.type === 'heli' || v.type === 'plane' ? Math.max(gy, v.pos.y) : gy), z); v.vel.set(0, 0, 0); v.vy = 0;
  } else P.teleport(x, z, y);
  g.chunks._queue = [];
  if (g.controller === g.freeCam) g.camera.position.set(x, (y ?? Math.max(0, g.world.heightAt(x, z))) + 30, z + 30);
}
const here = (g) => (g.player.vehicle ? g.player.vehicle.pos : g.player.pos);
function enterNew(g, model, opts = {}) {
  const v = g.cheats.spawnVehicle(model, opts);
  if (!v) return;
  if (opts.air) { v.pos.y = opts.air; v.grounded = false; v.rotorSpeed = 1; v.engineOn = true; if (v.type === 'plane') { v.vel.set(Math.sin(v.heading) * 45, 0, Math.cos(v.heading) * 45); v.throttle = 0.8; } }
  g.player.enterVehicle(v);
  return v;
}
function districts(g) {
  const seen = new Map();
  for (const d of g.world.labels || g.world.computeLabels()) if (!seen.has(d.name)) seen.set(d.name, d);
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
function nearestPoi(g, type) {
  const p = here(g); let best = null, bd = Infinity;
  for (const q of g.world.P.pois) if (q.type === type) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q; } }
  return best;
}
function setHud(g, on) { document.getElementById('ui').classList.toggle('nohud', !on); }

export function registerSections(dbg, g) {
  // ================= PLAYER =================
  const pl = dbg.section('Player', { icon: '☺', order: 1 });
  pl.group('State')
    .info('Position', () => { const p = here(g); return `${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`; })
    .info('District', () => `${g.world.districtName(here(g).x, here(g).z)} (${g.world.zoneKey(here(g).x, here(g).z)})`)
    .info('Health / armor', () => `${Math.round(g.player.health)} / ${g.player.maxHealth} · armor ${Math.round(g.player.armor)}`)
    .info('Movement', () => { const P = g.player; return P.vehicle ? `in ${P.vehicle.model} · ${(P.vehicle.speed * 3.6).toFixed(0)} km/h` : `${P.anim} · ${(P.speed * 3.6).toFixed(0)} km/h · ${P.swimming ? 'swimming' : P.onGround ? 'ground' : 'air'}`; })
    .info('Money', () => formatMoney(g.state.money));
  pl.group('Cheats & abilities')
    .toggle('God mode', () => g.cheats.god, (v) => { g.cheats.god = v; })
    .toggle('Noclip / fly (Space up, Ctrl down, Shift fast)', () => g.cheats.noclip, (v) => { g.cheats.noclip = v; if (!v) g.player.settle(); })
    .toggle('Infinite stamina', () => g.cheats.infStamina, (v) => { g.cheats.infStamina = v; })
    .toggle('Super jump', () => g.cheats.superJump, (v) => { g.cheats.superJump = v; })
    .toggle('Marathon sprint', () => g.cheats.fastRun, (v) => { g.cheats.fastRun = v; })
    .toggle('Explosive punches', () => g.cheats.explosiveFists, (v) => { g.cheats.explosiveFists = v; })
    .slider('Move speed ×', () => g.cheats.speedMul || 1, (v) => { g.cheats.speedMul = v; }, { min: 0.25, max: 5, step: 0.25 });
  pl.group('Health')
    .slider('Health', () => g.player.health, (v) => { g.player.health = Math.min(v, g.player.maxHealth); }, { min: 1, max: 200, step: 1 })
    .slider('Armor', () => g.player.armor, (v) => { g.player.armor = v; }, { min: 0, max: 100, step: 1 })
    .slider('Max health', () => g.player.maxHealth, (v) => { g.player.maxHealth = v; g.state.data.maxHealth = v; }, { min: 50, max: 200, step: 10 })
    .slider('Fitness (stamina)', () => g.state.data.fitness || 1, (v) => { g.state.data.fitness = v; }, { min: 1, max: 2, step: 0.1 })
    .button('Heal fully', () => { g.player.health = g.player.maxHealth; g.player.armor = 100; })
    .button('Hurt 25', () => g.player.damage(25, 'debug'))
    .button('Kill player (test WASTED)', () => g.player.die('debug'))
    .button('Revive', () => { const P = g.player; P.dead = false; P.health = P.maxHealth; P.anim = 'idle'; g.gfx.grade.uniforms.uWasted.value = 0; })
    .button('Respawn at hospital', () => g.respawn('hospital'))
    .button('Respawn at police station', () => g.respawn('police'));
  pl.group('Outfit').list('Wear outfit', () => OUTFITS.map((o, i) => ({ label: o.name, on: g.state.data.outfit === i, run: () => { if (!g.state.data.outfits.includes(i)) g.state.data.outfits.push(i); g.activities.wear(i); } })));

  // ================= TELEPORT =================
  const tp = dbg.section('Teleport', { icon: '⇲', order: 2 });
  tp.group('Quick')
    .button('Start point', () => teleport(g, START.x, START.z))
    .button('To waypoint', () => { const w = g.hud.waypoint; if (!w) throw soft('No waypoint set (map: click)'); teleport(g, w.x, w.z); })
    .button('Next story mission', () => { const m = g.missions.next; if (!m) throw soft('Story complete'); teleport(g, m.x + 3, m.z + 3); })
    .button('Nearest uncollected shell', () => { const f = g.state.data.found.shells, p = here(g); const s = g.world.P.shells.filter((x) => !f.includes(x.id)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]; if (!s) throw soft('All found'); teleport(g, s.x + 2, s.z); })
    .button('Nearest uncollected tag', () => { const f = g.state.data.found.tags, p = here(g); const s = g.world.P.tags.filter((x) => !f.includes(x.id)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]; if (!s) throw soft('All found'); teleport(g, s.x + s.nx * 2.5, s.z + s.nz * 2.5); })
    .button('Up 50 m', () => { const p = here(g); teleport(g, p.x, p.z, p.y + 50); })
    .text('Coordinates (x z [y])', (v) => { const n = v.split(/[\s,]+/).map(Number).filter((x) => !Number.isNaN(x)); if (n.length < 2) throw soft('Type: x z'); teleport(g, n[0], n[1], n[2]); }, { placeholder: '2003 -60' });
  tp.group('Districts').list('District', () => districts(g).map((d) => ({ label: d.name, run: () => teleport(g, d.x, d.z) })));
  tp.group('Places');
  for (const [type, name] of Object.entries(POI_LABELS)) {
    tp.list(name, () => g.world.P.pois.filter((p) => p.type === type).map((p, i) => ({ label: p.name || `${type} ${i + 1}`, right: type === 'property' ? (g.state.data.properties.includes(p.id) ? 'owned' : formatMoney(p.price)) : '', run: () => teleport(g, p.x + Math.sin(p.heading || 0) * 4, p.z + Math.cos(p.heading || 0) * 4) })));
  }
  tp.group('Bookmarks')
    .text('Save current position as', (name) => { const p = here(g); bookmarks.add(name || `Spot ${bookmarks.list().length + 1}`, p.x, p.y, p.z, g.player.heading); g.debugMenu.render(); })
    .list('Saved', () => bookmarks.list().map((b) => ({ label: b.name, right: `${b.x.toFixed(0)},${b.z.toFixed(0)}`, run: () => teleport(g, b.x, b.z, b.y + 0.5) })))
    .list('Delete', () => bookmarks.list().map((b) => ({ label: '✕ ' + b.name, danger: true, run: () => bookmarks.remove(b.name) })));

  // ================= WEAPONS =================
  const wp = dbg.section('Weapons', { icon: '⌖', order: 3 });
  wp.group('Give')
    .list('Give weapon', () => Object.values(WEAPONS).filter((w) => w.id !== 'fist').map((w) => ({ label: w.name, right: g.state.data.weapons[w.id] ? `${g.state.data.weapons[w.id].ammo === Infinity ? '∞' : g.state.data.weapons[w.id].ammo}` : '', run: () => { g.combat.give(w.id, w.melee ? 0 : (w.ammoPack || 30) * 3); g.combat.select(w.id); } })))
    .button('Give all + 999 ammo', () => { for (const w of Object.values(WEAPONS)) if (w.id !== 'fist') g.combat.give(w.id, w.melee ? 0 : 999); })
    .button('Refill ammo', () => { for (const [id, d] of Object.entries(g.state.data.weapons)) if (!WEAPONS[id].melee) { d.ammo = Math.max(d.ammo, 999); g.combat.clips[id] = WEAPONS[id].clip; } })
    .button('Remove all weapons', () => { g.state.data.weapons = { fist: { ammo: Infinity } }; g.state.data.weapon = 'fist'; g.combat.clips = {}; }, { danger: true });
  wp.group('Modifiers')
    .toggle('Infinite ammo / no reload', () => g.cheats.infAmmo, (v) => { g.cheats.infAmmo = v; })
    .toggle('One-shot kills', () => g.cheats.oneShot, (v) => { g.cheats.oneShot = v; })
    .slider('Damage ×', () => g.cheats.damageMul, (v) => { g.cheats.damageMul = v; }, { min: 0.25, max: 10, step: 0.25 })
    .info('Current', () => { const w = g.combat.current; return `${w.name} · clip ${w.clip ?? '-'} · reserve ${g.state.data.weapons[w.id]?.ammo ?? 0}`; });
  wp.group('Effects')
    .button('Explosion 15 m ahead', () => { const P = g.player, p = here(g); const x = p.x + Math.sin(P.heading) * 15, z = p.z + Math.cos(P.heading) * 15; g.combat.explode(g.player.pos.clone().set(x, Math.max(0, g.world.heightAt(x, z)) + 1, z), 9, 260, 'self-safe'); });

  // ================= VEHICLES =================
  const vh = dbg.section('Vehicles', { icon: '🚗', order: 4 });
  const spawnList = (types) => () => Object.entries(types).map(([id, s]) => ({ label: s.name, right: id, run: () => { const v = g.cheats.spawnVehicle(id); if (!v) throw soft('No place to spawn'); } }));
  vh.group('Spawn (in front of you)').list('Cars', spawnList(CAR_TYPES)).list('Boats (nearest water)', spawnList(BOAT_TYPES)).list('Aircraft', spawnList(AIR_TYPES));
  vh.group('Spawn & drive')
    .button('Supercar', () => enterNew(g, 'super', { color: 0xff3fa4 }))
    .button('Police cruiser', () => enterNew(g, 'police'))
    .button('Speedboat', () => enterNew(g, 'speedboat'))
    .button('Helicopter (airborne)', () => enterNew(g, 'heli', { air: here(g).y + 60 }))
    .button('Stunt plane (airborne)', () => enterNew(g, 'stunt', { air: here(g).y + 150 }))
    .button('Floatplane', () => enterNew(g, 'seaplane'));
  const cur = () => g.player.vehicle || g.cheats.lastVehicle;
  vh.group('Current vehicle')
    .info('Vehicle', () => { const v = cur(); return v ? `${v.spec.name} (${v.model}) · hp ${Math.round(v.health)} · dmg ${Math.round(v.damage * 100)}%${v.destroyed ? ' · DESTROYED' : ''}` : 'none'; })
    .button('Repair', () => g.cheats.repair(cur()))
    .button('Flip upright', () => { const v = cur(); if (!v) return; v.pitch = 0; v.roll = 0; v.pos.y += 1.5; v.vel.set(0, 0, 0); v.vy = 0; })
    .button('Max tune (+20% power)', () => { const v = cur(); if (!v) return; v.spec = { ...v.spec, power: v.spec.power * 1.2, maxSpeed: v.spec.maxSpeed * 1.06, grip: (v.spec.grip || 1) * 1.15 }; })
    .button('Set on fire', () => { const v = cur(); if (v) { v.health = 240; v.onFire = 0.01; } })
    .button('Explode', () => { const v = cur(); if (v) { g.player.vehicle === v && g.player.exitVehicle(true); g.combat.explode(v.pos.clone(), 9, 400, 'self-safe'); v.explode(g); } })
    .button('Exit vehicle', () => g.player.exitVehicle(true))
    .button('Enter nearest vehicle', () => g.player.tryEnter())
    .toggle('Invulnerable (your vehicles)', () => g.cheats.vehInvuln, (v) => { g.cheats.vehInvuln = v; })
    .list('Paint', () => PAINTS.map(([n, c]) => ({ label: n, run: () => { const v = cur(); if (v) v.color = c; } })));
  vh.group('Physics')
    .slider('Vehicle gravity ×', () => VPHYS.gravity, (v) => { VPHYS.gravity = v; }, { min: 0.1, max: 2, step: 0.05 })
    .slider('Power ×', () => { const v = cur(); return v ? v.spec.power / (v._basePower ??= v.spec.power) : 1; }, (m) => { const v = cur(); if (!v) return; v._basePower ??= v.spec.power; v.spec = { ...v.spec, power: v._basePower * m }; }, { min: 0.25, max: 4, step: 0.25 })
    .slider('Top speed ×', () => { const v = cur(); return v ? v.spec.maxSpeed / (v._baseMax ??= v.spec.maxSpeed) : 1; }, (m) => { const v = cur(); if (!v) return; v._baseMax ??= v.spec.maxSpeed; v.spec = { ...v.spec, maxSpeed: v._baseMax * m }; }, { min: 0.25, max: 3, step: 0.25 });
  vh.group('World')
    .info('Counts', () => `vehicles ${g.vehicles.list.length} · traffic ${g.traffic.cars.length} · police ${g.wanted.units.length}`)
    .slider('Traffic density', () => g.traffic.density, (v) => { g.traffic.density = v; }, { min: 0, max: 3, step: 0.1 })
    .toggle('Pink traffic', () => g.cheats.pinkTraffic, (v) => { if (v !== g.cheats.pinkTraffic) g.cheats.enter('FLAMINGO'); })
    .button('Clear traffic', () => { for (const v of [...g.traffic.cars]) if (!v.driverIsPlayer) g.vehicles.remove(v); })
    .button('Delete vehicles within 30 m', () => { for (const v of g.vehicles.nearby(here(g), 30)) if (v !== g.player.vehicle) g.vehicles.remove(v); })
    .button('Explode vehicles within 30 m', () => { for (const v of g.vehicles.nearby(here(g), 30)) if (v !== g.player.vehicle) v.explode(g); });

  // ================= WANTED =================
  const wd = dbg.section('Wanted', { icon: '★', order: 5 });
  wd.group('Level')
    .info('Status', () => { const w = g.wanted; return `${w.level}★ · heat ${w.heat} · ${w.searching ? 'searching' : 'pursuit'} · units ${w.units.length} · officers ${w.officers.length} · helis ${w.helis.length}`; })
    .list('Set wanted level', () => [0, 1, 2, 3, 4, 5].map((l) => ({ label: `${l}★`, on: g.wanted.level === l, run: () => { const n = g.cheats.noWanted; g.cheats.noWanted = false; g.wanted.forceLevel(l); if (l) g.wanted.spot(g.player.pos); g.cheats.noWanted = n; } })))
    .toggle('Never wanted', () => g.cheats.noWanted, (v) => { g.cheats.noWanted = v; if (v) g.wanted.setLevel(0); })
    .toggle('Freeze wanted level', () => g.cheats.freezeWanted, (v) => { g.cheats.freezeWanted = v; })
    .toggle('No police spawns', () => g.cheats.noPolice, (v) => { g.cheats.noPolice = v; })
    .button('Clear (cops leave)', () => g.wanted.forceLevel(0))
    .button('Reset (despawn all police)', () => g.wanted.reset());
  wd.group('Police')
    .button('Spawn police car', () => { if (!g.wanted.spawnCar()) throw soft('No road nearby'); })
    .button('Spawn police helicopter', () => g.wanted.spawnHeli())
    .button('Spawn officer beside you', () => { const P = g.player; g.wanted.spawnOfficer({ pos: P.pos, heading: P.heading }, 1).car = null; })
    .button('Start search phase', () => { g.wanted.unseenT = 99; })
    .button('Get BUSTED', () => g.wanted.bust())
    .button('Report a crime (murder)', () => g.events.emit('crime', { type: 'murder', pos: g.player.pos.clone() }));

  // ================= MISSIONS =================
  const ms = dbg.section('Missions', { icon: '◆', order: 6 });
  ms.group('Current')
    .info('Active', () => { const a = g.missions.active; return a ? `${a.m.title} · step ${a.i}/${a.m.steps.length - 1} (${a.m.steps[a.i]?.t}) · ${a.t.toFixed(0)}s` : 'none'; })
    .info('Vars', () => { const a = g.missions.active; return a ? Object.entries(a.vars).map(([k, v]) => `${k}=${v?.model || v}`).join(' ') || '—' : '—'; })
    .button('Skip step', () => { if (!g.missions.active) throw soft('No mission'); g.missions.advance(); })
    .button('Pass mission', () => { if (!g.missions.active) throw soft('No mission'); g.missions.pass(); })
    .button('Fail mission', () => { if (!g.missions.active) throw soft('No mission'); g.missions.fail('Debug fail.'); })
    .button('Abort (no fail screen)', () => { if (!g.missions.active) return; g.missions.cleanup(); g.missions.active = null; g.state.data.missions.current = null; g.activities.refreshBlips(); });
  ms.group('Story')
    .info('Progress', () => `${g.state.data.missions.done.length}/${g.missions.list.length} done · next: ${g.missions.next?.title || '—'}`)
    .button('Complete whole story', () => { g.state.data.missions.done = g.missions.list.map((m) => m.id); g.activities.refreshBlips(); })
    .button('Reset story progress', () => { g.state.data.missions.done = []; g.activities.refreshBlips(); }, { danger: true });
  for (const m of g.missions.list) {
    ms.group(`${m.title} (${m.giver})`)
      .info('Status', () => (g.missions.active?.m === m ? `ACTIVE · step ${g.missions.active.i}` : g.state.data.missions.done.includes(m.id) ? 'done' : 'not done'))
      .button('Start', () => { if (g.missions.active) { g.missions.cleanup(); g.missions.active = null; } g.missions.start(m); }, { desc: m.brief })
      .button('Go to start', () => teleport(g, m.x + 3, m.z + 3))
      .button('Mark done', () => { const d = g.state.data.missions.done; if (!d.includes(m.id)) d.push(m.id); g.activities.refreshBlips(); })
      .button('Mark not done', () => { g.state.data.missions.done = g.state.data.missions.done.filter((x) => x !== m.id); g.activities.refreshBlips(); })
      .list('Jump to step', () => m.steps.map((s, i) => ({ label: g.missions.stepLabel(s, i), on: g.missions.active?.m === m && g.missions.active.i === i, run: () => g.missions.jumpTo(m, i) })), { danger: true });
  }

  // ================= ACTIVITIES =================
  const ac = dbg.section('Activities', { icon: '⚑', order: 7 });
  const stopAll = () => { if (g.missions.active) { g.missions.cleanup(); g.missions.active = null; } if (g.jobs.active) g.jobs.end(false); if (g.races.active) g.races.end(null, false); if (g.minigames.active) g.minigames.stop(); };
  ac.group('Side jobs')
    .info('Active job', () => { const a = g.jobs.active; return a ? `${a.J.name} · level ${a.level} · stage ${a.stage} · ${Math.ceil(a.timer)}s` : 'none'; })
    .list('Start job', () => g.jobs.types.map((t) => ({ label: t, right: `best L${g.state.data.jobs[t] || 0}`, run: () => { stopAll(); g.jobs.start(t, t === 'lifeguard' ? g.missions.poi('beachRental') : null); } })), { danger: true })
    .button('Skip job level', () => { if (!g.jobs.active) throw soft('No job'); g.jobs.next(); })
    .button('End job (success)', () => g.jobs.end(true))
    .button('End job (fail)', () => g.jobs.end(false));
  ac.group('Races')
    .info('Active race', () => { const a = g.races.active; return a ? `${a.c.name} · checkpoint ${a.cp}/${a.c.cps.length} · lap ${a.lap + 1}/${a.c.laps} · ${a.t.toFixed(1)}s` : 'none'; })
    .list('Start race (free)', () => g.races.courses.map((c) => ({ label: c.name, right: c.kind, run: () => { stopAll(); g.state.addMoney(Math.round(c.prize * 0.1)); g.races.start(c.id, null); } })), { danger: true })
    .button('Abandon race', () => g.races.end(['RACE ABANDONED', ''], false));
  ac.group('Mini-games')
    .list('Start mini-game', () => ['basketball', 'darts', 'fishing', 'arcade'].map((k) => ({ label: k, run: () => { g.debugMenu.close(); g.state.addMoney(5); g.minigames.start(k, nearestPoi(g, k === 'basketball' ? 'court' : k === 'darts' ? 'bar' : k === 'fishing' ? 'pier' : 'arcade')); } })), { danger: true });
  ac.group('Crime & business')
    .button('Rob nearest store (teleports)', () => { const p = nearestPoi(g, 'store'); if (!p) throw soft('No store'); teleport(g, p.x, p.z); if (!g.combat.armed) { g.combat.give('pistol', 60); g.combat.select('pistol'); } g.activities.startRobbery(p); })
    .button('Own all properties', () => { const d = g.state.data; for (const p of g.world.P.pois) if (p.type === 'property' && !d.properties.includes(p.id)) d.properties.push(p.id); g.activities.refreshBlips(); })
    .button('Sell all properties', () => { g.state.data.properties = []; g.activities.refreshBlips(); }, { danger: true })
    .button('Pay property income now', () => { g.activities.incomeT = 1e9; })
    .button('Open nearest shop', () => { const types = ['store', 'clothes', 'customs', 'guns', 'hospital', 'bar', 'pizza', 'gym']; const p = here(g); const q = g.world.P.pois.filter((x) => types.includes(x.type)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]; g.debugMenu.close(); g.activities.interact(q); });
  ac.group('Collectibles')
    .info('Found', () => { const f = g.state.data.found; return `shells ${f.shells.length}/${g.world.P.shells.length} · tags ${f.tags.length}/${g.world.P.tags.length}`; })
    .button('Collect all shells', () => { g.state.data.found.shells = g.world.P.shells.map((s) => s.id); g.markers.clear('shell'); })
    .button('Collect all tags', () => { g.state.data.found.tags = g.world.P.tags.map((s) => s.id); g.markers.clear('tag'); })
    .button('Reset collectibles', () => { g.state.data.found.shells = []; g.state.data.found.tags = []; }, { danger: true })
    .toggle('Show collectibles on map', () => !!g.hud.showCollectibles, (v) => { g.hud.showCollectibles = v; });

  // ================= WORLD =================
  const wo = dbg.section('World', { icon: '☀', order: 8 });
  const clock = () => { const h = g.sky.hour; return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; };
  wo.group('Time')
    .info('Clock', () => `${clock()} · ${g.sky.isNight ? 'night' : 'day'} · ${g.sky.timeScale} game-min/s`)
    .slider('Hour', () => g.sky.hour, (v) => { g.sky.hour = v; g.sky.updateEnv(true); }, { min: 0, max: 23.9, step: 0.1, fmt: () => clock() })
    .list('Jump to', () => [['Dawn', 6.2], ['Morning', 8.5], ['Noon', 12.5], ['Afternoon', 15.5], ['Golden hour', 17.8], ['Dusk', 18.6], ['Night', 21.5], ['Midnight', 0.2]].map(([l, h]) => ({ label: l, run: () => { g.sky.hour = h; g.sky.updateEnv(true); } })))
    .slider('Time speed (game min / s)', () => g.sky.timeScale, (v) => { g.sky.timeScale = v; }, { min: 0, max: 60, step: 0.5 })
    .toggle('Freeze time of day', () => g.sky.timeScale === 0, (v) => { g.sky.timeScale = v ? 0 : 1; })
    .slider('Game speed ×', () => g.timeScale, (v) => { g.timeScale = v; }, { min: 0.05, max: 4, step: 0.05 })
    .button('Normal speed', () => { g.timeScale = 1; g.cheats.slowMo = false; });
  wo.group('Weather')
    .info('Weather', () => { const w = g.weather; return `${w.type}${w.locked ? ' (locked)' : ` · changes in ${Math.round(w.timer)}s`} · rain ${f1(w.rain)} · wet ${f1(w.wet)} · wind ${f1(w.wind)}`; })
    .list('Set weather (instant)', () => ['clear', 'cloudy', 'rain', 'storm'].map((t) => ({ label: t, on: g.weather.type === t, run: () => g.weather.set(t, true) })))
    .list('Set weather (gradual)', () => ['clear', 'cloudy', 'rain', 'storm'].map((t) => ({ label: t, run: () => g.weather.set(t) })))
    .toggle('Lock weather', () => !!g.weather.locked, (v) => { g.weather.locked = v; })
    .button('Lightning strike', () => { g.weather.flashT = 0.35; g.weather.boltT = 0; g.audio.sfx('explosion', { x: g.camera.position.x + 30, y: g.camera.position.y, z: g.camera.position.z }); })
    .slider('Road wetness', () => g.weather.wet, (v) => { g.weather.wet = v; }, { min: 0, max: 1, step: 0.05 })
    .slider('Wind', () => g.weather.wind, (v) => { g.weather.wind = v; }, { min: 0, max: 1.5, step: 0.05 })
    .slider('Cloud cover', () => g.weather.cloud, (v) => { g.weather.cloud = v; }, { min: 0, max: 1, step: 0.05 });

  // ================= PEOPLE & AI =================
  const pe = dbg.section('People & AI', { icon: '☻', order: 9 });
  pe.group('Crowd')
    .info('Counts', () => `peds ${g.peds.list.length} · hostiles ${g.missions.hostiles.length} · officers ${g.wanted.officers.length}`)
    .slider('Pedestrian density', () => g.peds.density, (v) => { g.peds.density = v; }, { min: 0, max: 3, step: 0.1 })
    .toggle('Freeze AI (traffic & peds)', () => g.cheats.freezeAI, (v) => { g.cheats.freezeAI = v; })
    .toggle('Ambient wildlife & boats', () => !g.ambient.disabled, (v) => g.ambient.setEnabled(v))
    .button('Spawn 10 pedestrians here', () => { const p = here(g); for (let i = 0; i < 10; i++) g.peds.spawnAt(p.x + (Math.random() - 0.5) * 20, p.z + (Math.random() - 0.5) * 20); })
    .button('Panic everyone (120 m)', () => g.peds.panic(here(g), 120))
    .button('Kill pedestrians within 30 m', () => { for (const h of g.peds.nearby(here(g), 30)) g.peds.hurt(h, 999, g.player.pos.clone().set(0, 2, 0), 'debug'); })
    .button('Clear pedestrians', () => { for (const h of g.peds.list) h.gone = true; });
  pe.group('Combat AI')
    .button('Spawn 4 hostiles nearby', () => { const p = here(g); g.missions.spawnHostiles(p.x + 18, p.z + 18, 4, false); })
    .button('Spawn 4 security guards nearby', () => { const p = here(g); g.missions.spawnHostiles(p.x + 18, p.z + 18, 4, true); })
    .button('Remove hostiles', () => { for (const h of g.missions.hostiles) h.gone = true; g.missions.hostiles = []; });

  // ================= CAMERA & HUD =================
  const cm = dbg.section('Camera & HUD', { icon: '◉', order: 11 });
  cm.group('Camera')
    .toggle('Free camera (F9)', () => g.controller === g.freeCam, (v) => { if (v) { g.freeCam.camera.position.copy(g.camera.position); g.controller = g.freeCam; } else g.controller = g.player; })
    .button('Photo mode', () => { g.debugMenu.close(); g.photoMode(true); })
    .select('Camera mode', [[0, 'Normal'], [1, 'Far'], [2, 'Hood / close']], () => g.cameraRig.mode, (v) => { g.cameraRig.mode = Number(v); })
    .slider('Field of view', () => g.cameraRig.baseFov, (v) => { g.cameraRig.baseFov = v; }, { min: 35, max: 100, step: 1 })
    .button('Shake test', () => g.cameraRig.addShake(1.5));
  cm.group('HUD')
    .toggle('Show HUD', () => !document.getElementById('ui').classList.contains('nohud'), (v) => setHud(g, v))
    .toggle('Performance overlay (F3)', () => g.hud.showDebug, (v) => { g.hud.showDebug = v; })
    .button('Test notification', () => g.hud.notify('This is a <b>test</b> notification.'))
    .button('Test big message', () => g.hud.showBig('MISSION PASSED', 'Debug · $1,000', 'pass', 3))
    .button('Test subtitle', () => g.hud.showSubtitle('<b>Mari:</b> This is what a subtitle looks like.', 4));

  // ================= AUDIO =================
  const au = dbg.section('Audio', { icon: '♫', order: 12 });
  au.group('Volume')
    .slider('Master', () => g.audio.master, (v) => g.audio.setVolume('master', v), { min: 0, max: 1, step: 0.05 })
    .slider('Radio', () => g.audio.radioVol, (v) => g.audio.setVolume('radio', v), { min: 0, max: 1, step: 0.05 })
    .slider('Effects', () => g.audio.sfxVol, (v) => g.audio.setVolume('sfx', v), { min: 0, max: 1, step: 0.05 });
  au.group('Radio').list('Station', () => NAMES.radio.map((s, i) => ({ label: s.name, on: g.audio.station === i, run: () => { g.audio.station = i; if (i) g.audio.lastStation = i; g.audio.nextStation(0); } })));
  au.group('Sound effects').list('Play', () => SFX.map((n) => ({ label: n, run: () => g.audio.sfx(n) })), { rerender: false });

  // ================= SAVE & PROGRESS =================
  const sv = dbg.section('Save & Cheats', { icon: '💾', order: 13 });
  sv.group('Money')
    .info('Money', () => formatMoney(g.state.money))
    .list('Add', () => [1000, 10000, 100000, 1000000].map((n) => ({ label: '+' + formatMoney(n), run: () => g.state.addMoney(n) })))
    .text('Set money to', (v) => { const n = Number(String(v).replace(/[^0-9.-]/g, '')); if (Number.isNaN(n)) throw soft('Not a number'); g.state.data.money = Math.max(0, Math.round(n)); }, { placeholder: '50000' })
    .button('Go broke ($0)', () => { g.state.data.money = 0; });
  sv.group('Save')
    .button('Save now', () => g.state.save(g))
    .button('Load last save', () => { if (!g.loadSave()) throw soft('No save'); })
    .button('Export save (.json)', () => `${exportSave(g)} bytes`)
    .button('Import save (.json)', () => importSave(g, (ok, e) => g.debugMenu.say(ok ? '✓ Save imported' : `✗ ${e?.message}`, !ok)), { danger: true })
    .button('Wipe save & reload', () => { g.state.wipe(); location.reload(); }, { danger: true })
    .custom('Stats', (el) => { el.className = 'dbg-stats'; }, { update: (el) => { el.textContent = JSON.stringify(g.state.data.stats, (k, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)); } })
    .button('Reset stats', () => { const s = g.state.data.stats; for (const k of Object.keys(s)) s[k] = 0; }, { danger: true });
  sv.group('Cheat codes')
    .info('Known codes', () => `${g.cheats.known().length}/${g.cheats.list.length} (revealed by progress: ${g.cheats.revealedCount()})`)
    .button('Reveal all codes in the phone', () => g.cheats.revealAll())
    .button('Forget known codes', () => { g.state.data.cheatsKnown = []; }, { danger: true })
    .list('Activate cheat', () => g.cheats.list.map((c) => ({ label: c.code, right: c.name, on: g.cheats.stateOf(c) === true, desc: c.desc, run: () => g.cheats.activate(c) })), { danger: true });

  // ================= GRAPHICS (core; render features add their own groups) =================
  const gr = dbg.section('Graphics', { icon: '▦', order: 10 });
  gr.group('Quality')
    .select('Preset', Object.entries(QUALITY_PRESETS).map(([k, q]) => [k, q.label]), () => g.qualityKey, (v) => g.setQuality(v))
    .toggle('Dynamic resolution', () => !g.gfx.fixedScale, (v) => { g.gfx.fixedScale = v ? null : g.gfx.scale; })
    .slider('Render scale', () => g.gfx.scale, (v) => { g.gfx.fixedScale = v; g.gfx.scale = v; g.gfx.resize(); }, { min: 0.4, max: 1.5, step: 0.05 })
    .slider('View distance', () => g.chunks.viewDistance, (v) => { g.chunks.viewDistance = v; }, { min: 800, max: 9000, step: 100 })
    .slider('Detail radius', () => g.chunks.detailRadius, (v) => { g.chunks.detailRadius = v; }, { min: 100, max: 900, step: 20 });
  gr.group('Post-processing')
    .toggle('Bloom', () => g.gfx.bloom.enabled, (v) => { g.gfx.bloom.enabled = v; })
    .slider('Bloom strength', () => g.gfx.bloom.strength, (v) => { g.gfx.bloom.strength = v; }, { min: 0, max: 2, step: 0.05 })
    .slider('Bloom threshold', () => g.gfx.bloom.threshold, (v) => { g.gfx.bloom.threshold = v; }, { min: 0.3, max: 1.5, step: 0.02 })
    .toggle('Anti-aliasing pass', () => g.gfx.aa.enabled, (v) => { g.gfx.aa.enabled = v; })
    .slider('Vignette', () => g.gfx.grade.uniforms.uVignette.value, (v) => { g.gfx.grade.uniforms.uVignette.value = v; }, { min: 0, max: 1, step: 0.02 })
    .slider('Saturation', () => g.gfx.grade.uniforms.uSat.value, (v) => { g.gfx.grade.uniforms.uSat.value = v; }, { min: 0, max: 2, step: 0.02 })
    .slider('Exposure override (0 = auto)', () => g.gfx.exposureOverride || 0, (v) => { g.gfx.exposureOverride = v || null; }, { min: 0, max: 2.5, step: 0.05 });
  gr.group('Lighting')
    .slider('Shadow range (m)', () => g.sky.shadowRange, (v) => g.sky.setShadowQuality(g.sky.sun.shadow.mapSize.x, v), { min: 60, max: 800, step: 20 })
    .select('Shadow map size', [512, 1024, 2048, 4096, 8192], () => g.sky.sun.shadow.mapSize.x, (v) => g.sky.setShadowQuality(Number(v), g.sky.shadowRange))
    .toggle('Sun shadows', () => g.sky.sun.castShadow, (v) => { g.sky.sun.castShadow = v; })
    .slider('Fog density ×', () => g.sky.fogMul ?? 1, (v) => { g.sky.fogMul = v; }, { min: 0, max: 4, step: 0.1 });
  gr.group('Debug views')
    .toggle('Wireframe', () => !!g._wire, (v) => { g._wire = v; setWireframe(g.scene, v); })
    .toggle('Collision shapes', () => g.debugOverlays.collision, (v) => { g.debugOverlays.collision = v; g.debugOverlays._t = 0; })
    .toggle('Chunk grid', () => g.debugOverlays.chunks, (v) => { g.debugOverlays.chunks = v; g.debugOverlays._t = 0; })
    .toggle('Road graph', () => g.debugOverlays.roads, (v) => { g.debugOverlays.roads = v; g.debugOverlays._t = 0; })
    .slider('Overlay radius (m)', () => g.debugOverlays.radius, (v) => { g.debugOverlays.radius = v; g.debugOverlays._t = 0; }, { min: 40, max: 600, step: 20 });

  // ================= PERFORMANCE =================
  const pf = dbg.section('Performance', { icon: '⏱', order: 14 });
  pf.group('Frame')
    .info('FPS', () => `${g.fps.toFixed(0)} fps · ${(g.frameMs || 0).toFixed(1)} ms`)
    .info('Render scale', () => `${g.gfx.scale.toFixed(2)}${g.gfx.fixedScale ? ' (fixed)' : ' (dynamic)'} · ${g.gfx.renderer.domElement.width}×${g.gfx.renderer.domElement.height}`)
    .info('Draw calls', () => `${g.gfx.renderer.info.render.calls}`)
    .info('Triangles', () => `${(g.gfx.renderer.info.render.triangles / 1e6).toFixed(2)} M`)
    .info('GPU memory', () => { const m = g.gfx.renderer.info.memory; return `${m.geometries} geometries · ${m.textures} textures · ${g.gfx.renderer.info.programs?.length || 0} shaders`; })
    .info('Chunks', () => { const c = g.chunks.stats; return `far ${c.far} · near ${c.near} · veg ${c.veg} · pending ${c.pending}`; })
    .info('JS heap', () => (performance.memory ? `${(performance.memory.usedJSHeapSize / 1048576).toFixed(0)} MB` : 'n/a'));
}
