// World streaming: builds per-chunk meshes progressively (nearest first, within a frame budget)
// at two levels of detail and disposes far chunks with hysteresis.
import * as THREE from 'three';
import { WORLD } from './gen/layout.js';
import { buildTerrainGeometry, createTerrainMaterial } from './TerrainMesh.js';
import { buildRoadGeometry, createRoadMaterial } from './RoadMesh.js';
import { GeoBuilder } from './buildings/GeoBuilder.js';
import { buildShell } from './buildings/BuildingFactory.js';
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
    this.q = q;
    this.viewDistance = q.viewDistance; this.detailRadius = q.detailRadius; this.vegRadius = q.palmRadius;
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
    c.near = buildChunkProps(this.world, c.ci, c.cj, this.mats);
    this.root.add(c.near);
    this.stats.near++;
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
    this.stats.builtThisFrame = built;
    this.stats.pending = this._queue.length;
  }
}
