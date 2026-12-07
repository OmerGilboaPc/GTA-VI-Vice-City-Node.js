// HUD: minimap with blips & GPS, health/armor, money, wanted stars, weapon, speedometer,
// notifications, help prompts, mission text and big screen messages.
import { buildMapImage, BLIPS, MAP_SCALE } from './MapImage.js';
import { WORLD } from '../world/gen/layout.js';
import { formatMoney, clamp } from '../core/math.js';

const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; parent?.appendChild(e); return e; };

export class HUD {
  constructor(game) {
    this.game = game;
    const root = document.getElementById('ui');
    this.root = root;
    this.map = buildMapImage(game.world);
    // minimap
    this.mm = el('div', 'hud-minimap', root);
    this.mmCanvas = el('canvas', '', this.mm); this.mmCanvas.width = 300; this.mmCanvas.height = 200;
    this.bars = el('div', 'hud-bars', this.mm, '<div class="bar hp"><i></i></div><div class="bar ar"><i></i></div><div class="bar sp"><i></i></div>');
    this.hp = this.bars.querySelector('.hp i'); this.ar = this.bars.querySelector('.ar i'); this.sp = this.bars.querySelector('.sp i');
    this.zone = el('div', 'hud-zone', root);
    // top right
    this.tr = el('div', 'hud-tr', root);
    this.clock = el('div', 'hud-clock', this.tr);
    this.weapon = el('div', 'hud-weapon', this.tr);
    this.money = el('div', 'hud-money', this.tr);
    this.stars = el('div', 'hud-stars', this.tr);
    for (let i = 0; i < 5; i++) el('span', 'star', this.stars, '★');
    // speedometer
    this.speedo = el('div', 'hud-speedo', root, '<b>0</b><small>KM/H</small><div class="veh"></div>');
    // notifications & prompts
    this.help = el('div', 'hud-help', root);
    this.prompt = el('div', 'hud-prompt', root);
    this.subtitle = el('div', 'hud-subtitle', root);
    this.objective = el('div', 'hud-objective', root);
    this.timer = el('div', 'hud-timer', root);
    this.big = el('div', 'hud-big', root);
    this.feed = el('div', 'hud-feed', root);
    this.radio = el('div', 'hud-radio', root);
    this.crosshair = el('div', 'hud-crosshair', root);
    this.dbg = el('div', 'hud-debug', root);
    this._helpT = 0; this._subT = 0; this._bigT = 0; this._radioT = 0;
    this.route = null; this.waypoint = null; this.missionBlip = null;
    this.blips = []; // {x,z,type,label,flash}
    this.showDebug = false;
    this.lastMoney = null;
  }

  notify(html, ms = 4000) {
    const n = el('div', 'feed-item', this.feed, html);
    setTimeout(() => n.classList.add('out'), ms);
    setTimeout(() => n.remove(), ms + 600);
    while (this.feed.children.length > 4) this.feed.firstChild.remove();
  }
  showHelp(html, sec = 6) { this.help.innerHTML = html; this.help.classList.add('on'); this._helpT = sec; }
  showSubtitle(html, sec = 4) { this.subtitle.innerHTML = html; this.subtitle.classList.add('on'); this._subT = sec; }
  showBig(title, sub = '', cls = '', sec = 4) { this.big.innerHTML = `<h1 class="${cls}">${title}</h1>${sub ? `<p>${sub}</p>` : ''}`; this.big.classList.add('on'); this._bigT = sec; }
  setPrompt(html) { if (this._prompt !== html) { this._prompt = html; this.prompt.innerHTML = html || ''; this.prompt.classList.toggle('on', !!html); } }
  setObjective(html) { this.objective.innerHTML = html || ''; this.objective.classList.toggle('on', !!html); }
  setTimer(text) { this.timer.textContent = text || ''; this.timer.classList.toggle('on', !!text); }
  showRadio(name, sub) { this.radio.innerHTML = `<b>${name}</b>${sub ? `<small>${sub}</small>` : ''}`; this.radio.classList.add('on'); this._radioT = 3; }

