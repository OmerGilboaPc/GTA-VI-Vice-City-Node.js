// Debug helpers: event / error log, world overlays (collision, chunks, road graph), wireframe,
// teleport bookmarks and save export / import.
import * as THREE from 'three';
import { WORLD } from '../world/gen/layout.js';

// ---------- event & error log ----------
const QUIET = new Set(['jump', 'gunshot', 'horn', 'playerHurt', 'splash', 'crash']);
export class DebugLog {
  constructor(game) {
    this.game = game; this.entries = []; this.errorCount = 0; this.verbose = false;
    const emit = game.events.emit.bind(game.events);
    game.events.emit = (name, data) => { if (this.verbose || !QUIET.has(name)) this.push('event', name, data); return emit(name, data); };
    const ce = console.error.bind(console);
    console.error = (...a) => { this.error(a.map((x) => (x?.stack || x?.message || String(x))).join(' ')); ce(...a); };
    addEventListener('error', (e) => this.error(`${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}`));
    addEventListener('unhandledrejection', (e) => this.error('Unhandled promise: ' + (e.reason?.message || e.reason)));
  }
  push(kind, name, data) {
    const t = this.game.time || 0;
    let info = '';
    if (data && typeof data === 'object') {
      const parts = [];
      for (const [k, v] of Object.entries(data)) {
        if (v == null || typeof v === 'function') continue;
        if (typeof v === 'object') { if (v.isVector3) parts.push(`${k}=${v.x.toFixed(0)},${v.z.toFixed(0)}`); else if (v.model) parts.push(`${k}=${v.model}`); else if (v.id != null) parts.push(`${k}=#${v.id}`); continue; }
        parts.push(`${k}=${typeof v === 'number' ? Math.round(v * 10) / 10 : v}`);
      }
      info = parts.join(' ');
    } else if (data != null) info = String(data);
    this.entries.push({ t, kind, name, info });
    if (this.entries.length > 400) this.entries.shift();
  }
  error(msg) {
    this.errorCount++;
    this.push('error', 'error', msg);
    if (this.game.started) this.game.hud?.notify(`<b style="color:#ff8a9a">Error</b> ${String(msg).slice(0, 120)} — see Debug › Log`, 6000);
  }
  clear() { this.entries = []; this.errorCount = 0; }
}

