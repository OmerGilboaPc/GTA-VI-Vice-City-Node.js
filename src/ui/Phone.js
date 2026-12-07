// In-game phone (T): contacts (mechanic, cab fast travel, story hint), side jobs, race GPS,
// properties, camera / photo mode and a cheats app.
import { formatMoney } from '../core/math.js';

const CHEATS = {
  PARADISE: ['God mode', (g) => { g.cheats.god = !g.cheats.god; return g.cheats.god; }],
  ARSENAL: ['All weapons', (g) => { for (const w of ['bat', 'pistol', 'smg', 'shotgun', 'rifle', 'launcher']) g.combat.give(w, 500); return true; }],
  HEATWAVE: ['Wanted +2', (g) => { g.wanted.setLevel(g.wanted.level + 2); g.wanted.spot(g.player.pos); return true; }],
  COOLDOWN: ['Never wanted', (g) => { g.cheats.noWanted = !g.cheats.noWanted; if (g.cheats.noWanted) g.wanted.setLevel(0); return g.cheats.noWanted; }],
  SUNSET: ['Time: dusk', (g) => { g.sky.hour = 18.2; return true; }],
  STORMY: ['Weather: storm', (g) => { g.weather.set('storm', true); return true; }],
  ROCKETMAN: ['Spawn helicopter', (g) => { const p = g.player.pos; const v = g.vehicles.spawn('heli', p.x + 6, p.z + 6, g.player.heading, { tag: 'player', persistent: true }); v.persistent = true; return true; }],
  FASTLANE: ['Spawn supercar', (g) => { const p = g.player.pos; const v = g.vehicles.spawn('super', p.x + 4, p.z + 4, g.player.heading, { tag: 'player', persistent: true, color: 0xff3fa4 }); v.persistent = true; return true; }],
  BIGMONEY: ['+$50,000', (g) => { g.state.addMoney(50000); return true; }],
};

export class Phone {
  constructor(game) {
    this.game = game;
    this.el = game.menus.phone;
    game.cheats = game.cheats || {};
  }
  get isOpen() { return this.el.classList.contains('on'); }
  open(app = 'home') {
    const g = this.game;
    this.el.classList.add('on'); g.input.unlock(); g.audio.ui('select');
    this.show(app);
  }
  close() { this.el.classList.remove('on'); this.game.input.lock(); this.game.audio.ui('back'); }
  update() {
    const g = this.game;
    if (g.input.hit('KeyT') && !g.menus.open && !g.menus.dialog.classList.contains('on') && !g.minigames.active && !g.player.dead) { if (this.isOpen) this.close(); else this.open(); }
  }

  screen(title, rows, back = true) {
    const h = Math.floor(this.game.sky.hour), m = Math.floor((this.game.sky.hour % 1) * 60);
    this.el.innerHTML = `<div class="ph"><div class="ph-bar"><span>${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}</span><span>Tidal ▂▄▆</span></div>
      <div class="ph-title">${back ? '<button class="ph-back">‹</button>' : ''}${title}</div><div class="ph-list"></div><div class="ph-foot">T / Esc to close</div></div>`;
    const list = this.el.querySelector('.ph-list');
    for (const r of rows) {
      const b = document.createElement('button'); b.className = 'ph-item' + (r.icon ? ' app' : '');
      b.innerHTML = r.icon ? `<i style="background:${r.color || '#ff3fa4'}">${r.icon}</i><span>${r.label}</span>` : `<span>${r.label}</span>${r.right ? `<b>${r.right}</b>` : ''}`;
      b.onclick = () => { this.game.audio.ui('select'); r.fn?.(); };
      list.appendChild(b);
    }
    if (rows.some((r) => r.icon)) list.classList.add('grid');
    this.el.querySelector('.ph-back')?.addEventListener('click', () => this.show('home'));
  }

