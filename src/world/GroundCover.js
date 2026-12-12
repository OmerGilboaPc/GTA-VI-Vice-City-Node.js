// Grass ground cover: real blades on lawns and fields near the camera. Built per 32 m tile as one
// merged mesh of small tufts (4 blades each), only where the terrain is grass and nothing else
// sits on it (roads and sidewalks, junctions, buildings, drives and walks, pools, plazas, courts,
// park paths). Blades are lit with an upward normal and coloured by the same lawn formula as the
// terrain, so they melt into the ground; they sway in the wind and shrink away with distance.
import * as THREE from 'three';
import { G } from '../render/globals.js';
import { GLSL_NOISE } from '../render/shaderLib.js';
import { GROUND } from './gen/terrain.js';
import { WORLD } from './gen/layout.js';
import { houseFront } from './buildings/BuildingFactory.js';
import { buildingPool } from './Props.js';
import { isLawn } from './lawns.js';

const TILE = 32;
const h01 = (a, b, k) => { let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(k | 0, 83492791)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return (h ^ (h >>> 16)) / 4294967296; };

export const groundCoverSettings = { enabled: true, density: 5.5, radius: 60 };

// ---- placement mask ----
// fraction of grass at (x, z) from the 8 m terrain grid (bilinear, like the terrain shader)
function grassWeight(world, x, z) {
  const { res, minX, minZ, gw, gh } = WORLD, T = world.T;
  const fx = (x - minX) / res, fz = (z - minZ) / res, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const g = (a, b) => {
    const ia = Math.min(gw - 1, Math.max(0, a)), jb = Math.min(gh - 1, Math.max(0, b)), t = T.ground[jb * gw + ia];
    if (t === GROUND.grass || t === GROUND.dryGrass) return 1;
    return (t === GROUND.pavement || t === GROUND.tarmac) && isLawn(world, minX + ia * res, minZ + jb * res, 4) ? 1 : 0; // same rule as the terrain mesh
  };
  return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
}

// everything in a tile that grass must not grow through
export function tileBlockers(world, x0, z0, x1, z1) {
  const rects = [], segs = [], discs = [];
  const pad = 12;
  const keys = new Set();
  for (let x = x0 - 60; x <= x1 + 60; x += 30) for (let z = z0 - 60; z <= z1 + 60; z += 30) keys.add(world.chunkKey(x, z));
  const near = (ax, az, bx, bz) => bx >= x0 - pad && ax <= x1 + pad && bz >= z0 - pad && az <= z1 + pad;
  for (const k of keys) {
    for (const b of world.chunkBuildings[k] || []) {
      const hw = b.w / 2 + 0.4, hd = b.d / 2 + 0.4;
      if (!near(b.x - hw - 25, b.z - hd - 25, b.x + hw + 25, b.z + hd + 25)) continue;
      rects.push([b.x - hw, b.z - hd, b.x + hw, b.z + hd]);
      const pool = buildingPool(world, b);
      if (pool) { const [px, , pz, pw, pd] = pool; rects.push([px - pw / 2 - 1.4, pz - pd / 2 - 1.4, px + pw / 2 + 1.4, pz + pd / 2 + 1.4]); }
      if (b.shape === 'house' && b.lot) {
        // driveway and front walk (HouseYard), plus a strip for the porch
        const F = houseFront(b), sb = F.setback;
        const slab = (u, w, o0, o1) => {
          const ax = F.fx + F.tx * (u - w / 2) + F.nx * o0, az = F.fz + F.tz * (u - w / 2) + F.nz * o0;
          const bx = F.fx + F.tx * (u + w / 2) + F.nx * o1, bz = F.fz + F.tz * (u + w / 2) + F.nz * o1;
          rects.push([Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)]);
        };
        if (!b.stilts && b.houseStyle !== 'conch') slab(F.garageU, 3.6, 0, sb + 0.2);
        slab(F.doorU, 1.6, 0, sb + 0.2);
        slab(F.doorU, 5, 0, 2.8);
      }
    }
    for (const r of world.chunkRoads[k] || []) {
      const half = (r.width || 8) / 2 + (r.sidewalk || 0) + 0.6, P = r.pts;
      for (let i = 0; i + 3 < P.length; i += 3) {
        const ax = P[i], az = P[i + 2], bx = P[i + 3], bz = P[i + 5];
        if (!near(Math.min(ax, bx) - half, Math.min(az, bz) - half, Math.max(ax, bx) + half, Math.max(az, bz) + half)) continue;
        segs.push([ax, az, bx, bz, half]);
      }
    }
    for (const p of world.chunkParcels[k] || []) {
      const [a, b, c, d] = p.r;
      if (!near(a, b, c, d)) continue;
      if (p.kind === 'park') {
        const cx = (a + c) / 2, cz = (b + d) / 2;
        rects.push([a + (c - a) * 0.05, cz - 2, c - (c - a) * 0.05, cz + 2], [cx - 2, b + (d - b) * 0.05, cx + 2, d - (d - b) * 0.05]);
        discs.push([cx, cz, 6]);
      } else if (p.kind !== 'golf') rects.push([a, b, c, d]);
    }
  }
  for (const n of world.R.nodes) {
    if (n.x < x0 - 30 || n.x > x1 + 30 || n.z < z0 - 30 || n.z > z1 + 30) continue;
    let r = 6;
    for (const id of n.edges || []) { const e = world.R.roads[id]; if (e) r = Math.max(r, e.width / 2 + (e.sidewalk || 0) + 1.5); }
    discs.push([n.x, n.z, r]);
  }
  return { rects, segs, discs };
}

