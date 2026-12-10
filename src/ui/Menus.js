// Pause menu (map with waypoints, stats, settings, controls, save/load), shop dialogs and phone.
import { MODEL_CREDITS } from '../world/models/manifest.js';
import { WORLD } from '../world/gen/layout.js';
import { BLIPS, MAP_SCALE } from './MapImage.js';
import { QUALITY_PRESETS } from '../config/quality.js';
import { formatMoney, clamp } from '../core/math.js';
import { NAMES } from '../config/names.js';

const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; parent?.appendChild(e); return e; };

export const CONTROLS = [
  ['On foot', [['WASD', 'Move'], ['Shift', 'Sprint'], ['Space', 'Jump'], ['Alt', 'Walk'], ['F', 'Enter / exit vehicle'], ['E', 'Interact'], ['Mouse', 'Look'], ['RMB', 'Aim'], ['LMB', 'Shoot / punch'], ['R', 'Reload'], ['1-6 / Wheel', 'Switch weapon'], ['V', 'Camera mode']]],
  ['Car / boat', [['W / S', 'Throttle / brake & reverse'], ['A / D', 'Steer'], ['Space', 'Handbrake'], ['H', 'Horn / siren'], ['Q / E', 'Radio station'], ['F', 'Exit']]],
  ['Helicopter', [['W / S', 'Pitch forward / back'], ['A / D', 'Roll'], ['Q / E', 'Yaw'], ['Space / Ctrl', 'Up / down']]],
  ['Plane', [['W / S', 'Throttle up / down'], ['↑ / ↓', 'Pitch'], ['A / D', 'Roll'], ['Q / E', 'Rudder']]],
  ['General', [['M', 'Map'], ['Esc / P', 'Pause'], ['T', 'Phone'], ['J', 'Start / quit a side job (in a taxi, cruiser, ambulance or van)'], ['F1 or `', 'Debug menu'], ['F3', 'Performance overlay'], ['F9', 'Free camera'], ['Gamepad', 'Supported (standard layout)']]],
];

export class Menus {
  constructor(game) {
    this.game = game;
    const root = document.getElementById('ui');
    this.root = el('div', 'menu', root);
    this.root.innerHTML = `
      <div class="menu-head"><div class="logo-sm">PARADISE <span>LOST</span></div><nav></nav></div>
      <div class="menu-body"></div>`;
    this.nav = this.root.querySelector('nav');
    this.body = this.root.querySelector('.menu-body');
    this.tabs = ['Map', 'Brief', 'Stats', 'Settings', 'Controls', 'Credits', 'Game'];
    this.tabs.forEach((t) => { const b = el('button', '', this.nav, t); b.onclick = () => this.show(t); });
    this.open = false;
    this.mapView = { x: 0, z: 0, zoom: 0.5 };
    this.dialog = el('div', 'dialog', root);
    this.phone = el('div', 'phone', root);
  }

  // a UI panel that owns the mouse and keyboard is open (gameplay input is blocked)
  get panelOpen() { return this.open || this.dialog.classList.contains('on') || this.phone.classList.contains('on') || !!this.game.debugMenu?.open; }
  get blocking() { return this.panelOpen || !!this.game.minigames?.active; }

  // re-capture the mouse after a panel closes, unless another panel is (or is about to be) open.
  // Deferred a frame so "close A, open B" in one handler never locks the pointer over B.
  relock() {
    clearTimeout(this._relockT);
    this._relockT = setTimeout(() => {
      const g = this.game;
      if (g.started && !this.panelOpen && !g.minigames?.active && !g.player?.dead) g.input.lock();
    }, 30);
  }

  toggle(tab = 'Map') {
    if (this.open) return this.close();
    this.open = true; this.game.paused = true;
    this.root.classList.add('on');
    this.game.input.unlock();
    const p = this.game.player.pos; this.mapView = { x: p.x, z: p.z, zoom: 0.55 };
    this.show(tab);
    this.game.audio?.duck(true);
  }
  close() {
    this.open = false; this.game.paused = !!this.game.debugMenu?.pausing; this.root.classList.remove('on');
    this.relock(); this.game.audio?.duck(false);
  }