  setWaypoint(x, z) {
    this.waypoint = x == null ? null : { x, z };
    this.updateRoute(true);
  }
  // GPS route over the road graph to the waypoint or mission target
  updateRoute(force = false) {
    const g = this.game;
    const tgt = this.missionBlip?.gps ? this.missionBlip : this.waypoint;
    if (!tgt) { this.route = null; return; }
    this._routeT = (this._routeT || 0) - 1;
    if (!force && this._routeT > 0) return;
    this._routeT = 90;
    const p = g.cameraRig.focus;
    const a = g.nav.nearestNode(p.x, p.z), b = g.nav.nearestNode(tgt.x, tgt.z);
    const path = g.nav.path(a, b);
    if (!path) { this.route = null; return; }
    const pts = [[p.x, p.z]];
    for (let i = 0; i < path.length; i++) {
      const n = g.nav.nodes[path[i]];
      if (i > 0) { // follow the road polyline between nodes
        const prev = path[i - 1];
        const rid = g.nav.nodes[prev].edges.find((e) => { const r = g.nav.roads[e]; return (r.a === prev && r.b === path[i]) || (r.b === prev && r.a === path[i]); });
        const r = g.nav.roads[rid];
        if (r) { const P = r.pts, n3 = P.length / 3; const fwd = r.a === prev; for (let k = 1; k < n3 - 1; k++) { const j = fwd ? k : n3 - 1 - k; pts.push([P[j * 3], P[j * 3 + 2]]); } }
      }
      pts.push([n.x, n.z]);
    }
    pts.push([tgt.x, tgt.z]);
    this.route = pts;
  }

  update(dt) {
    const g = this.game, st = g.state.data, p = g.player;
    // timers
    if (this._helpT > 0 && (this._helpT -= dt) <= 0) this.help.classList.remove('on');
    if (this._subT > 0 && (this._subT -= dt) <= 0) this.subtitle.classList.remove('on');
    if (this._bigT > 0 && (this._bigT -= dt) <= 0) this.big.classList.remove('on');
    if (this._radioT > 0 && (this._radioT -= dt) <= 0) this.radio.classList.remove('on');
    // clock
    const h = g.sky.hour, hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
    this.clock.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    if (this.lastMoney !== st.money) {
      if (this.lastMoney != null && st.money !== this.lastMoney) {
        const d = st.money - this.lastMoney;
        const fl = el('div', 'money-delta ' + (d > 0 ? 'pos' : 'neg'), this.tr, (d > 0 ? '+' : '-') + formatMoney(Math.abs(d)));
        setTimeout(() => fl.remove(), 2000);
      }
      this.lastMoney = st.money; this.money.textContent = formatMoney(st.money);
    }
    const wp = g.combat?.current;
    this.weapon.innerHTML = wp && wp.id !== 'fist' ? `<b>${wp.name}</b> <span>${wp.clip}/${st.weapons[wp.id]?.ammo === Infinity ? '∞' : st.weapons[wp.id]?.ammo ?? 0}</span>` : '<b>Fists</b>';
    // wanted stars
    const lvl = g.wanted?.level || 0, flash = g.wanted?.searching && Math.floor(g.time * 3) % 2;
    [...this.stars.children].forEach((s, i) => { s.classList.toggle('on', i < lvl); s.classList.toggle('flash', i < lvl && !!flash); });
    this.stars.classList.toggle('show', lvl > 0 || (g.wanted?.coolT || 0) > 0);
    // bars
    this.hp.style.width = `${clamp(p.health / p.maxHealth, 0, 1) * 100}%`;
    this.ar.style.width = `${clamp(p.armor / 100, 0, 1) * 100}%`;
    this.sp.style.width = `${clamp(p.vehicle ? (p.vehicle.health / 1000) : p.stamina, 0, 1) * 100}%`;
    this.sp.parentElement.classList.toggle('veh', !!p.vehicle);
    // speedometer
    const v = p.vehicle;
    this.speedo.classList.toggle('on', !!v);
    if (v) {
      const kmh = Math.round(v.type === 'plane' ? (v.airspeed || 0) * 3.6 : v.speed * 3.6);
      this.speedo.firstChild.textContent = kmh;
      const alt = v.type === 'heli' || v.type === 'plane' ? ` · ALT ${Math.round(v.pos.y)}m` : '';
      this.speedo.querySelector('.veh').textContent = v.spec.name + alt;
      st.stats.maxSpeed = Math.max(st.stats.maxSpeed, kmh);
    }
    // zone name
    const zn = g.world.districtName(p.pos.x, p.pos.z);
    if (zn !== this._zone) { this._zone = zn; this.zone.textContent = zn; this.zone.classList.remove('flash'); void this.zone.offsetWidth; this.zone.classList.add('flash'); }
    this.crosshair.classList.toggle('on', !!g.combat?.aiming);
    this.updateRoute();
    this.drawMinimap();
    if (this.showDebug) {
      const r = g.gfx.renderer.info.render, c = g.chunks.stats;
      this.dbg.textContent = `FPS ${g.fps.toFixed(0)} · ${(g.frameMs || 0).toFixed(1)}ms · scale ${g.gfx.scale.toFixed(2)} · calls ${r.calls} · tris ${(r.triangles / 1e6).toFixed(2)}M\nchunks far ${c.far} near ${c.near} veg ${c.veg} pending ${c.pending} · cars ${g.traffic.cars.length} peds ${g.peds.list.length} veh ${g.vehicles.list.length}\npos ${p.pos.x.toFixed(0)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(0)} · ${g.world.zoneKey(p.pos.x, p.pos.z)}`;
    }
    this.dbg.classList.toggle('on', this.showDebug);
  }