function blocked(B, x, z) {
  for (const r of B.rects) if (x > r[0] && x < r[2] && z > r[1] && z < r[3]) return true;
  for (const d of B.discs) if ((x - d[0]) ** 2 + (z - d[1]) ** 2 < d[2] * d[2]) return true;
  for (const s of B.segs) {
    const dx = s[2] - s[0], dz = s[3] - s[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / L2));
    const ex = s[0] + dx * t - x, ez = s[1] + dz * t - z;
    if (ex * ex + ez * ez < s[4] * s[4]) return true;
  }
  return false;
}

// tuft positions in a tile: [x, z, ...] (deterministic)
export function tileTufts(world, ti, tj, density = groundCoverSettings.density) {
  const x0 = ti * TILE, z0 = tj * TILE, x1 = x0 + TILE, z1 = z0 + TILE;
  const out = [];
  // quick reject: no grass at the tile corners or centre
  let any = 0;
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]) any += grassWeight(world, x, z);
  if (any < 0.2) return out;
  const B = tileBlockers(world, x0, z0, x1, z1);
  const n = Math.round(TILE * TILE * density);
  for (let k = 0; k < n; k++) {
    const x = x0 + h01(ti, tj, k * 2 + 1) * TILE, z = z0 + h01(ti, tj, k * 2 + 2) * TILE;
    const gwt = grassWeight(world, x, z);
    if (gwt < 0.96) continue; // the terrain blends to paving over 8 m: only grow on (nearly) pure lawn
    if (world.heightAt(x, z) < 0.35) continue; // beaches and water edges
    if (blocked(B, x, z)) continue;
    out.push(x, z);
  }
  return out;
}

