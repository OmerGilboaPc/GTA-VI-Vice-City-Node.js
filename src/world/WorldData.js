// Orchestrates deterministic world generation and exposes world queries.
import { WORLD, ZONE_KEYS, DISTRICT_RECTS } from './gen/layout.js';
import { generateTerrain } from './gen/terrain.js';
import { generateRoads, makeSampler } from './gen/roads.js';
import { generateLots } from './gen/lots.js';
import { generatePOIs } from './gen/pois.js';
import { CollisionWorld } from './Collision.js';
import { NAMES } from '../config/names.js';
import { clamp } from '../core/math.js';

export class WorldData {
  constructor() {
    const t0 = performance.now();
    this.T = generateTerrain();
    const t1 = performance.now();
    this.R = generateRoads(this.T);
    const t2 = performance.now();
    this.L = generateLots(this.T, this.R);
    const t3 = performance.now();
    this.P = generatePOIs(this.T, this.R, this.L);
    const t4 = performance.now();
    this.heightAt = makeSampler(this.T.height);
    this.buildCollision();
    this.timings = { terrain: t1 - t0, roads: t2 - t1, lots: t3 - t2, pois: t4 - t3, collision: performance.now() - t4 };
    this.buildChunkIndex();
  }

  idx(x, z) {
    const { gw, gh, res, minX, minZ } = WORLD;
    return clamp(Math.round((z - minZ) / res), 0, gh - 1) * gw + clamp(Math.round((x - minX) / res), 0, gw - 1);
  }
  zoneKey(x, z) { return ZONE_KEYS[this.T.zone[this.idx(x, z)]] || 'none'; }
  districtName(x, z) {
    const k = this.zoneKey(x, z);
    if (k === 'none' || k === 'sandbar') return this.heightAt(x, z) < 0 ? (x > 1500 || z > 2500 ? NAMES.ocean : x < -3000 ? NAMES.gulf : NAMES.bay) : 'Sandbar';
    if (k === 'bayfront') return 'Bayfront Park';
    return NAMES.districts[k] || k;
  }
  // map labels: the centroid of each district's land cells
  computeLabels() {
    const { gw, gh, res, minX, minZ } = WORLD, acc = new Map();
    for (let j = 0; j < gh; j += 4) for (let i = 0; i < gw; i += 4) {
      const x = minX + i * res, z = minZ + j * res;
      if (this.heightAt(x, z) < 0.2) continue;
      const k = this.zoneKey(x, z);
      if (k === 'none' || k === 'sandbar') continue;
      const a = acc.get(k) || { x: 0, z: 0, n: 0 }; a.x += x; a.z += z; a.n++; acc.set(k, a);
    }
    this.labels = [...acc].filter(([, a]) => a.n > 6).map(([k, a]) => ({ key: k, name: k === 'bayfront' ? 'Bayfront Park' : NAMES.districts[k] || k, x: a.x / a.n, z: a.z / a.n }));
    return this.labels;
  }
  isWater(x, z) { return this.heightAt(x, z) < 0; }
  waterType(x, z) { return this.T.waterType[this.idx(x, z)]; }
  depthAt(x, z) { return -Math.min(0, this.heightAt(x, z)); }

  buildCollision() {
    const C = (this.collision = new CollisionWorld(this.heightAt));
    for (const b of this.L.buildings) {
      const pad = b.shape === 'house' ? 0 : 0.2;
      const y0 = b.stilts ? b.y0 + 2.6 : b.y0 - 4;
      C.addBox(b.x, b.z, b.w + pad, b.d + pad, b.rot || 0, y0, b.y0 + b.h + 6, b);
    }
    // bridge / viaduct decks and their railings
    const deckNodes = this.R.nodes.filter((n) => n.deck);
    for (const r of this.R.roads) {
      if (!r.hasDeck) continue;
      const n = r.pts.length / 3, hw = r.width / 2 + 0.6;
      for (let i = 0; i + 1 < n; i++) {
        if (!r.deck[i] && !r.deck[i + 1]) continue;
        const ax = r.pts[i * 3], ay = r.pts[i * 3 + 1], az = r.pts[i * 3 + 2];
        const bx = r.pts[i * 3 + 3], by = r.pts[i * 3 + 4], bz = r.pts[i * 3 + 5];
        C.addDeck(ax, ay, az, bx, by, bz, hw);
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
        const nearJunction = deckNodes.some((dn) => Math.hypot(dn.x - ax, dn.z - az) < 34 || Math.hypot(dn.x - bx, dn.z - bz) < 34);
        if (nearJunction) continue;
        const ylo = Math.min(ay, by) - 0.3, yhi = Math.max(ay, by) + 1.1;
        if (Math.max(ay, by) - this.heightAt((ax + bx) / 2, (az + bz) / 2) < 1.2) continue;
        for (const s of [-1, 1]) C.addWall(ax + nx * hw * s, az + nz * hw * s, bx + nx * hw * s, bz + nz * hw * s, ylo, yhi);
      }
    }
    // palm trunks & lamp posts
    const v = this.P.veg;
    for (let i = 0; i < v.length; i += 6) {
      if (v[i + 5] === 3 || v[i + 5] === 4) continue; // mangroves & bushes are soft
      C.addCircle(v[i], v[i + 2], v[i + 5] === 2 || v[i + 5] === 5 ? 0.45 : 0.3, v[i + 1] - 1, v[i + 1] + 8);
    }
    const l = this.P.lights;
    for (let i = 0; i < l.length; i += 5) C.addCircle(l[i], l[i + 2], 0.16, l[i + 1] - 1, l[i + 1] + 8);
  }

  // Bucket everything by streaming chunk for fast lookups.
  buildChunkIndex() {
    const { chunk, minX, minZ, cw, ch } = WORLD;
    const key = (x, z) => clamp(Math.floor((z - minZ) / chunk), 0, ch - 1) * cw + clamp(Math.floor((x - minX) / chunk), 0, cw - 1);
    this.chunkKey = key;
    const mk = () => Array.from({ length: cw * ch }, () => []);
    this.chunkBuildings = mk(); this.chunkRoads = mk(); this.chunkVeg = mk(); this.chunkLights = mk(); this.chunkParcels = mk();
    for (const b of this.L.buildings) this.chunkBuildings[key(b.x, b.z)].push(b);
    for (const p of this.L.parcels) this.chunkParcels[key((p.r[0] + p.r[2]) / 2, (p.r[1] + p.r[3]) / 2)].push(p);
    for (const r of this.R.roads) {
      const n = r.pts.length / 3, seen = new Set();
      for (let i = 0; i < n; i++) {
        const k = key(r.pts[i * 3], r.pts[i * 3 + 2]);
        if (!seen.has(k)) { seen.add(k); this.chunkRoads[k].push(r); }
      }
    }
    const v = this.P.veg;
    for (let i = 0; i < v.length; i += 6) this.chunkVeg[key(v[i], v[i + 2])].push(i);
    const l = this.P.lights;
    for (let i = 0; i < l.length; i += 5) this.chunkLights[key(l[i], l[i + 2])].push(i);
  }

  chunkBounds(ci, cj) {
    const { chunk, minX, minZ } = WORLD;
    return { x0: minX + ci * chunk, z0: minZ + cj * chunk, x1: minX + (ci + 1) * chunk, z1: minZ + (cj + 1) * chunk };
  }
}

export { WORLD, DISTRICT_RECTS };