  show(tab) {
    this.tab = tab;
    [...this.nav.children].forEach((b) => b.classList.toggle('on', b.textContent === tab));
    this.body.innerHTML = '';
    this[`tab${tab}`]?.();
  }

  tabMap() {
    const g = this.game;
    const wrap = el('div', 'map-wrap', this.body);
    const cv = el('canvas', 'map-cv', wrap);
    const legend = el('div', 'map-legend', wrap);
    const types = [['mission', 'Story mission'], ['job', 'Side job'], ['race', 'Race'], ['activity', 'Activity'], ['store', 'Store'], ['clothes', 'Clothing'], ['customs', 'Customs'], ['guns', 'Ammu'], ['hospital', 'Hospital'], ['police', 'Police'], ['gas', 'Gas'], ['marina', 'Marina'], ['beachRental', 'Rentals'], ['heliport', 'Heliport'], ['airport', 'Airport'], ['property', 'Property for sale'], ['safehouse', 'Your property']];
    legend.innerHTML = '<h3>Legend</h3>' + types.map(([t, n]) => `<div><i style="color:${BLIPS[t].c}">${BLIPS[t].g}</i>${n}</div>`).join('') + '<p class="hint">Click: set waypoint · Right-click: clear · Wheel: zoom · Drag: pan · Shift+click: teleport (debug)</p>';
    const resize = () => { cv.width = wrap.clientWidth - 230; cv.height = wrap.clientHeight; draw(); };
    const W2S = (x, z) => { const v = this.mapView; return [cv.width / 2 + (x - v.x) * MAP_SCALE * v.zoom * 4, cv.height / 2 + (z - v.z) * MAP_SCALE * v.zoom * 4]; };
    const S2W = (sx, sy) => { const v = this.mapView; return [v.x + (sx - cv.width / 2) / (MAP_SCALE * v.zoom * 4), v.z + (sy - cv.height / 2) / (MAP_SCALE * v.zoom * 4)]; };
    const draw = () => {
      const ctx = cv.getContext('2d'), v = this.mapView, img = g.hud.map;
      ctx.fillStyle = '#123e52'; ctx.fillRect(0, 0, cv.width, cv.height);
      const [x0, y0] = W2S(WORLD.minX, WORLD.minZ);
      const s = v.zoom * 4;
      ctx.imageSmoothingEnabled = s < 2;
      ctx.drawImage(img.canvas, x0, y0, img.W * s, img.H * s);
      // district labels
      ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.75)';
      const seen = new Set();
      for (const d of g.world.labels || []) { const [a, b] = W2S(d.x, d.z); if (!seen.has(d.name)) { seen.add(d.name); ctx.fillText(d.name.toUpperCase(), a, b); } }
      if (g.hud.route) {
        ctx.strokeStyle = '#ff40c0'; ctx.lineWidth = 3; ctx.beginPath();
        g.hud.route.forEach(([x, z], i) => { const [a, b] = W2S(x, z); if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b); }); ctx.stroke();
      }
      const blip = (x, z, type, label) => {
        const [a, b] = W2S(x, z); const bl = BLIPS[type] || BLIPS.activity;
        ctx.fillStyle = 'rgba(10,8,20,0.85)'; ctx.beginPath(); ctx.arc(a, b, 9, 0, 7); ctx.fill();
        ctx.fillStyle = bl.c; ctx.font = 'bold 12px sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText(bl.g, a, b + 1);
        if (label && v.zoom > 0.9) { ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.fillText(label, a, b + 16); }
      };
      for (const poi of g.world.P.pois) {
        if (poi.type === 'court') continue;
        const owned = poi.type === 'property' && g.state.data.properties.includes(poi.id);
        blip(poi.x, poi.z, owned ? 'safehouse' : poi.type, poi.name);
      }
      for (const b of g.hud.blips) blip(b.x, b.z, b.type, b.label);
      if (g.hud.showCollectibles) { // debug: every uncollected shell and tag
        const f = g.state.data.found;
        for (const s of g.world.P.shells) if (!f.shells.includes(s.id)) { const [a, b] = W2S(s.x, s.z); ctx.fillStyle = '#ff9ad0'; ctx.fillRect(a - 3, b - 3, 6, 6); }
        for (const t of g.world.P.tags) if (!f.tags.includes(t.id)) { const [a, b] = W2S(t.x, t.z); ctx.fillStyle = '#40ff90'; ctx.fillRect(a - 3, b - 3, 6, 6); }
      }
      if (g.hud.missionBlip) blip(g.hud.missionBlip.x, g.hud.missionBlip.z, 'mission', g.hud.missionBlip.label);
      if (g.hud.waypoint) blip(g.hud.waypoint.x, g.hud.waypoint.z, 'waypoint');
      const p = g.player.pos; const [px, py] = W2S(p.x, p.z);
      ctx.save(); ctx.translate(px, py); ctx.rotate(Math.PI - (g.player.vehicle?.heading ?? g.player.heading));
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    };
    let drag = null;
    cv.onmousedown = (e) => { drag = { x: e.clientX, y: e.clientY, moved: false, vx: this.mapView.x, vz: this.mapView.z }; };
    cv.onmousemove = (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true; this.mapView.x = drag.vx - dx / (MAP_SCALE * this.mapView.zoom * 4); this.mapView.z = drag.vz - dy / (MAP_SCALE * this.mapView.zoom * 4); draw(); };
    cv.onmouseup = (e) => {
      if (drag && !drag.moved) {
        const r = cv.getBoundingClientRect();
        if (e.button === 2) g.hud.setWaypoint(null);
        else if (e.shiftKey) { const [x, z] = S2W(e.clientX - r.left, e.clientY - r.top); g.debugTeleport?.(x, z); g.audio?.ui('select'); }
        else { const [x, z] = S2W(e.clientX - r.left, e.clientY - r.top); g.hud.setWaypoint(x, z); g.audio?.ui('select'); }
        draw();
      }
      drag = null;
    };
    cv.onwheel = (e) => { e.preventDefault(); this.mapView.zoom = clamp(this.mapView.zoom * (e.deltaY > 0 ? 0.85 : 1.18), 0.15, 4); draw(); };
    requestAnimationFrame(resize);
  }

  tabBrief() {
    const g = this.game, m = g.missions;
    const box = el('div', 'panel', this.body);
    box.innerHTML = `<h2>${NAMES.protagonist}</h2>
      <p class="muted">Two years out of prison, ${NAMES.protagonist.split(' ')[0]} is back in ${NAMES.city} with nothing but a pink convertible and a debt to the wrong people. The city is bright, loud and for sale. Time to take a piece of it.</p>
      <h3>Story</h3>${m ? m.briefHTML() : ''}
      <h3>Things to do</h3>
      <ul class="todo">
        <li><b>Side jobs</b> — steal a taxi, police cruiser or ambulance and press <kbd>J</kbd> to start Taxi, Vigilante or Paramedic. Delivery jobs at Palmo Pizza.</li>
        <li><b>Races</b> — street, boat, jet ski and air races start from the pink flags on the map.</li>
        <li><b>Activities</b> — basketball at any court, fishing at piers, arcade cabinets, darts at bars, lifeguard duty at the beach towers.</li>
        <li><b>Collectibles</b> — 40 seashells hidden around the beaches and Keys, 30 graffiti tags in the city, and unique stunt jumps.</li>
        <li><b>Business</b> — rob stores (aim at the clerk), buy properties for income, customise cars, buy clothes and weapons.</li>
        <li><b>Water & air</b> — rent jet skis and kayaks, take boats from marinas, fly helicopters and the floatplane.</li>
      </ul>`;
  }

  tabStats() {
    const s = this.game.state.data, st = s.stats;
    const box = el('div', 'panel', this.body);
    const rows = [['Money', formatMoney(s.money)], ['Total earned', formatMoney(st.money)], ['Story missions', `${s.missions.done.length}`], ['Properties owned', s.properties.length], ['Seashells', `${s.found.shells.length} / 40`], ['Graffiti tags', `${s.found.tags.length} / 30`], ['Stunt jumps', `${s.found.jumps.length}`], ['Top speed', `${Math.round(st.maxSpeed)} km/h`], ['Distance travelled', `${(st.distance / 1000).toFixed(1)} km`], ['Times wanted', st.wanted], ['Takedowns', st.kills], ['Fish caught', st.fish], ['Hoops scored', st.hoops], ['Wasted', st.deaths || 0], ['Cheats used', st.cheats || 0], ['Taxi fares', s.jobs.taxi], ['Deliveries', s.jobs.delivery], ['Vigilante', s.jobs.vigilante], ['Paramedic', s.jobs.paramedic], ['Time played', `${Math.floor(st.timePlayed / 60)} min`]];
    box.innerHTML = '<h2>Stats</h2><table class="stats">' + rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('') + '</table>';
  }

  tabSettings() {
    const g = this.game;
    const box = el('div', 'panel', this.body);
    box.innerHTML = '<h2>Settings</h2>';
    const row = (label, ctrl) => { const r = el('div', 'set-row', box, `<label>${label}</label>`); r.appendChild(ctrl); };
    const sel = el('select');
    for (const [k, q] of Object.entries(QUALITY_PRESETS)) { const o = el('option', '', sel, q.label); o.value = k; if (k === g.qualityKey) o.selected = true; }
    sel.onchange = () => g.setQuality(sel.value);
    row('Graphics quality', sel);
    const range = (val, min, max, step, fn) => { const r = el('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = val; r.oninput = () => fn(Number(r.value)); return r; };
    row('Mouse sensitivity', range(g.cameraRig.sens, 0.2, 3, 0.05, (v) => { g.cameraRig.sens = v; localStorage.setItem('pl.sens', v); }));
    const inv = el('input'); inv.type = 'checkbox'; inv.checked = g.cameraRig.invertY; inv.onchange = () => { g.cameraRig.invertY = inv.checked; localStorage.setItem('pl.invY', inv.checked ? '1' : '0'); };
    row('Invert Y', inv);
    row('Master volume', range(g.audio?.master ?? 0.8, 0, 1, 0.01, (v) => g.audio?.setVolume('master', v)));
    row('Radio volume', range(g.audio?.radioVol ?? 0.6, 0, 1, 0.01, (v) => g.audio?.setVolume('radio', v)));
    row('Effects volume', range(g.audio?.sfxVol ?? 0.9, 0, 1, 0.01, (v) => g.audio?.setVolume('sfx', v)));
    row('Time of day speed', range(g.sky.timeScale, 0, 10, 0.5, (v) => { g.sky.timeScale = v; }));
    const tod = range(g.sky.hour, 0, 23.9, 0.1, (v) => { g.sky.hour = v; });
    row('Time of day', tod);
    const wsel = el('select');
    for (const w of ['clear', 'cloudy', 'rain', 'storm']) { const o = el('option', '', wsel, w); o.value = w; if (g.weather?.type === w) o.selected = true; }
    wsel.onchange = () => g.weather?.set(wsel.value);
    row('Weather', wsel);
    const tr = range(g.traffic.density, 0, 2, 0.1, (v) => { g.traffic.density = v; g.peds.density = v; });
    row('Traffic & crowd density', tr);
  }

  tabControls() {
    const box = el('div', 'panel controls', this.body);
    box.innerHTML = '<h2>Controls</h2>' + CONTROLS.map(([h, rows]) => `<div class="ctl"><h3>${h}</h3>${rows.map(([k, d]) => `<div><kbd>${k}</kbd><span>${d}</span></div>`).join('')}</div>`).join('');
  }

  tabCredits() {
    const box = el('div', 'panel controls credits', this.body);
    const link = (u) => (u ? ` <a href="${u}" target="_blank" rel="noopener">source</a>` : '');
    box.innerHTML = '<h2>Credits</h2><p>PARADISE LOST: an original game. The world, vehicles, people, music and effects are generated in code.</p>'
      + '<h3>Surface materials</h3><p>Photo-scanned PBR materials (stucco, concrete, brick, terrazzo, metal, roof tiles, asphalt, pavement, grass, sand, wood) from <a href="https://polyhaven.com" target="_blank" rel="noopener">Poly Haven</a>, CC0 public domain. Ambient occlusion: N8AO by N8python (ISC).</p>'
      + '<h3>Building models</h3><p>Used under Creative Commons Attribution 4.0 (CC-BY-4.0), optimized and re-scaled for the game.</p>'
      + MODEL_CREDITS.map((c) => `<div class="cr"><b>${c.title}</b> by ${c.author.replace(/\s*\(.*\)$/, '')}${link(c.source)}</div>`).join('');
  }

  tabGame() {
    const g = this.game;
    const box = el('div', 'panel', this.body);
    box.innerHTML = '<h2>Game</h2>';
    const btn = (t, fn) => { const b = el('button', 'big-btn', box, t); b.onclick = fn; };
    btn('Resume', () => this.close());
    btn('Save game', () => { g.state.save(g); g.hud.notify('Game saved.'); this.show('Game'); });
    btn('Load last save', () => { if (g.loadSave()) { this.close(); g.hud.notify('Save loaded.'); } });
    btn('New game (erase save)', () => { if (confirm('Erase your save and start over?')) { g.state.wipe(); location.reload(); } });
    el('p', 'muted', box, `${NAMES.game} — an original open-world game set in the fictional state of ${NAMES.state}. Everything you see and hear is generated in code at load time.`);
  }

  // ---------- generic dialog (shops etc) ----------
  openDialog(title, items, onPick, opts = {}) {
    const d = this.dialog;
    d.innerHTML = `<div class="dlg"><h2>${title}</h2>${opts.sub ? `<p class="muted">${opts.sub}</p>` : ''}<div class="items"></div><button class="close">Close (Esc)</button></div>`;
    const list = d.querySelector('.items');
    for (const it of items) {
      const b = el('button', 'item' + (it.disabled ? ' disabled' : ''), list, `<span>${it.label}</span><b>${it.price != null ? (it.price === 0 ? 'Owned' : formatMoney(it.price)) : it.right || ''}</b>`);
      if (it.color) b.style.borderLeft = `6px solid ${it.color}`;
      b.onclick = () => { if (!it.disabled) { const keep = onPick(it); if (!keep) this.closeDialog(); else this.openDialog(title, typeof keep === 'object' ? keep : items, onPick, opts); } };
    }
    d.querySelector('.close').onclick = () => this.closeDialog();
    d.classList.add('on');
    document.activeElement?.blur?.();
    this.game.input.unlock();
    this.game.paused = !!opts.pause;
  }
  closeDialog() { this.dialog.classList.remove('on'); this.game.paused = !!this.game.debugMenu?.pausing; this.relock(); }

  update() {
    const g = this.game, I = g.input;
    if (!g.started) return;
    if (I.ui('F3')) g.hud.showDebug = !g.hud.showDebug;
    if (g.debugMenu?.open) return; // the debug menu handles its own keys
    if (I.ui('Escape') || I.ui('KeyP')) {
      if (this.dialog.classList.contains('on')) this.closeDialog();
      else if (this.phone.classList.contains('on')) g.phone?.close();
      else if (!g.photo) this.toggle('Game');
    }
    if (I.ui('KeyM') && !this.dialog.classList.contains('on') && !this.phone.classList.contains('on') && !g.photo) { if (this.open && this.tab === 'Map') this.close(); else if (!this.open) this.toggle('Map'); else this.show('Map'); }
  }
}