// ---- geometry: 5 curved blades per tuft ----
function buildTileGeometry(world, ti, tj, tufts) {
  const n = tufts.length / 2, BL = 4;
  const pos = new Float32Array(n * BL * 3 * 3), gc = new Float32Array(n * BL * 3 * 3);
  let v = 0;
  for (let i = 0; i < n; i++) {
    const x = tufts[i * 2], z = tufts[i * 2 + 1], y = world.heightAt(x, z);
    const s = 0.7 + h01(ti * 7 + i, tj, 11) * 0.7;
    const flower = h01(i, ti * 13 + tj, 17) < 0.015 ? 1 + Math.floor(h01(i, tj, 19) * 3) : 0;
    for (let k = 0; k < BL; k++) {
      const a = h01(i, k, ti * 31 + tj) * Math.PI * 2, lean = 0.15 + h01(k, i, 23) * 0.35;
      const h = (0.2 + h01(i, k, 29) * 0.2) * s * (flower && k === 0 ? 1.6 : 1), w = 0.055 * s;
      const ox = Math.cos(a) * 0.09 * s, oz = Math.sin(a) * 0.09 * s;
      const px = -Math.sin(a) * w, pz = Math.cos(a) * w; // blade width across its lean direction
      const tx = x + ox + Math.cos(a) * lean * h, tz = z + oz + Math.sin(a) * lean * h;
      const P = [[x + ox - px, y, z + oz - pz], [x + ox + px, y, z + oz + pz], [tx, y + h, tz]];
      for (let c = 0; c < 3; c++) {
        pos.set(P[c], v * 3);
        gc[v * 3] = c === 2 ? 1 : 0;           // 0 at the root, 1 at the tip
        gc[v * 3 + 1] = c === 2 && k === 0 ? flower : 0;
        gc[v * 3 + 2] = h;
        v++;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('gc', new THREE.BufferAttribute(gc, 3));
  const nor = new Float32Array(pos.length); for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.computeBoundingSphere();
  return g;
}

function createGrassMaterial(radius) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const uR = { value: radius };
  m.userData.uRadius = uR;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = G.uTime; shader.uniforms.uRadius = uR; shader.uniforms.uWind = { value: 1 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 gc; uniform float uTime; uniform float uRadius; varying vec3 vGrassC; varying float vTip;\n${GLSL_NOISE}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 wp0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
        float dCam = length(wp0.xz - cameraPosition.xz);
        float fade = 1.0 - smoothstep(uRadius * 0.6, uRadius, dCam);
        // the same lawn colour as the terrain shader, a bit lighter at the tips
        vec2 p = wp0.xz;
        float n1 = fbm2(p * 0.08), big = fbm2(p * 0.006);
        vec3 grass = mix(vec3(0.19, 0.31, 0.09), vec3(0.34, 0.44, 0.16), n1);
        grass = mix(grass, vec3(0.42, 0.43, 0.18), smoothstep(0.55, 0.8, big) * 0.6);
        vTip = gc.x;
        vGrassC = grass * mix(0.88, 1.22, gc.x);
        if (gc.y > 0.5) vGrassC = gc.y < 1.5 ? vec3(0.95, 0.92, 0.82) : gc.y < 2.5 ? vec3(0.95, 0.8, 0.2) : vec3(0.65, 0.45, 0.85);
        // wind: tips sway with a travelling gust
        float gust = sin(uTime * 1.7 + p.x * 0.35 + p.y * 0.21) * 0.5 + 0.5;
        transformed.xz += gc.x * vec2(0.6, 0.35) * (0.04 + gust * 0.07);
        // shrink into the ground at range (no popping)
        transformed.y -= gc.x * gc.z * (1.0 - fade) + (1.0 - fade) * 0.03;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrassC; varying float vTip;')
      .replace('#include <map_fragment>', 'diffuseColor.rgb = vGrassC;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(0.75, 1.0, vTip);');
  };
  m.customProgramCacheKey = () => 'grass-v1';
  return m;
}

export class GroundCover {
  constructor(scene, world) {
    this.world = world;
    this.group = new THREE.Group(); this.group.name = 'ground-cover';
    scene.add(this.group);
    this.material = createGrassMaterial(groundCoverSettings.radius);
    this.tiles = new Map();
    this.stats = { tiles: 0, blades: 0 };
    this._queue = [];
  }

  setEnabled(on) {
    groundCoverSettings.enabled = on;
    if (!on) this.clear();
  }
  setDensity(d) { groundCoverSettings.density = d; this.clear(); }
  setRadius(r) { groundCoverSettings.radius = r; this.material.userData.uRadius.value = r; }
  clear() {
    for (const t of this.tiles.values()) if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); }
    this.tiles.clear(); this.stats.tiles = 0; this.stats.blades = 0;
  }

  // keep the tiles within the radius built (a couple of tiles per call), drop far ones
  update(camPos, budget = 2) {
    if (!groundCoverSettings.enabled) return;
    const R = groundCoverSettings.radius, ci = Math.floor(camPos.x / TILE), cj = Math.floor(camPos.z / TILE), rt = Math.ceil(R / TILE);
    const want = [];
    for (let j = cj - rt; j <= cj + rt; j++) for (let i = ci - rt; i <= ci + rt; i++) {
      const cx = (i + 0.5) * TILE, cz = (j + 0.5) * TILE, d = Math.hypot(cx - camPos.x, cz - camPos.z);
      if (d < R + TILE * 0.75) want.push([d, i, j]);
    }
    want.sort((a, b) => a[0] - b[0]);
    const keep = new Set();
    let built = 0;
    for (const [, i, j] of want) {
      const k = `${i},${j}`; keep.add(k);
      if (this.tiles.has(k) || built >= budget) continue;
      const tufts = tileTufts(this.world, i, j);
      let mesh = null;
      if (tufts.length) {
        mesh = new THREE.Mesh(buildTileGeometry(this.world, i, j, tufts), this.material);
        mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = true;
        this.group.add(mesh);
        this.stats.blades += tufts.length / 2 * 4;
      }
      this.tiles.set(k, { mesh, n: tufts.length / 2 });
      built++;
    }
    for (const [k, t] of this.tiles) {
      if (keep.has(k)) continue;
      if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); this.stats.blades -= t.n * 4; }
      this.tiles.delete(k);
    }
    this.stats.tiles = this.tiles.size;
  }
}
