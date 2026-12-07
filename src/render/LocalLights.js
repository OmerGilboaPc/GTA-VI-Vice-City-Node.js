// Local night lighting: a fixed pool of real point lights that follows the camera and is handed
// to the nearest light sources each frame: street lamps, Art Deco neon, car headlights and police
// light bars. Because they are ordinary three.js lights, every lit material in the world (roads,
// ground, facades, modelled buildings, cars, people, water) receives them with no shader changes.
// The player's car also gets a real spotlight headlight (shadow-casting on Ultra).
import * as THREE from 'three';
import { G } from './globals.js';
import { clamp, smoothstep } from '../core/math.js';

const CELL = 64;
const LAMP = new THREE.Color(1.0, 0.7, 0.42);
const HEAD = new THREE.Color(1.0, 0.93, 0.82);
const RED = new THREE.Color(1, 0.08, 0.1), BLUE = new THREE.Color(0.12, 0.3, 1);

export class LocalLights {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.enabled = true;
    this.intensity = 1;   // debug multiplier
    this.range = 220;     // how far from the camera sources are considered
    this.lights = [];
    this.count = 0;
    this.showMarkers = false;
    this.buildSources(game.world);
    // player headlight
    this.head = new THREE.SpotLight(0xfff0dc, 0, 70, 0.5, 0.55, 1.6);
    this.head.castShadow = false;
    this.head.shadow.mapSize.set(1024, 1024); this.head.shadow.bias = -0.0008; this.head.shadow.camera.near = 0.5; this.head.shadow.camera.far = 70;
    this.scene.add(this.head, this.head.target);
    this.setCount(game.quality.localLights ?? 0, !!game.quality.headlightShadows);
  }

  // static sources in a grid: street lamps and neon storefronts
  buildSources(world) {
    this.grid = new Map();
    const add = (x, y, z, col, power, range, kind) => {
      const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
      let a = this.grid.get(k); if (!a) this.grid.set(k, (a = []));
      a.push({ x, y, z, col, power, range, kind });
    };
    const lp = world.P.lights;
    for (let i = 0; i < lp.length; i += 5) {
      const hd = lp[i + 3], tall = lp[i + 4] ? 8 : 9, base = lp[i + 1] + (lp[i + 4] ? 0.95 : 0.15);
      // placed well under the lamp head so the housing itself is not flooded with light
      add(lp[i] + Math.sin(hd) * 2.4, base + tall - 2.2, lp[i + 2] + Math.cos(hd) * 2.4, LAMP, 0.6, 22, 'lamp');
    }
    for (const b of world.L.buildings) {
      if (b.shape !== 'deco' || b.neon == null) continue;
      const facing = b.facing || (b.x > 1932 ? 'e' : null);
      if (!facing) continue;
      const ox = facing === 'e' ? 1 : facing === 'w' ? -1 : 0, oz = facing === 's' ? 1 : facing === 'n' ? -1 : 0;
      const col = new THREE.Color(b.neon);
      add(b.x + ox * (b.w / 2 + 2.5), b.y0 + (b.floorH || 3.5) * 1.05, b.z + oz * (b.d / 2 + 2.5), col, 0.8, 18, 'neon');
    }
  }

  // (re)build the light pool; changing the number of lights recompiles shaders, so this only
  // happens on quality changes
  setCount(n, shadows = false) {
    for (const l of this.lights) { this.scene.remove(l); l.dispose(); }
    this.lights = [];
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 20, 2);
      l.castShadow = false;
      this.scene.add(l);
      this.lights.push(l);
    }
    this.count = n;
    this.head.castShadow = shadows;
  }

  update() {
    const g = this.game, cam = g.camera.position;
    // lights matter at night, at dusk and under storm clouds
    const dark = clamp(Math.max(G.uNight.value, (g.weather?.storm || 0) * 0.55, smoothstep(0.35, 0.0, G.uSunDir.value.y) * 0.8), 0, 1);
    const on = this.enabled && dark > 0.05;
    // player's headlight
    const pv = g.player.vehicle;
    if (pv && (pv.type === 'car') && pv.lightsOn && on && !pv.destroyed) {
      const fx = Math.sin(pv.heading), fz = Math.cos(pv.heading);
      this.head.position.set(pv.pos.x + fx * (pv.spec.L * 0.5), pv.pos.y + 0.9, pv.pos.z + fz * (pv.spec.L * 0.5));
      this.head.target.position.set(pv.pos.x + fx * 25, pv.pos.y - 1.2, pv.pos.z + fz * 25);
      this.head.target.updateMatrixWorld();
      this.head.intensity = 900 * dark * this.intensity;
    } else this.head.intensity = 0;
    if (!this.count) return;
    if (!on) { for (const l of this.lights) l.intensity = 0; return; }
    // gather candidates around the camera
    const cand = [], R = this.range;
    const ci = Math.floor(cam.x / CELL), cj = Math.floor(cam.z / CELL), rc = Math.ceil(R / CELL);
    const fwd = _v.set(0, 0, -1).applyQuaternion(g.camera.quaternion);
    const score = (x, y, z) => {
      const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z, d = Math.hypot(dx, dy, dz);
      const ahead = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / (d || 1);
      return d * (ahead < -0.2 && d > 25 ? 3 : 1); // lights behind the camera matter less
    };
    for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) {
      const a = this.grid.get(i + ',' + j); if (!a) continue;
      for (const s of a) { const sc = score(s.x, s.y, s.z); if (sc < R) cand.push({ s, sc }); }
    }
    // vehicles: headlights of nearby cars, flashing police light bars
    const t = g.time;
    for (const v of g.vehicles.list) {
      if (v === pv || v.destroyed || v.type !== 'car') continue;
      const dx = v.pos.x - cam.x, dz = v.pos.z - cam.z;
      if (dx * dx + dz * dz > 160 * 160) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      if (v.sirenOn) {
        const ph = Math.floor(t * 6 + v.id) % 2;
        cand.push({ s: { x: v.pos.x, y: v.pos.y + 2.2, z: v.pos.z, col: ph ? RED : BLUE, power: 2.2, range: 26, always: true }, sc: score(v.pos.x, v.pos.y, v.pos.z) * 0.5 });
      } else if (v.lightsOn && v.driver) {
        const x = v.pos.x + fx * (v.spec.L * 0.5 + 4), z = v.pos.z + fz * (v.spec.L * 0.5 + 4);
        cand.push({ s: { x, y: v.pos.y + 1.0, z, col: HEAD, power: 0.9, range: 16 }, sc: score(x, v.pos.y, z) * 1.1 });
      }
    }
    cand.sort((a, b) => a.sc - b.sc);
    const n = Math.min(this.count, cand.length);
    for (let i = 0; i < this.count; i++) {
      const l = this.lights[i];
      if (i >= n) { l.intensity = 0; continue; }
      const { s, sc } = cand[i];
      l.position.set(s.x, s.y, s.z);
      l.color.copy(s.col);
      l.distance = s.range;
      // fade out with distance so lights never pop when they enter or leave the pool
      const fade = smoothstep(R, R * 0.6, sc) * (i > n - 3 && n === this.count ? 0.5 : 1);
      l.intensity = s.power * 110 * (s.always ? 1 : dark) * fade * this.intensity;
    }
  }
}
const _v = new THREE.Vector3();
