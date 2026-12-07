// Cheat codes: a game feature entered through the phone's Cheats app (not the developer debug
// menu). Codes start hidden; finding seashells and graffiti tags and passing story missions
// reveals them one by one, and any code typed correctly works and becomes known.
//
// `game.cheats` also holds the runtime flags the game checks (god, infAmmo, ...). The debug menu
// flips the same flags, so every cheat effect is testable from both places.
import { VPHYS } from '../vehicles/Vehicle.js';
import { WEAPONS } from './Combat.js';

const toggle = (flag, extra) => (g) => { const on = !g.cheats[flag]; g.cheats[flag] = on; extra?.(g, on); return on; };
const once = (fn) => (g) => { fn(g); return true; };
const giveKit = (ids) => once((g) => { for (const w of ids) g.combat.give(w, WEAPONS[w].melee ? 0 : (WEAPONS[w].ammoPack || 30) * 4); g.combat.select(ids[ids.length - 1]); });
const weather = (type) => once((g) => { g.weather.set(type, true); g.weather.locked = true; });
const hour = (h) => once((g) => { g.sky.hour = h; });
const ride = (model, color) => once((g) => { g.cheats.spawnVehicle(model, { color }); });

// category, code, name, description, effect(game) -> true (on / done) | false (turned off)
export const CHEAT_LIST = [
  ['Player', 'PARADISE', 'God mode', 'You take no damage.', toggle('god')],
  ['Player', 'PATCHUP', 'Health & armor', 'Full health and full body armor.', once((g) => { const p = g.player; p.health = p.maxHealth; p.armor = 100; })],
  ['Player', 'BOTTOMLESS', 'Infinite ammo', 'Never run out, never reload.', toggle('infAmmo')],
  ['Player', 'MOONWALK', 'Super jump', 'Jump over cars and fences.', toggle('superJump')],
  ['Player', 'TAILWIND', 'Marathon sprint', 'Run faster with endless stamina.', toggle('fastRun')],
  ['Player', 'KABOOMFIST', 'Explosive punches', 'Every punch ends with a bang.', toggle('explosiveFists')],
  ['Weapons', 'STREETKIT', 'Street weapons', 'Bat, pistol and micro SMG.', giveKit(['bat', 'pistol', 'smg'])],
  ['Weapons', 'PROKIT', 'Pro weapons', 'Pistol, SMG, shotgun and carbine.', giveKit(['bat', 'pistol', 'smg', 'shotgun', 'rifle'])],
  ['Weapons', 'ARSENAL', 'Full arsenal', 'Every weapon, rocket launcher included.', giveKit(['bat', 'pistol', 'smg', 'shotgun', 'rifle', 'launcher'])],
  ['Wanted', 'COOLDOWN', 'Never wanted', 'The police ignore you completely.', toggle('noWanted', (g, on) => { if (on) g.wanted.setLevel(0); })],
  ['Wanted', 'HEATWAVE', 'Wanted +2', 'Two more stars. Good luck.', once((g) => { const n = g.cheats.noWanted; g.cheats.noWanted = false; g.wanted.setLevel(g.wanted.level + 2); g.wanted.spot(g.player.pos); g.cheats.noWanted = n; })],
  ['Wanted', 'CLEANSLATE', 'Clear wanted level', 'The police lose interest.', once((g) => g.wanted.setLevel(0))],
  ['World', 'SUNRISE', 'Time: sunrise', 'Skip to 7 AM.', hour(7)],
  ['World', 'HIGHNOON', 'Time: noon', 'Skip to midday.', hour(12.5)],
  ['World', 'SUNSET', 'Time: dusk', 'Skip to golden hour.', hour(18.2)],
  ['World', 'MIDNIGHT', 'Time: midnight', 'Skip to the middle of the night.', hour(0.2)],
  ['World', 'BLUESKY', 'Weather: clear', 'Sunshine, locked in.', weather('clear')],
  ['World', 'DRIZZLE', 'Weather: rain', 'Rain, locked in.', weather('rain')],
  ['World', 'STORMY', 'Weather: storm', 'Thunderstorm, locked in.', weather('storm')],
  ['World', 'WILDWEATHER', 'Weather: natural', 'Weather changes on its own again.', once((g) => { g.weather.locked = false; })],
  ['World', 'TIMEWARP', 'Fast clock', 'Days fly by ten times faster.', toggle('fastClock', (g, on) => { g.sky.timeScale = on ? 10 : 1; })],
  ['World', 'BULLETTIME', 'Slow motion', 'Everything moves at a third of the speed.', toggle('slowMo', (g, on) => { g.timeScale = on ? 0.35 : 1; })],
  ['Vehicles', 'FASTLANE', 'Spawn supercar', 'A hot pink supercar.', ride('super', 0xff3fa4)],
  ['Vehicles', 'ROCKETMAN', 'Spawn helicopter', 'A helicopter, right here.', ride('heli')],
  ['Vehicles', 'WAVERIDER', 'Spawn speedboat', 'A speedboat on the nearest water.', ride('speedboat', 0x18d0c0)],
  ['Vehicles', 'SPLASHDOWN', 'Spawn jet ski', 'A jet ski on the nearest water.', ride('jetski')],
  ['Vehicles', 'SKYWRITER', 'Spawn stunt plane', 'A stunt plane. Find a runway.', ride('stunt')],
  ['Vehicles', 'BLUELIGHTS', 'Spawn police cruiser', 'Lights, siren, no questions.', ride('police')],
  ['Vehicles', 'FIXITUP', 'Repair vehicle', 'Your ride, good as new.', once((g) => { const v = g.player.vehicle || g.cheats.lastVehicle; if (v) g.cheats.repair(v); })],
  ['Vehicles', 'FLAMINGO', 'Pink traffic', 'Every car on the road turns pink.', toggle('pinkTraffic', (g, on) => { for (const v of g.traffic.cars) { if (on) { v._origColor ??= v.color; v.color = 0xff3fa4; } else if (v._origColor != null) v.color = v._origColor; } })],
  ['Vehicles', 'BOUNCEHOUSE', 'Moon gravity', 'Cars and bikes float off jumps.', toggle('moonCars', (g, on) => { VPHYS.gravity = on ? 0.35 : 1; })],
  ['Money', 'BIGMONEY', '+$50,000', 'A little something for the road.', once((g) => g.state.addMoney(50000))],
  ['Chaos', 'PANICROOM', 'Mass panic', 'Everyone nearby runs for it.', once((g) => g.peds.panic(g.player.pos, 120))],
].map(([category, code, name, desc, apply]) => ({ category, code, name, desc, apply }));

