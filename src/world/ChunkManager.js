// World streaming: builds per-chunk meshes progressively (nearest first, within a frame budget)
// at two levels of detail and disposes far chunks with hysteresis.
import * as THREE from 'three';
import { WORLD } from './gen/layout.js';
import { buildTerrainGeometry, createTerrainMaterial } from './TerrainMesh.js';
import { buildRoadGeometry, createRoadMaterial } from './RoadMesh.js';
import { GeoBuilder } from './buildings/GeoBuilder.js';
import { buildShell } from './buildings/BuildingFactory.js';
import { addFacadeKit } from './buildings/FacadeDetail.js';
import { buildChunkSigns, shopSignSettings } from './buildings/HotelSigns.js';
import { yardSettings } from './buildings/HouseYard.js';
import { dressingSettings } from './StreetDressing.js';
import { createFacadeMaterial } from '../render/materials/facade.js';
import { Vegetation } from './Vegetation.js';
import { buildChunkProps, createPoolMaterial, createLightPoolMaterial } from './Props.js';

const FAR = 0, NEAR = 1, VEG = 2;

class Chunk {
  constructor(ci, cj) {
    this.ci = ci; this.cj = cj;
    const b = { x0: WORLD.minX + ci * WORLD.chunk, z0: WORLD.minZ + cj * WORLD.chunk };
    this.cx = b.x0 + WORLD.chunk / 2; this.cz = b.z0 + WORLD.chunk / 2;
    this.far = null; this.near = null; this.veg = null; this.vegHi = false;
    this.empty = false;
  }
}

function disposeGroup(g) {
  if (!g) return;
  g.traverse((o) => { if (o.isMesh || o.isInstancedMesh) { o.geometry.dispose(); if (o.isInstancedMesh) o.dispose?.(); } });
  g.removeFromParent();
}

export class ChunkManager {
  constructor(scene, world, quality) {
    this.scene = scene; this.world = world;
    this.root = new THREE.Group(); this.root.name = 'world';
    scene.add(this.root);
    this.mats = {
      terrain: createTerrainMaterial(), road: createRoadMaterial(), facade: createFacadeMaterial(),
      pool: createPoolMaterial(), lightPool: createLightPoolMaterial(),
    };
    this.veg = new Vegetation();
    this.chunks = [];
    for (let j = 0; j < WORLD.ch; j++) for (let i = 0; i < WORLD.cw; i++) this.chunks.push(new Chunk(i, j));
    this.setQuality(quality);
    this.stats = { far: 0, near: 0, veg: 0, builtThisFrame: 0, pending: 0 };
    this._queue = [];
  }

  setModels(lib) { this.models = lib; }

  setQuality(q) {
    const prevKit = this.kitLevel;
    this.q = q;
    this.viewDistance = q.viewDistance; this.detailRadius = q.detailRadius; this.vegRadius = q.palmRadius;
    this.setKitLevel(q.facadeKit ?? 0, prevKit);
    this.setYardsAndSigns(q.houseYards ?? true, q.shopSigns ?? true);
    this.setDressing(q.streetDressing ?? true);
  }
  // utility poles, wires, hydrants and signs on or off (collision is registered either way)
  setDressing(on) {
    if (dressingSettings.enabled === on) return;
    dressingSettings.enabled = on;
    if (this.chunks) this.rebuildNear();
  }
  // house yards / shop-name signs on or off; a change rebuilds the near chunks
  setYardsAndSigns(yards, signs) {
    const changed = yardSettings.enabled !== yards || shopSignSettings.enabled !== signs;
    yardSettings.enabled = yards; shopSignSettings.enabled = signs;
    if (changed && this.chunks) this.rebuildNear();
  }
  rebuildNear() {
    for (const c of this.chunks) if (c.near) { disposeGroup(c.near); c.near = null; c.kit = null; this.stats.near--; }
  }
  // 3D facade kit level (0 off, 1 light, 2 full); a change rebuilds the near chunks
  setKitLevel(level, prev = this.kitLevel) {
    this.kitLevel = level;
    if (prev !== undefined && prev !== level) for (const c of this.chunks) if (c.near) { disposeGroup(c.near); c.near = null; c.kit = null; this.stats.near--; }
  }

  // Build the full set of far chunks immediately (used on load with a progress callback)
  async preload(cx, cz, onProgress) {
    const order = this.chunks.slice().sort((a, b) => Math.hypot(a.cx - cx, a.cz - cz) - Math.hypot(b.cx - cx, b.cz - cz));
    let n = 0;
    const near = order.filter((c) => Math.hypot(c.cx - cx, c.cz - cz) < this.viewDistance);
    for (const c of near) {
      this.buildFar(c);
      const d = Math.hypot(c.cx - cx, c.cz - cz);
      if (d < this.detailRadius + 200) this.buildNear(c);
      if (d < this.vegRadius + 200) this.buildVeg(c, d < this.detailRadius);
      n++;
      if (n % 6 === 0) { onProgress?.(n / near.length); await new Promise((r) => setTimeout(r, 0)); }
    }
    // finish the facade kits of the starting area
    while (this.stepKits({ x: cx, z: cz }, performance.now() + 30)) await new Promise((r) => setTimeout(r, 0));
    onProgress?.(1);
  }

