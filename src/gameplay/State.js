// Persistent player progress: money, weapons, properties, collectibles, missions, stats. Saved to localStorage.
const KEY = 'paradise-lost.save.v1';

export function defaultState() {
  return {
    money: 2500,
    weapons: { fist: { ammo: Infinity } },
    weapon: 'fist',
    armorBought: 0,
    properties: [],
    garage: [],
    outfit: 0,
    outfits: [0],
    found: { shells: [], tags: [], jumps: [] },
    missions: { done: [], current: null },
    jobs: { taxi: 0, delivery: 0, vigilante: 0, paramedic: 0, lifeguard: 0 },
    races: {},
    best: {},
    stats: { kills: 0, wanted: 0, distance: 0, crashes: 0, timePlayed: 0, maxSpeed: 0, jumps: 0, fish: 0, hoops: 0, money: 0, deaths: 0, cheats: 0 },
    cheatsKnown: [],
    pos: null, hour: 17.6,
    settings: {},
  };
}

export class GameState {
  constructor() { this.data = defaultState(); }
  get money() { return this.data.money; }
  addMoney(n) { this.data.money = Math.max(0, Math.round(this.data.money + n)); if (n > 0) this.data.stats.money += n; return this.data.money; }
  spend(n) { if (this.data.money < n) return false; this.data.money -= n; return true; }
  hasSave() { return !!localStorage.getItem(KEY); }
  save(game) {
    const d = this.data;
    if (game?.player) { const p = game.player.vehicle ? game.player.vehicle.pos : game.player.pos; d.pos = [p.x, p.y, p.z]; }
    if (game?.sky) d.hour = game.sky.hour;
    const json = JSON.stringify(d, (k, v) => (v === Infinity ? 'Infinity' : v));
    localStorage.setItem(KEY, json);
    return true;
  }
  load() {
    const s = localStorage.getItem(KEY);
    if (!s) return false;
    try {
      const d = JSON.parse(s, (k, v) => (v === 'Infinity' ? Infinity : v));
      this.data = Object.assign(defaultState(), d);
      this.data.found = Object.assign(defaultState().found, d.found || {});
      this.data.stats = Object.assign(defaultState().stats, d.stats || {});
      this.data.jobs = Object.assign(defaultState().jobs, d.jobs || {});
      return true;
    } catch (e) { console.warn('bad save', e); return false; }
  }
  wipe() { localStorage.removeItem(KEY); this.data = defaultState(); }
}