export const CHEATS = Object.fromEntries(CHEAT_LIST.map((c) => [c.code, c]));

// the order codes are revealed in as the player makes progress
const REVEAL_ORDER = ['PATCHUP', 'BIGMONEY', 'FASTLANE', 'STREETKIT', 'SUNSET', 'CLEANSLATE', 'BLUESKY', 'FIXITUP', 'WAVERIDER', 'TAILWIND',
  'MIDNIGHT', 'DRIZZLE', 'HIGHNOON', 'SUNRISE', 'WILDWEATHER', 'ROCKETMAN', 'SPLASHDOWN', 'PROKIT', 'MOONWALK', 'FLAMINGO', 'HEATWAVE',
  'STORMY', 'TIMEWARP', 'BLUELIGHTS', 'SKYWRITER', 'COOLDOWN', 'BOUNCEHOUSE', 'PANICROOM', 'BULLETTIME', 'KABOOMFIST', 'BOTTOMLESS',
  'ARSENAL', 'PARADISE'];

// Runtime flags + helpers. Flags are session-only (not saved), like classic cheat codes.
export class Cheats {
  constructor(game) {
    this.game = game;
    // player
    this.god = false; this.infAmmo = false; this.superJump = false; this.fastRun = false; this.explosiveFists = false;
    // wanted / world / vehicles
    this.noWanted = false; this.fastClock = false; this.slowMo = false; this.pinkTraffic = false; this.moonCars = false;
    // debug-menu only flags (checked by the same systems)
    this.noclip = false; this.infStamina = false; this.oneShot = false; this.damageMul = 1; this.vehInvuln = false;
    this.noPolice = false; this.freezeWanted = false; this.freezeAI = false;
    this.lastVehicle = null;
    this.history = [];
    this._revealed = -1; this._checkT = 0;
  }

  get data() { return this.game.state.data; }
  get list() { return CHEAT_LIST; }

  // codes revealed by progress: 1 per 3 shells, 1 per 3 tags, 2 per story mission
  revealedCount() {
    const d = this.data;
    return Math.min(REVEAL_ORDER.length, Math.floor(d.found.shells.length / 3) + Math.floor(d.found.tags.length / 3) + d.missions.done.length * 2);
  }
  isKnown(code) {
    const d = this.data;
    return (d.cheatsKnown || []).includes(code) || REVEAL_ORDER.indexOf(code) < this.revealedCount();
  }
  known() { return CHEAT_LIST.filter((c) => this.isKnown(c.code)); }
  revealAll() { this.data.cheatsKnown = CHEAT_LIST.map((c) => c.code); }

