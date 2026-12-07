// In-game phone (T): contacts (story hint, mechanic, cab fast travel, lawyer, armor), side jobs,
// race GPS, properties, camera / photo mode, radio, the Cheats app and settings.
// The phone does not pause the game, but while it is open gameplay input is blocked (Input.blocked)
// and the mouse is free. Closing blurs any focused field so the keyboard returns to the game.
import { formatMoney } from '../core/math.js';
import { NAMES } from '../config/names.js';

const JOB_LIST = [['taxi', 'Taxi driver'], ['delivery', 'Pizza delivery'], ['vigilante', 'Vigilante'], ['paramedic', 'Paramedic'], ['lifeguard', 'Lifeguard']];

export class Phone {
  constructor(game) {
    this.game = game;
    this.el = game.menus.phone;
    this.el.inert = true; // nothing inside can hold focus while the phone is put away
    this.app = 'home';
  }
  get isOpen() { return this.el.classList.contains('on'); }

  open(app = 'home') {
    const g = this.game;
    this.el.classList.add('on'); this.el.inert = false;
    g.input.unlock(); g.audio.ui('select');
    this.show(app);
  }
  close(silent = false) {
    const g = this.game;
    if (this.el.contains(document.activeElement)) document.activeElement.blur();
    this.el.classList.remove('on'); this.el.inert = true;
    g.menus.relock();
    if (!silent) g.audio.ui('back');
  }
  update() {
    const g = this.game, I = g.input;
    if (!g.started) return;
    if (this.isOpen && (g.player.dead || g.menus.open || g.photo)) return this.close(true);
    if (I.ui('KeyT') && !g.menus.open && !g.menus.dialog.classList.contains('on') && !g.minigames.active && !g.player.dead && !g.debugMenu?.open && !g.photo) {
      if (this.isOpen) this.close(); else this.open();
    }
    // live clock in the status bar
    if (this.isOpen) { const c = this.el.querySelector('.ph-clock'); if (c) c.textContent = this.clock(); }
  }