  buildFar(c) {
    const g = new THREE.Group();
    const w = this.world;
    const tg = buildTerrainGeometry(w, c.ci, c.cj, 2);
    if (tg) { const m = new THREE.Mesh(tg, this.mats.terrain); m.receiveShadow = true; g.add(m); }
    const rg = buildRoadGeometry(w, c.ci, c.cj);
    if (rg) { const m = new THREE.Mesh(rg, this.mats.road); m.receiveShadow = true; m.castShadow = true; m.renderOrder = 1; g.add(m); }
    const blds = w.chunkBuildings[w.chunkKey(c.cx, c.cz)];
    if (blds.length) {
      const gb = new GeoBuilder();
      const lib = this.models?.ready ? this.models : null;
      for (const b of blds) if (!(lib && b.shape === 'model')) buildShell(gb, b);
      if (!gb.empty) { const m = new THREE.Mesh(gb.build(), this.mats.facade); m.castShadow = true; m.receiveShadow = true; g.add(m); }
      const mg = lib && lib.buildChunkGeometry(blds);
      if (mg) { const m = new THREE.Mesh(mg, lib.material); m.castShadow = true; m.receiveShadow = true; m.name = 'models'; g.add(m); }
    }
    g.name = `chunk-${c.ci}-${c.cj}`;
    c.far = g; this.root.add(g);
    this.stats.far++;
  }
  buildNear(c) {
    const level = this.kitLevel || 0;
    c.near = buildChunkProps(this.world, c.ci, c.cj, this.mats, { kitLevel: level });
    this.root.add(c.near);
    this.stats.near++;
    // neon name signs on the Art Deco hotels
    const signs = buildChunkSigns(this.world.chunkBuildings[this.world.chunkKey(c.cx, c.cz)], buildShell);
    if (signs) c.near.add(signs);
    // the 3D facade kit is built in time-sliced steps afterwards (see stepKits)
    if (level) {
      const blds = this.world.chunkBuildings[this.world.chunkKey(c.cx, c.cz)].filter((b) => b.shape !== 'model');
      c.kit = blds.length ? { list: blds, i: 0, gb: new GeoBuilder(), level, group: c.near } : null;
    }
  }
  // add facade-kit geometry for nearby chunks within the time budget, nearest chunk first
  stepKits(camPos, deadline) {
    let best = null, bd = Infinity;
    for (const c of this.chunks) {
      if (!c.kit) continue;
      if (c.kit.group !== c.near) { c.kit = null; continue; } // chunk was disposed
      const d = Math.hypot(c.cx - camPos.x, c.cz - camPos.z);
      if (d < bd) { bd = d; best = c; }
    }
    if (!best) return false;
    const k = best.kit;
    while (k.i < k.list.length && performance.now() < deadline) addFacadeKit(k.gb, k.list[k.i++], k.level, buildShell);
    if (k.i >= k.list.length) {
      if (!k.gb.empty) {
        const m = new THREE.Mesh(k.gb.build(), this.mats.facade); m.castShadow = true; m.receiveShadow = true; m.name = 'facade-kit';
        best.near.add(m);
      }
      best.kit = null;
    }
    return true;
  }
  buildVeg(c, hi) {
    if (c.veg) { disposeGroup(c.veg); this.stats.veg--; }
    const list = this.world.chunkVeg[this.world.chunkKey(c.cx, c.cz)];
    if (!list.length) { c.veg = new THREE.Group(); c.vegHi = hi; return; }
    c.veg = this.veg.buildChunk(this.world, list, hi);
    c.vegHi = hi;
    this.root.add(c.veg);
    this.stats.veg++;
  }

  // Called every frame: schedules work for the closest chunks that need it, within the time budget.
  update(camPos, budgetMs = 6, speed = 0) {
    const t0 = performance.now();
    const lead = Math.min(400, speed * 2);
    const vd = this.viewDistance, dr = this.detailRadius, vr = this.vegRadius;
    // rebuild the work list every few frames
    this._tick = (this._tick || 0) + 1;
    if (this._tick % 10 === 1 || !this._queue.length) {
      const q = [];
      for (const c of this.chunks) {
        const d = Math.max(0, Math.hypot(c.cx - camPos.x, c.cz - camPos.z) - 283);
        // far content
        if (!c.far && d < vd) q.push([d, FAR, c]);
        else if (c.far && d > vd + 600) { disposeGroup(c.far); c.far = null; this.stats.far--; }
        // near content
        if (!c.near && d < dr + lead) q.push([d * 0.6, NEAR, c]);
        else if (c.near && d > dr + 250) { disposeGroup(c.near); c.near = null; this.stats.near--; }
        // vegetation
        const wantHi = d < dr * 0.6;
        if (d < vr && (!c.veg || c.vegHi !== wantHi)) {
          if (!c.veg || wantHi || d > dr * 0.6 + 120) q.push([d * 0.7, VEG, c, wantHi]);
        } else if (c.veg && d > vr + 250) { disposeGroup(c.veg); c.veg = null; this.stats.veg--; }
      }
      q.sort((a, b) => a[0] - b[0]);
      this._queue = q;
    }
    let built = 0;
    while (this._queue.length && performance.now() - t0 < budgetMs) {
      const [, kind, c, hi] = this._queue.shift();
      if (kind === FAR && !c.far) this.buildFar(c);
      else if (kind === NEAR && !c.near) this.buildNear(c);
      else if (kind === VEG) this.buildVeg(c, hi);
      built++;
    }
    // remaining budget (at least 2 ms) goes to the facade kit
    this.stepKits(camPos, Math.max(t0 + budgetMs, performance.now() + 2));
    this.stats.builtThisFrame = built;
    this.stats.pending = this._queue.length;
    this.stats.kits = this.chunks.reduce((n, c) => n + (c.kit ? 1 : 0), 0);
  }
}