  // apply a typed code; returns the cheat or null
  enter(text) {
    const code = String(text || '').trim().toUpperCase().replace(/\s+/g, '');
    const c = CHEATS[code];
    if (!c) return null;
    this.activate(c);
    return c;
  }
  activate(c) {
    const g = this.game, d = this.data;
    const on = c.apply(g);
    d.cheatsKnown = d.cheatsKnown || [];
    if (!d.cheatsKnown.includes(c.code)) d.cheatsKnown.push(c.code);
    d.stats.cheats = (d.stats.cheats || 0) + 1;
    this.history = [c.code, ...this.history.filter((x) => x !== c.code)].slice(0, 5);
    g.hud?.notify(`Cheat: <b>${c.name}</b>${on === false ? ' off' : ''}`);
    g.audio?.sfx(on === false ? 'empty' : 'pickup');
    g.events.emit('cheat', { code: c.code, on });
    return on;
  }
  // a toggle cheat's current state (null for one-shot cheats)
  stateOf(c) {
    const flags = { PARADISE: 'god', BOTTOMLESS: 'infAmmo', MOONWALK: 'superJump', TAILWIND: 'fastRun', KABOOMFIST: 'explosiveFists', COOLDOWN: 'noWanted', TIMEWARP: 'fastClock', BULLETTIME: 'slowMo', FLAMINGO: 'pinkTraffic', BOUNCEHOUSE: 'moonCars' };
    return flags[c.code] ? !!this[flags[c.code]] : null;
  }

  // ---------- helpers shared with the debug menu ----------
  // Spawn a vehicle in front of the player: boats on the nearest water, aircraft with clearance.
  spawnVehicle(model, opts = {}) {
    const g = this.game, P = g.player, ref = P.vehicle || P;
    const fx = Math.sin(ref.heading), fz = Math.cos(ref.heading);
    const boat = ['speedboat', 'cruiser', 'yacht', 'jetski', 'kayak', 'airboat', 'policeboat', 'fishing'].includes(model);
    const air = ['heli', 'policeheli', 'seaplane', 'stunt'].includes(model);
    let x = ref.pos.x + fx * (air ? 12 : 6) + fz * 3, z = ref.pos.z + fz * (air ? 12 : 6) - fx * 3;
    if (boat || model === 'seaplane') {
      const shallow = ['airboat', 'kayak', 'jetski'].includes(model);
      const w = this.findWater(ref.pos.x, ref.pos.z, shallow ? -0.9 : -2.2);
      if (!w) { g.hud?.notify('No water nearby for a boat.'); return null; }
      x = w.x; z = w.z;
      const d = Math.hypot(x - ref.pos.x, z - ref.pos.z);
      if (d > 150) g.hud?.notify(`Nearest water is ${Math.round(d)} m away. The ${model} is waiting there (map marker).`);
      if (d > 150) g.hud?.setWaypoint(x, z);
    }
    const v = g.vehicles.spawn(model, x, z, ref.heading, { tag: 'player', persistent: true, color: opts.color, engineOn: false });
    v.persistent = true;
    this.lastVehicle = v;
    return v;
  }
  // nearest open water at least `depth` deep (searched in growing rings, up to 3 km)
  findWater(x, z, depth = -2.2) {
    const w = this.game.world, m = depth * 0.7;
    for (let r = 0; r <= 3000; r += r < 400 ? 8 : 30) {
      const n = Math.max(1, Math.round(r / (r < 400 ? 6 : 25)));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (w.heightAt(px, pz) < depth && w.heightAt(px + 6, pz) < m && w.heightAt(px, pz + 6) < m && w.heightAt(px - 6, pz) < m) return { x: px, z: pz };
      }
    }
    return null;
  }
  repair(v) {
    if (!v) return;
    v.health = 1000; v.damage = 0; v.onFire = 0; v.dmgAccum = 0; v.sinking = 0;
    if (v.destroyed) { v.destroyed = false; v.color = v._origColor ?? 0xff3fa4; }
  }

  update(dt) {
    const g = this.game;
    // infinite stamina from the sprint cheat
    if (this.fastRun || this.infStamina) g.player.stamina = 1;
    // announce newly revealed codes
    this._checkT -= dt;
    if (this._checkT <= 0 && g.state) {
      this._checkT = 1;
      const n = this.revealedCount();
      if (this._revealed >= 0 && n > this._revealed && g.started) g.hud?.notify('<b>New cheat code</b> unlocked in your phone (T → Cheats).', 5000);
      this._revealed = n;
    }
  }
}