// ---------- world overlays ----------
export class DebugOverlays {
  constructor(game) {
    this.game = game;
    this.group = new THREE.Group(); this.group.name = 'debug-overlays';
    game.scene.add(this.group);
    this.collision = false; this.chunks = false; this.roads = false;
    this.radius = 160;
    this._t = 0;
    this.mats = {
      box: new THREE.LineBasicMaterial({ color: 0xff3fa4, depthTest: true }),
      circle: new THREE.LineBasicMaterial({ color: 0x40ff90 }),
      wall: new THREE.LineBasicMaterial({ color: 0xffd040 }),
      deck: new THREE.LineBasicMaterial({ color: 0x3fd0ff }),
      chunk: new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }),
      road: new THREE.LineBasicMaterial({ color: 0x40c0ff }),
    };
  }
  get any() { return this.collision || this.chunks || this.roads; }
  update(dt) {
    this._t -= dt;
    if (!this.any) { if (this.group.children.length) this.clear(); return; }
    if (this._t > 0) return;
    this._t = 0.5;
    this.rebuild();
  }
  clear() { for (const c of this.group.children) c.geometry.dispose(); this.group.clear(); }
  rebuild() {
    this.clear();
    const g = this.game, c = g.controller === g.freeCam ? g.camera.position : (g.player.vehicle?.pos || g.player.pos), R = this.radius;
    const near = (x, z, r = 0) => Math.abs(x - c.x) < R + r && Math.abs(z - c.z) < R + r;
    const col = g.world.collision;
    if (this.collision) {
      const bp = [], cp = [], wp = [], dp = [];
      for (const b of col.boxes) {
        if (!near(b.x, b.z, Math.max(b.hx, b.hz))) continue;
        const pts = [[-b.hx, -b.hz], [b.hx, -b.hz], [b.hx, b.hz], [-b.hx, b.hz]].map(([lx, lz]) => [b.x + lx * b.c + lz * b.s, b.z - lx * b.s + lz * b.c]);
        for (let i = 0; i < 4; i++) {
          const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % 4];
          bp.push(ax, b.y0, az, bx, b.y0, bz, ax, b.y1, az, bx, b.y1, bz, ax, b.y0, az, ax, b.y1, az);
        }
      }
      for (const o of col.circles) {
        if (!near(o.x, o.z)) continue;
        for (let i = 0; i < 8; i++) { const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2; cp.push(o.x + Math.cos(a0) * o.r, o.y0 + 0.5, o.z + Math.sin(a0) * o.r, o.x + Math.cos(a1) * o.r, o.y0 + 0.5, o.z + Math.sin(a1) * o.r); }
      }
      for (const w of col.walls) if (near(w.ax, w.az, 30) || near(w.bx, w.bz, 30)) wp.push(w.ax, w.y1, w.az, w.bx, w.y1, w.bz, w.ax, w.y0, w.az, w.bx, w.y0, w.bz);
      for (const d of col.decks) if (near(d.ax, d.az, 60) || near(d.bx, d.bz, 60)) dp.push(d.ax, d.ay + 0.3, d.az, d.bx, d.by + 0.3, d.bz);
      this.lines(bp, this.mats.box); this.lines(cp, this.mats.circle); this.lines(wp, this.mats.wall); this.lines(dp, this.mats.deck);
    }
    if (this.chunks) {
      const p = [], S = WORLD.chunk, y = Math.max(2, c.y + 1);
      for (let x = Math.floor((c.x - 1200) / S) * S; x <= c.x + 1200; x += S) p.push(x, y, c.z - 1200, x, y, c.z + 1200);
      for (let z = Math.floor((c.z - 1200) / S) * S; z <= c.z + 1200; z += S) p.push(c.x - 1200, y, z, c.x + 1200, y, z);
      this.lines(p, this.mats.chunk);
    }
    if (this.roads) {
      const p = [];
      for (const r of g.world.R.roads) {
        const n = r.pts.length / 3;
        for (let i = 0; i + 1 < n; i++) {
          const ax = r.pts[i * 3], az = r.pts[i * 3 + 2];
          if (!near(ax, az, 200)) continue;
          p.push(ax, r.pts[i * 3 + 1] + 0.6, az, r.pts[i * 3 + 3], r.pts[i * 3 + 4] + 0.6, r.pts[i * 3 + 5]);
        }
      }
      this.lines(p, this.mats.road);
    }
  }
  lines(arr, mat) {
    if (!arr.length) return;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    const l = new THREE.LineSegments(geo, mat); l.frustumCulled = false; l.renderOrder = 50;
    this.group.add(l);
  }
}

// whole-scene wireframe (materials keep their colours)
export function setWireframe(scene, on) {
  scene.traverse((o) => {
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) if ('wireframe' in m && !m.isLineBasicMaterial) m.wireframe = on;
  });
}

// ---------- bookmarks ----------
const BM = 'pl.dbg.bookmarks';
export const bookmarks = {
  list() { try { return JSON.parse(localStorage.getItem(BM)) || []; } catch { return []; } },
  add(name, x, y, z, heading) { const l = this.list().filter((b) => b.name !== name); l.push({ name, x, y, z, heading }); localStorage.setItem(BM, JSON.stringify(l)); },
  remove(name) { localStorage.setItem(BM, JSON.stringify(this.list().filter((b) => b.name !== name))); },
};

// ---------- save export / import ----------
export function exportSave(game) {
  game.state.save(game);
  const json = JSON.stringify(game.state.data, (k, v) => (v === Infinity ? 'Infinity' : v), 2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = `paradise-lost-save-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return json.length;
}
export function importSave(game, onDone) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const f = inp.files?.[0]; if (!f) return;
    try {
      const text = await f.text();
      JSON.parse(text); // validate
      localStorage.setItem('paradise-lost.save.v1', text.replace(/"Infinity"/g, '"Infinity"'));
      game.loadSave();
      onDone?.(true);
    } catch (e) { onDone?.(false, e); }
  };
  inp.click();
}