  show(app) {
    const g = this.game;
    if (app === 'home') return this.screen('Home', [
      { icon: '☎', label: 'Contacts', color: '#30c060', fn: () => this.show('contacts') },
      { icon: '✚', label: 'Jobs', color: '#ff8030', fn: () => this.show('jobs') },
      { icon: '⚑', label: 'Races', color: '#ff40a0', fn: () => this.show('races') },
      { icon: '⌂', label: 'Properties', color: '#40c080', fn: () => this.show('props') },
      { icon: '◉', label: 'Camera', color: '#8040ff', fn: () => { this.close(); g.photoMode(true); } },
      { icon: '♫', label: 'Radio', color: '#30c0ff', fn: () => this.show('radio') },
      { icon: '⌨', label: 'Cheats', color: '#555', fn: () => this.show('cheats') },
      { icon: '⚙', label: 'Settings', color: '#888', fn: () => { this.close(); g.menus.toggle('Settings'); } },
    ], false);
    if (app === 'contacts') return this.screen('Contacts', [
      { label: 'Mari Vega', right: 'story', fn: () => { const m = g.missions.next; this.close(); if (m) { g.hud.setWaypoint(m.x, m.z); g.hud.showSubtitle(`<b>Mari:</b> ${m.giver === 'Mari' ? 'Come see me.' : `Go see ${m.giver}.`} I marked it on your GPS.`, 5); } else g.hud.showSubtitle('<b>Mari:</b> Enjoy the view from the top, Dax.', 4); } },
      { label: 'Mechanic — bring my car', right: '$150', fn: () => this.mechanic() },
      { label: 'Sunshine Cab — ride to waypoint', right: '$80', fn: () => this.cab() },
      { label: 'Lawyer — clear wanted level', right: `${formatMoney(2000 * Math.max(1, g.wanted.level))}`, fn: () => { if (g.wanted.level && g.state.spend(2000 * g.wanted.level)) { g.wanted.setLevel(0); this.close(); g.hud.notify('Your lawyer made some calls.'); } } },
      { label: 'Armor delivery', right: '$500', fn: () => { if (g.state.spend(500)) { g.player.armor = 100; g.audio.sfx('cash'); this.close(); } } },
    ]);
    if (app === 'jobs') return this.screen('Jobs', [
      ['taxi', 'Taxi driver'], ['delivery', 'Pizza delivery'], ['vigilante', 'Vigilante'], ['paramedic', 'Paramedic'], ['lifeguard', 'Lifeguard'],
    ].map(([id, n]) => ({ label: n, right: `best L${g.state.data.jobs[id] || 0}`, fn: () => { this.close(); g.jobs.start(id, id === 'lifeguard' ? g.missions.poi('beachRental') : null); } })));
    if (app === 'races') return this.screen('Races', g.races.courses.map((c) => ({ label: c.name, right: g.state.data.best[c.id] ? `${g.state.data.best[c.id].toFixed(1)}s` : formatMoney(c.prize), fn: () => { this.close(); if (c.blip) { g.hud.setWaypoint(c.x, c.z); g.hud.notify(`GPS set to <b>${c.name}</b>.`); } else g.races.start(c.id, null); } })));
    if (app === 'props') return this.screen('Properties', g.world.P.pois.filter((p) => p.type === 'property').map((p) => ({ label: p.name, right: g.state.data.properties.includes(p.id) ? 'OWNED' : formatMoney(p.price), fn: () => { this.close(); g.hud.setWaypoint(p.x, p.z); } })));
    if (app === 'radio') return this.screen('Radio', [0, 1, 2, 3, 4].map((i) => ({ label: ['Radio Off', 'NEON 104.7', 'Radio Sol 98.1', 'The Block 101.3', 'Low Tide FM'][i], right: g.audio.station === i ? '▶' : '', fn: () => { g.audio.station = i; if (i) g.audio.lastStation = i; g.audio.nextStation(0); this.show('radio'); } })));
    if (app === 'cheats') {
      this.screen('Cheats', Object.entries(CHEATS).map(([code, [n]]) => ({ label: n, right: g.state.data.cheatsUnlocked ? code : '••••', fn: () => {} })));
      const inp = document.createElement('input'); inp.placeholder = 'Type a code + Enter'; inp.className = 'ph-input';
      this.el.querySelector('.ph-list').prepend(inp); inp.focus();
      inp.onkeydown = (e) => { if (e.key === 'Enter') { const c = CHEATS[inp.value.trim().toUpperCase()]; if (c) { const on = c[1](g); g.hud.notify(`Cheat: <b>${c[0]}</b> ${on === false ? 'off' : 'on'}`); g.state.data.stats.cheats = 1; this.close(); } else { inp.value = ''; g.audio.ui('error'); } } if (e.key === 'Escape') this.close(); };
    }
  }

  mechanic() {
    const g = this.game;
    if (!g.state.spend(150)) return;
    const car = g.startCar && !g.startCar.removed && !g.startCar.destroyed ? g.startCar : null;
    const p = g.player.pos, nr = g.nav.nearest(p.x, p.z, 120, (r) => r.type !== 'service');
    if (!nr) return;
    const lp = g.nav.lanePos(nr.r, 1, nr.s, nr.r.lanes - 1, {});
    if (car && car !== g.player.vehicle) { car.pos.set(lp.x, g.world.heightAt(lp.x, lp.z) + 0.6, lp.z); car.heading = Math.atan2(lp.tx, lp.tz); car.vel.set(0, 0, 0); car.health = 1000; car.damage = 0; }
    else if (!car) { g.startCar = g.vehicles.spawn('sports', lp.x, lp.z, Math.atan2(lp.tx, lp.tz), { color: 0xff3fa4, persistent: true, tag: 'player' }); g.startCar.persistent = true; }
    this.close(); g.hud.notify('Mechanic: your car is parked nearby.'); g.hud.setWaypoint(lp.x, lp.z);
  }
  cab() {
    const g = this.game, w = g.hud.waypoint;
    if (!w) { g.hud.notify('Set a waypoint on the map first (M).'); return; }
    if (g.wanted.level) { g.hud.notify('No cab will pick you up with the cops on you.'); return; }
    if (!g.state.spend(80)) return;
    this.close();
    g.hud.showBig('', 'Taking a cab…', '', 1.5);
    g.sky.hour = (g.sky.hour + 0.4) % 24;
    g.player.teleport(w.x, w.z); g.hud.setWaypoint(null);
    g.chunks._queue = [];
  }
}