  clock() { const h = Math.floor(this.game.sky.hour), m = Math.floor((this.game.sky.hour % 1) * 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
  toast(msg) { this.game.hud.notify(msg); this.game.audio.ui('error'); }
  // things that block starting a job / race from the phone
  busy() {
    const g = this.game;
    if (g.missions.active) return 'Finish your current mission first.';
    if (g.races.active) return 'You are in a race.';
    if (g.jobs.active) return 'Finish your current job first (J).';
    return null;
  }

  screen(title, rows, back = true, foot = 'T / Esc to close') {
    this.el.innerHTML = `<div class="ph"><div class="ph-bar"><span class="ph-clock">${this.clock()}</span><span>Tidal ▂▄▆</span></div>
      <div class="ph-title">${back ? '<button class="ph-back" title="Back">‹</button>' : ''}${title}</div><div class="ph-list"></div><div class="ph-foot">${foot}</div></div>`;
    const list = this.el.querySelector('.ph-list');
    for (const r of rows) {
      const b = document.createElement('button'); b.className = 'ph-item' + (r.icon ? ' app' : '') + (r.cls ? ' ' + r.cls : '');
      b.innerHTML = r.icon ? `<i style="background:${r.color || '#ff3fa4'}">${r.icon}</i><span>${r.label}</span>` : `<span>${r.label}${r.sub ? `<small>${r.sub}</small>` : ''}</span>${r.right != null ? `<b>${r.right}</b>` : ''}`;
      if (r.fn) b.onclick = () => { this.game.audio.ui('select'); r.fn(); };
      else b.disabled = true;
      list.appendChild(b);
    }
    if (rows.some((r) => r.icon)) list.classList.add('grid');
    this.el.querySelector('.ph-back')?.addEventListener('click', () => this.show('home'));
    return list;
  }

  show(app) {
    const g = this.game;
    this.app = app;
    if (app === 'home') return this.screen('Home', [
      { icon: '☎', label: 'Contacts', color: '#30c060', fn: () => this.show('contacts') },
      { icon: '✚', label: 'Jobs', color: '#ff8030', fn: () => this.show('jobs') },
      { icon: '⚑', label: 'Races', color: '#ff40a0', fn: () => this.show('races') },
      { icon: '⌂', label: 'Properties', color: '#40c080', fn: () => this.show('props') },
      { icon: '◉', label: 'Camera', color: '#8040ff', fn: () => { this.close(true); g.photoMode(true); } },
      { icon: '♫', label: 'Radio', color: '#30c0ff', fn: () => this.show('radio') },
      { icon: '⌨', label: 'Cheats', color: '#444', fn: () => this.show('cheats') },
      { icon: '⚙', label: 'Settings', color: '#888', fn: () => { this.close(true); g.menus.toggle('Settings'); } },
    ], false);
    if (app === 'contacts') return this.screen('Contacts', [
      { label: 'Mari Vega', sub: 'story', fn: () => this.callMari() },
      { label: 'Mechanic', sub: 'bring my car', right: '$150', fn: () => this.mechanic() },
      { label: 'Sunshine Cab', sub: 'ride to waypoint', right: '$80', fn: () => this.cab() },
      { label: 'Lawyer', sub: 'clear wanted level', right: g.wanted.level ? formatMoney(2000 * g.wanted.level) : '—', fn: () => this.lawyer() },
      { label: 'Armor delivery', sub: 'full body armor', right: '$500', fn: () => this.armor() },
    ]);
    if (app === 'jobs') return this.screen('Jobs', JOB_LIST.map(([id, n]) => ({ label: n, right: `best L${g.state.data.jobs[id] || 0}`, fn: () => {
      const b = this.busy(); if (b) return this.toast(b);
      this.close(true); g.jobs.start(id, id === 'lifeguard' ? g.missions.poi('beachRental') : null);
    } })));
    if (app === 'races') return this.screen('Races', g.races.courses.map((c) => ({ label: c.name, sub: c.blip ? 'GPS to start' : 'starts now', right: g.state.data.best[c.id] ? `${g.state.data.best[c.id].toFixed(1)}s` : formatMoney(c.prize), fn: () => {
      if (c.blip) { this.close(true); g.hud.setWaypoint(c.x, c.z); g.hud.notify(`GPS set to <b>${c.name}</b>.`); return; }
      const b = this.busy(); if (b) return this.toast(b);
      this.close(true); g.races.start(c.id, null);
    } })));
    if (app === 'props') return this.screen('Properties', g.world.P.pois.filter((p) => p.type === 'property').map((p) => ({ label: p.name, sub: p.kind === 'business' ? `business · ${formatMoney(p.income || 0)}/day` : 'safehouse', right: g.state.data.properties.includes(p.id) ? 'OWNED' : formatMoney(p.price), fn: () => { this.close(true); g.hud.setWaypoint(p.x, p.z); g.hud.notify(`GPS set to <b>${p.name}</b>.`); } })));
    if (app === 'radio') {
      const inCar = g.player.vehicle && (g.player.vehicle.type === 'car' || g.player.vehicle.type === 'boat');
      return this.screen('Radio', NAMES.radio.map((st, i) => ({ label: st.name, sub: st.genre, right: g.audio.station === i ? '▶' : '', fn: () => { g.audio.station = i; if (i) g.audio.lastStation = i; g.audio.nextStation(0); this.show('radio'); } })), true, inCar ? 'Q / E in a vehicle to switch' : 'Radio plays inside vehicles');
    }
    if (app === 'cheats') return this.cheatsApp();
  }

  // ---------- Cheats app ----------
  cheatsApp(msg = '') {
    const g = this.game, ch = g.cheats;
    const known = ch.known(), total = ch.list.length;
    const list = this.screen('Cheats', [], true, `${known.length}/${total} codes known · find shells, tags & finish missions`);
    const box = document.createElement('div'); box.className = 'ph-cheat';
    box.innerHTML = `<input class="ph-input" maxlength="14" placeholder="ENTER CODE" autocomplete="off" spellcheck="false">
      <div class="ph-msg">${msg}</div><div class="ph-keys"></div>`;
    list.appendChild(box);
    const inp = box.querySelector('input'), keys = box.querySelector('.ph-keys'), msgEl = box.querySelector('.ph-msg');
    const submit = () => {
      const v = inp.value.trim();
      if (!v) return;
      const c = ch.enter(v);
      if (c) { this.cheatsApp(`<span class="ok">✓ ${c.name}${ch.stateOf(c) === false ? ' — off' : ''}</span>`); }
      else { inp.value = ''; msgEl.innerHTML = '<span class="bad">Unknown code</span>'; g.audio.ui('error'); inp.focus(); }
    };
    // on-screen keypad (works with the mouse; the keyboard types straight into the field)
    for (const k of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').concat(['⌫', 'OK'])) {
      const b = document.createElement('button'); b.textContent = k; b.className = k.length > 1 ? 'wide' : '';
      b.onmousedown = (e) => e.preventDefault(); // keep focus in the field
      b.onclick = () => { if (k === '⌫') inp.value = inp.value.slice(0, -1); else if (k === 'OK') submit(); else inp.value += k; g.audio.ui('move'); };
      keys.appendChild(b);
    }
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
    });
    // known codes: tap to use
    const h = document.createElement('div'); h.className = 'ph-sub'; h.textContent = known.length ? 'Known codes · tap to use' : 'No codes known yet'; list.appendChild(h);
    for (const c of ch.list) {
      const isKnown = ch.isKnown(c.code), st = ch.stateOf(c);
      const b = document.createElement('button'); b.className = 'ph-item code' + (isKnown ? '' : ' locked') + (st ? ' active' : '');
      b.innerHTML = `<span>${isKnown ? c.name : '???'}<small>${isKnown ? c.desc : 'Locked'}</small></span><b>${isKnown ? c.code : '••••'}${st ? ' ●' : ''}</b>`;
      if (isKnown) b.onclick = () => { const on = ch.activate(c); this.cheatsApp(`<span class="ok">✓ ${c.name}${on === false ? ' — off' : ''}</span>`); };
      else b.disabled = true;
      list.appendChild(b);
    }
    requestAnimationFrame(() => { if (this.isOpen && this.app === 'cheats') inp.focus(); });
  }