  drawMinimap() {
    const g = this.game, cv = this.mmCanvas, ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    const p = g.cameraRig.focus;
    const v = g.player.vehicle;
    const speed = v ? v.speed : 0;
    const zoom = clamp(1.6 - speed * 0.012, 0.55, 1.6) * (v?.type === 'plane' || v?.type === 'heli' ? 0.45 : 1); // map px per image px
    const rot = g.cameraRig.yaw; // map rotates with camera (north-up is optional)
    ctx.save();
    ctx.fillStyle = '#1a5a74'; ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H * 0.62);
    ctx.rotate(rot);
    ctx.scale(zoom, zoom);
    const mx = (p.x - WORLD.minX) * MAP_SCALE, mz = (p.z - WORLD.minZ) * MAP_SCALE;
    ctx.translate(-mx, -mz);
    const R = Math.hypot(W, H) / zoom;
    ctx.drawImage(this.map.canvas, mx - R, mz - R, R * 2, R * 2, mx - R, mz - R, R * 2, R * 2);
    const T = (x, z) => [(x - WORLD.minX) * MAP_SCALE, (z - WORLD.minZ) * MAP_SCALE];
    // GPS route
    if (this.route) {
      ctx.strokeStyle = this.missionBlip?.gps ? '#ffd23a' : '#ff40c0'; ctx.lineWidth = 4 / zoom; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); this.route.forEach(([x, z], i) => { const [a, b] = T(x, z); if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b); }); ctx.stroke();
    }
    ctx.restore();
    // blips (drawn unrotated, positioned rotated; clamped to edge)
    const place = (x, z) => {
      const dx = (x - p.x) * MAP_SCALE * zoom, dz = (z - p.z) * MAP_SCALE * zoom;
      const c = Math.cos(rot), s = Math.sin(rot);
      return [W / 2 + dx * c - dz * s, H * 0.62 + dx * s + dz * c];
    };
    const drawBlip = (x, z, type, edge = false, size = 15) => {
      let [bx, by] = place(x, z);
      const inside = bx > 8 && bx < W - 8 && by > 8 && by < H - 8;
      if (!inside && !edge) return;
      bx = clamp(bx, 9, W - 9); by = clamp(by, 9, H - 9);
      const b = BLIPS[type] || BLIPS.activity;
      ctx.fillStyle = 'rgba(10,8,20,0.85)'; ctx.beginPath(); ctx.arc(bx, by, size / 2 + 1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = b.c; ctx.font = `bold ${size - 4}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.g, bx, by + 1);
    };
    for (const poi of g.world.P.pois) {
      if (poi.type === 'property' && g.state.data.properties.includes(poi.id)) { drawBlip(poi.x, poi.z, 'safehouse'); continue; }
      if (poi.type === 'court' || poi.type === 'property') continue;
      drawBlip(poi.x, poi.z, poi.type);
    }
    for (const b of this.blips) drawBlip(b.x, b.z, b.type, b.edge);
    // dynamic blips: police, mission targets
    for (const c of g.wanted?.units || []) {
      const [bx, by] = place(c.pos.x, c.pos.z);
      if (bx < 0 || bx > W || by < 0 || by > H) continue;
      ctx.fillStyle = Math.floor(g.time * 4) % 2 ? '#ff3030' : '#3060ff'; ctx.beginPath(); ctx.arc(bx, by, 4, 0, 7); ctx.fill();
    }
    if (g.wanted?.searchZone) {
      const z = g.wanted.searchZone; const [bx, by] = place(z.x, z.z);
      ctx.strokeStyle = 'rgba(255,60,60,0.8)'; ctx.fillStyle = 'rgba(255,40,40,0.15)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, by, z.r * MAP_SCALE * zoom, 0, 7); ctx.fill(); ctx.stroke();
    }
    if (this.missionBlip) drawBlip(this.missionBlip.x, this.missionBlip.z, 'mission', true, 18);
    if (this.waypoint) drawBlip(this.waypoint.x, this.waypoint.z, 'waypoint', true);
    // player arrow
    const ph = v ? v.heading : g.player.heading;
    ctx.save(); ctx.translate(W / 2, H * 0.62); ctx.rotate(rot - ph + Math.PI);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // north marker
    const [nx, ny] = place(p.x, p.z - 10000);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('N', clamp(nx, 10, W - 10), clamp(ny, 10, H - 8));
  }
}
