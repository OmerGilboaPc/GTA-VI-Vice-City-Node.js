// Races: street races along the road graph and speedway laps with AI rivals, boat & jet-ski
// races on the bay, and helicopter / stunt-plane ring courses (time trials with medals).
import * as THREE from 'three';
import { clamp, wrapAngle, formatMoney } from '../core/math.js';

const _p = {};
const STREET_STARTS = [
  { name: 'Downtown Dash', x: 150, z: -300, len: 2600 },
  { name: 'Calle Sol Sprint', x: -700, z: 250, len: 2200 },
  { name: 'Ocean Drive Cruise', x: 1950, z: -700, len: 2400 },
  { name: 'Northgate Night Run', x: -400, z: -2900, len: 3000 },
];

export class Races {
  constructor(game) {
    this.game = game; this.active = null;
    this.courses = this.buildCourses();
  }

  blips() { return this.courses.filter((c) => c.blip).map((c) => ({ x: c.x, z: c.z, type: 'race', label: c.name })); }

  buildCourses() {
    const g = this.game, nav = g.nav, out = [];
    // street: path between far nodes, checkpoints every ~90 m along road polylines
    for (const s of STREET_STARTS) {
      const a = nav.nearestNode(s.x, s.z);
      const A = nav.nodes[a];
      let best = null, bd = Infinity;
      nav.nodes.forEach((n, i) => { if (!n.edges.length) return; const d = Math.abs(Math.hypot(n.x - A.x, n.z - A.z) - s.len * 0.55); if (d < bd && nav.roads[n.edges[0]].type !== 'service') { bd = d; best = i; } });
      const path = nav.path(a, best, 30000);
      if (!path) continue;
      const pts = [];
      for (let i = 1; i < path.length; i++) {
        const prev = path[i - 1], cur = path[i];
        const rid = nav.nodes[prev].edges.find((e) => { const r = nav.roads[e]; return (r.a === prev && r.b === cur) || (r.b === prev && r.a === cur); });
        const r = nav.roads[rid]; if (!r) continue;
        const fwd = r.a === prev;
        for (let d = 0; d < r.len; d += 15) { nav.lanePos(r, fwd ? 1 : -1, d, 0, _p); pts.push([_p.x, _p.z]); }
      }
      const cps = [];
      let acc = 0;
      for (let i = 1; i < pts.length; i++) { acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (acc > 90 || i === pts.length - 1) { cps.push({ x: pts[i][0], z: pts[i][1], y: Math.max(0, g.world.heightAt(pts[i][0], pts[i][1])) }); acc = 0; } }
      if (cps.length < 6) continue;
      out.push({ id: 'street' + out.length, name: s.name, kind: 'car', x: pts[0][0], z: pts[0][1], h: Math.atan2(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]), cps, laps: 1, prize: 1500 + cps.length * 40, rivals: 3, blip: true, model: 'sports' });
    }
    // speedway: 3 laps of the oval
    const S = g.world.speedway;
    if (S) {
      const cps = []; for (let i = 1; i <= 16; i++) { const a = -Math.PI / 2 + (i / 16) * Math.PI * 2; cps.push({ x: S.cx + Math.cos(a) * S.rx, z: S.cz + Math.sin(a) * S.rz, y: S.y }); }
      out.push({ id: 'speedway', name: 'Sawgrass 300', kind: 'car', x: S.cx, z: S.cz - S.rz, h: Math.PI / 2, cps, laps: 3, prize: 4000, rivals: 5, blip: false, model: 'super' });
    }
    // water: loops of buoys out in the bay / ocean
    const water = (name, kind, cx, cz, r, n, model, prize) => {
      const cps = [];
      for (let i = 1; i <= n; i++) {
        const a = (i / n) * Math.PI * 2, rr = r * (0.75 + 0.25 * Math.sin(i * 2.3));
        let x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr * 0.8;
        if (g.world.heightAt(x, z) > -2) { x = cx + Math.cos(a) * rr * 0.5; z = cz + Math.sin(a) * rr * 0.4; }
        cps.push({ x, z, y: 0 });
      }
      out.push({ id: kind, name, kind: 'boat', x: cx + r, z: cz, h: Math.PI, cps, laps: 2, prize, rivals: 3, blip: false, model });
    };
    water('Bay Blast', 'boat', 1050, -700, 300, 10, 'speedboat', 2500);
    water('Coral Coast Jet Ski Cup', 'jetski', 2350, 0, 220, 9, 'jetski', 1800);
    // air: rings at altitude
    const air = (name, id, cx, cz, r, n, alt, model, prize) => {
      const cps = [];
      for (let i = 1; i <= n; i++) { const a = (i / n) * Math.PI * 2; const x = cx + Math.cos(a) * r * (1 + 0.3 * Math.sin(a * 3)), z = cz + Math.sin(a) * r; cps.push({ x, z, y: Math.max(alt + Math.sin(i) * alt * 0.4, g.world.heightAt(x, z) + 30), ring: true }); }
      out.push({ id, name, kind: 'air', x: cx, z: cz, h: 0, cps, laps: 1, prize, rivals: 0, blip: false, model, timeTrial: true });
    };
    air('Skyline Rings', 'heli', 300, -400, 900, 14, 120, 'heli', 3000);
    air('Solara Air Rally', 'plane', -1500, -900, 1600, 16, 160, 'stunt', 5000);
    return out;
  }

  menu(kind, poi) { if (kind === 'speedway') this.start('speedway', poi); }

  // nearest street race start: interaction via E (called from update when idle)
  start(id, poi) {
    const g = this.game, P = g.player;
    if (this.active) return;
    const c = this.courses.find((x) => x.id === id) || this.courses.find((x) => x.id === id + '0');
    if (!c) return;
    const fee = Math.round(c.prize * 0.1);
    if (!g.state.spend(fee)) { g.hud.notify(`Entry fee ${formatMoney(fee)} — not enough money.`); return; }
    g.wanted.setLevel(0);
    // grid: player car + rivals
    let sx = c.x, sz = c.z, sh = c.h;
    if (c.kind === 'boat') { sx = c.cps[c.cps.length - 1].x; sz = c.cps[c.cps.length - 1].z; sh = Math.atan2(c.cps[0].x - sx, c.cps[0].z - sz); }
    if (c.kind === 'air') { sx = c.x + (id === 'plane' ? 0 : 0); sz = c.z; }
    const fx = Math.sin(sh), fz = Math.cos(sh), rx = Math.cos(sh), rz = -Math.sin(sh);
    const mine = P.vehicle && (P.vehicle.type === (c.kind === 'air' ? (id === 'plane' ? 'plane' : 'heli') : c.kind === 'boat' ? 'boat' : 'car')) ? P.vehicle : null;
    let v = mine;
    if (!v) {
      const y = c.kind === 'air' ? Math.max(c.cps[0].y - 20, 60) : undefined;
      v = g.vehicles.spawn(c.model, sx, sz, sh, { tag: 'player', persistent: true, color: 0xff3fa4, y, engineOn: true });
      if (c.kind === 'air') { v.vel.set(fx * (id === 'plane' ? 45 : 0), 0, fz * (id === 'plane' ? 45 : 0)); v.rotorSpeed = 1; v.grounded = false; v.throttle = 0.8; }
      P.teleport(sx, sz); P.enterVehicle(v);
    } else { v.pos.set(sx, v.pos.y, sz); v.heading = sh; v.vel.set(0, 0, 0); }
    const rivals = [];
    const models = c.kind === 'boat' ? [c.model] : c.id === 'speedway' ? ['super', 'sports', 'muscle'] : ['sports', 'muscle', 'super', 'sedan'];
    for (let i = 0; i < c.rivals; i++) {
      const row = Math.floor(i / 2) + 1, side = i % 2 ? 1 : -1;
      const x = sx - fx * row * 9 + rx * side * 3.2 * (c.kind === 'boat' ? 2 : 1), z = sz - fz * row * 9 + rz * side * 3.2 * (c.kind === 'boat' ? 2 : 1);
      const r = g.vehicles.spawn(models[i % models.length], x, z, sh, { tag: 'racer', persistent: true, engineOn: true });
      r.racer = { cp: 0, lap: 0, skill: 0.86 + Math.random() * 0.12, stuckT: 0, revT: 0, done: false };
      rivals.push(r);
    }
    g.cameraRig.yaw = sh + Math.PI;
    this.active = { c, v, rivals, cp: 0, lap: 0, t: 0, count: 3.5, finished: [], fee };
    g.hud.showBig(c.name.toUpperCase(), `${c.laps > 1 ? c.laps + ' laps · ' : ''}${c.cps.length} checkpoints · prize ${formatMoney(c.prize)}`, 'race', 3);
    this.placeMarkers();
  }

  placeMarkers() {
    const g = this.game, a = this.active, c = a.c;
    g.markers.clear('race');
    for (let k = 0; k < 2; k++) {
      const i = a.cp + k; if (i >= c.cps.length && a.lap >= c.laps - 1) break;
      const p = c.cps[i % c.cps.length], last = a.lap === c.laps - 1 && i === c.cps.length - 1;
      const nx = c.cps[(i + 1) % c.cps.length];
      if (p.ring) g.markers.set('race' + k, p.x, p.y, p.z, { kind: 'ring', r: 14, color: k ? 0x8040ff : (last ? 0xffffff : 0xff40a0), heading: Math.atan2(nx.x - p.x, nx.z - p.z) + Math.PI / 2 });
      else g.markers.set('race' + k, p.x, p.y, p.z, { r: c.kind === 'boat' ? 7 : 5, h: 4, color: k ? 0x8040ff : (last ? 0xffffff : 0xff40a0), icon: !k });
    }
    const p = c.cps[a.cp % c.cps.length];
    g.hud.missionBlip = { x: p.x, z: p.z, gps: false, label: 'Checkpoint' };
  }

  end(msg, win) {
    const g = this.game, a = this.active; if (!a) return;
    for (const r of a.rivals) if (!r.removed) { r.persistent = false; r.tag = 'parked'; r.racer = null; r.ctrl.throttle = 0; r.ctrl.brake = 1; }
    g.markers.clear('race'); g.hud.missionBlip = null; g.hud.setTimer(null); g.hud.setObjective(null);
    if (msg) g.hud.showBig(msg[0], msg[1], win ? 'pass' : 'fail', 4);
    g.audio.sfx(win ? 'pass' : 'fail');
    this.active = null;
  }

  update(dt) {
    const a = this.active; if (!a) return;
    const g = this.game, P = g.player, c = a.c, v = a.v;
    if (g.input.hit('KeyJ') && !g.ui.blocking) return this.end(['RACE ABANDONED', ''], false);
    if (P.dead || v.destroyed) return this.end(['RACE FAILED', 'Wrecked'], false);
    if (P.vehicle !== v) { a.out = (a.out || 0) + dt; if (a.out > 10) return this.end(['RACE FAILED', 'You left your vehicle'], false); } else a.out = 0;
    // countdown: freeze everyone
    if (a.count > 0) {
      const before = Math.ceil(a.count);
      a.count -= dt;
      if (Math.ceil(a.count) !== before && a.count > 0) { g.hud.showBig(String(Math.ceil(a.count)), '', 'race', 0.9); g.audio.blip(660, 0.15, 0.25, 'square'); }
      if (a.count <= 0) { g.hud.showBig('GO!', '', 'race', 1); g.audio.blip(1320, 0.4, 0.3, 'square'); }
      if (c.kind !== 'air') { v.vel.multiplyScalar(0); v.ctrl.throttle = Math.min(v.ctrl.throttle, 0); for (const r of a.rivals) { r.vel.set(0, 0, 0); r.ctrl.throttle = 0; } }
      return;
    }
    a.t += dt;
    const mm = Math.floor(a.t / 60), ss = (a.t % 60).toFixed(1).padStart(4, '0');
    // checkpoint progress
    const p = c.cps[a.cp % c.cps.length];
    const rad = p.ring ? 16 : c.kind === 'boat' ? 12 : 11;
    const d = p.ring ? Math.hypot(v.pos.x - p.x, v.pos.y - p.y, v.pos.z - p.z) : Math.hypot(v.pos.x - p.x, v.pos.z - p.z);
    if (d < rad) {
      g.audio.sfx('checkpoint');
      a.cp++;
      if (a.cp >= c.cps.length) {
        a.lap++; a.cp = 0;
        if (a.lap >= c.laps) return this.finish();
        g.hud.notify(`Lap ${a.lap + 1}/${c.laps}`);
      }
      this.placeMarkers();
    }
    // rivals
    let place = 1;
    const myProg = a.lap * c.cps.length + a.cp - d / 1000;
    for (const r of a.rivals) {
      if (r.removed || !r.racer) continue;
      this.driveRival(r, c, dt);
      const rp = r.racer.lap * c.cps.length + r.racer.cp - Math.hypot(r.pos.x - c.cps[r.racer.cp % c.cps.length].x, r.pos.z - c.cps[r.racer.cp % c.cps.length].z) / 1000;
      if (r.racer.done || rp > myProg) place++;
    }
    a.place = place;
    g.hud.setTimer(`${mm}:${ss}`);
    g.hud.setObjective(`${c.timeTrial ? 'Ring' : 'Checkpoint'} <b>${Math.min(a.cp + 1, c.cps.length)}/${c.cps.length}</b>${c.laps > 1 ? ` · Lap ${a.lap + 1}/${c.laps}` : ''}${a.rivals.length ? ` · Position <b>${place}/${a.rivals.length + 1}</b>` : ''}`);
  }

  driveRival(r, c, dt) {
    const R = r.racer, ctl = r.ctrl;
    if (R.done) { ctl.throttle = 0; ctl.brake = 1; return; }
    const p = c.cps[R.cp % c.cps.length];
    const dist = Math.hypot(p.x - r.pos.x, p.z - r.pos.z);
    if (dist < (c.kind === 'boat' ? 14 : 12)) { R.cp++; if (R.cp >= c.cps.length) { R.cp = 0; R.lap++; if (R.lap >= c.laps) { R.done = true; this.active.finished.push(r); } } }
    // look ahead: blend current and next checkpoint to smooth corners
    const n = c.cps[(R.cp + 1) % c.cps.length];
    const w = clamp(1 - dist / 60, 0, 0.6);
    const tx = p.x * (1 - w) + n.x * w, tz = p.z * (1 - w) + n.z * w;
    const diff = wrapAngle(Math.atan2(tx - r.pos.x, tz - r.pos.z) - r.heading);
    if (R.revT > 0) { R.revT -= dt; ctl.throttle = 0; ctl.brake = 1; ctl.steer = clamp(diff * 2, -1, 1); return; }
    // rubber band: faster when behind the player
    const a = this.active, band = clamp(1 + ((a.lap * c.cps.length + a.cp) - (R.lap * c.cps.length + R.cp)) * 0.03, 0.85, 1.12);
    const turnPenalty = clamp(Math.abs(diff) * 1.2, 0, 0.8);
    ctl.steer = clamp(-diff * 2.4, -1, 1);
    const want = (r.spec.maxSpeed * R.skill * band) * (1 - turnPenalty * 0.6);
    ctl.throttle = r.speed < want ? 1 : 0.2; ctl.brake = r.speed > want + 6 ? 1 : 0; ctl.handbrake = Math.abs(diff) > 1.4 && r.speed > 14;
    if (r.speed < 1.5 && ctl.throttle > 0.5) R.stuckT += dt; else R.stuckT = 0;
    if (R.stuckT > 2) { R.stuckT = 0; R.revT = 1.5; }
  }

  finish() {
    const g = this.game, a = this.active, c = a.c;
    const place = a.finished.length + 1;
    const t = a.t, key = c.id;
    const best = g.state.data.best[key];
    if (!best || t < best) g.state.data.best[key] = t;
    const time = `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
    if (c.timeTrial) {
      const par = c.cps.length * (c.id === 'plane' ? 9 : 8);
      const medal = t < par ? 'GOLD' : t < par * 1.25 ? 'SILVER' : t < par * 1.6 ? 'BRONZE' : null;
      const prize = medal ? Math.round(c.prize * (medal === 'GOLD' ? 1 : medal === 'SILVER' ? 0.6 : 0.35)) : 0;
      if (prize) g.state.addMoney(prize);
      return this.end([medal ? `${medal} MEDAL` : 'COURSE COMPLETE', `${time}${prize ? ' · ' + formatMoney(prize) : ' · Gold under ' + par + 's'}`], !!medal);
    }
    const prize = place === 1 ? c.prize : place === 2 ? Math.round(c.prize * 0.4) : place === 3 ? Math.round(c.prize * 0.15) : 0;
    if (prize) g.state.addMoney(prize);
    g.state.data.races[key] = Math.min(g.state.data.races[key] || 99, place);
    this.end([place === 1 ? 'YOU WIN!' : `${place}${['st', 'nd', 'rd'][place - 1] || 'th'} PLACE`, `${time}${prize ? ' · ' + formatMoney(prize) : ''}`], place <= 3);
  }

  // street race start points (E to enter) — handled here so they show their own prompt
  nearStart() {
    const g = this.game, pos = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
    for (const c of this.courses) if (c.blip && Math.hypot(c.x - pos.x, c.z - pos.z) < 8) return c;
    return null;
  }
  idle(dt) {
    const g = this.game;
    if (this.active || g.ui.blocking || g.jobs?.active || g.missions?.active) return;
    const c = g.cameraRig.focus;
    for (const r of this.courses) if (r.blip) { const id = 'rs' + r.id; if (Math.hypot(r.x - c.x, r.z - c.z) < 200) g.markers.set(id, r.x, Math.max(0, g.world.heightAt(r.x, r.z)), r.z, { r: 4, h: 3, color: 0xff40a0 }); else g.markers.remove(id); }
    const s = this.nearStart();
    if (s) {
      g.hud.setPrompt(`<kbd>E</kbd> Start <b>${s.name}</b> · fee ${formatMoney(Math.round(s.prize * 0.1))} · prize ${formatMoney(s.prize)}`);
      if (g.input.hit('KeyE')) { g.markers.clear('rs'); this.start(s.id); }
    }
  }
}