  // ---------- contacts ----------
  callMari() {
    const g = this.game, m = g.missions.next; this.close(true);
    if (g.missions.active) g.hud.showSubtitle(`<b>Mari:</b> Focus, ${NAMES.protagonist.split(' ')[0]}. Finish the job first.`, 4);
    else if (m) { g.hud.setWaypoint(m.x, m.z); g.hud.showSubtitle(`<b>Mari:</b> ${m.giver === 'Mari' ? 'Come see me.' : `Go see ${m.giver}.`} I marked it on your GPS.`, 5); }
    else g.hud.showSubtitle(`<b>Mari:</b> Enjoy the view from the top, ${NAMES.protagonist.split(' ')[0]}.`, 4);
  }
  lawyer() {
    const g = this.game, cost = 2000 * g.wanted.level;
    if (!g.wanted.level) return this.toast('<b>Lawyer:</b> You\'re clean. Call me when you\'re not.');
    if (!g.state.spend(cost)) return this.toast(`<b>Lawyer:</b> My fee is ${formatMoney(cost)}. Come back with the money.`);
    g.wanted.setLevel(0); this.close(true); g.audio.sfx('cash'); g.hud.notify('Your lawyer made some calls.');
  }
  armor() {
    const g = this.game;
    if (g.player.armor >= 100) return this.toast('You already have full armor.');
    if (!g.state.spend(500)) return this.toast('Armor costs $500. Not enough money.');
    g.player.armor = 100; g.audio.sfx('cash'); this.close(true); g.hud.notify('Armor delivered.');
  }
  mechanic() {
    const g = this.game, P = g.player;
    const car = g.startCar && !g.startCar.removed && !g.startCar.destroyed ? g.startCar : null;
    if (car && car === P.vehicle) return this.toast('<b>Mechanic:</b> You\'re sitting in it!');
    if (P.vehicle) return this.toast('<b>Mechanic:</b> Get out of that thing first.');
    const p = P.pos, nr = g.nav.nearest(p.x, p.z, 120, (r) => r.type !== 'service');
    if (!nr) return this.toast('<b>Mechanic:</b> Can\'t find a road near you. Get to a street.');
    if (!g.state.spend(150)) return this.toast('<b>Mechanic:</b> That\'s $150. Not enough money.');
    const lp = g.nav.lanePos(nr.r, 1, nr.s, nr.r.lanes - 1, {});
    if (car) { car.pos.set(lp.x, g.world.heightAt(lp.x, lp.z) + 0.6, lp.z); car.heading = Math.atan2(lp.tx, lp.tz); car.vel.set(0, 0, 0); car.vy = 0; car.health = 1000; car.damage = 0; car.onFire = 0; }
    else { g.startCar = g.vehicles.spawn('sports', lp.x, lp.z, Math.atan2(lp.tx, lp.tz), { color: 0xff3fa4, persistent: true, tag: 'player' }); g.startCar.persistent = true; }
    this.close(true); g.audio.sfx('cash'); g.hud.notify('Mechanic: your car is parked nearby.'); g.hud.setWaypoint(lp.x, lp.z);
  }
  cab() {
    const g = this.game, w = g.hud.waypoint;
    if (!w) return this.toast('Set a waypoint on the map first (M).');
    if (g.wanted.level) return this.toast('No cab will pick you up with the cops on you.');
    if (g.missions.active || g.races.active) return this.toast('Not now. You\'re busy.');
    if (g.player.vehicle && g.player.vehicle.type !== 'car') return this.toast('Cabs don\'t pick up from boats or aircraft.');
    if (!g.state.spend(80)) return this.toast('The ride is $80. Not enough money.');
    this.close(true);
    g.hud.showBig('', 'Taking a cab…', '', 1.5);
    g.sky.hour = (g.sky.hour + 0.4) % 24;
    g.player.teleport(w.x, w.z); g.hud.setWaypoint(null);
    g.chunks._queue = [];
    g.audio.sfx('cash');
  }
}
