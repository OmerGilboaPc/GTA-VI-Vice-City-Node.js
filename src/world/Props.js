// Street furniture, beach props, pools, parcels, docks (per chunk) and global landmarks.
import * as THREE from 'three';
import { GeoBuilder, PART, rectLoop, ellipseLoop, roundedRectLoop } from './buildings/GeoBuilder.js';
import { buildDetail } from './buildings/BuildingFactory.js';
import { houseYard, poolCage, yardSettings } from './buildings/HouseYard.js';
import { dressChunk, dressingSettings } from './StreetDressing.js';
import { RNG, hash2 } from '../core/rng.js';
import { G } from '../render/globals.js';
import { GLSL_NOISE } from '../render/shaderLib.js';
import { WORLD, ZONE_IDS } from './gen/layout.js';
import { GROUND } from './gen/terrain.js';

const C = {
  pole: [0.32, 0.33, 0.35], white: [0.95, 0.95, 0.93], wood: [0.55, 0.4, 0.26], darkWood: [0.38, 0.27, 0.17],
  asphalt: [0.12, 0.12, 0.13], grass: [0.22, 0.42, 0.14], court: [0.18, 0.38, 0.62], courtOut: [0.72, 0.32, 0.22],
  black: [0.05, 0.05, 0.06], red: [0.85, 0.12, 0.12], yellow: [0.95, 0.78, 0.12], lifeguard: [[0.98, 0.55, 0.65], [0.45, 0.85, 0.85], [1.0, 0.85, 0.35], [0.6, 0.55, 0.95], [0.55, 0.9, 0.55]],
  umbrella: [[0.95, 0.3, 0.4], [0.2, 0.7, 0.8], [1, 0.85, 0.2], [0.95, 0.95, 0.95], [0.3, 0.5, 0.9], [0.95, 0.55, 0.2]],
};

// ---------- materials ----------
export function createPoolMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x4fd8e8, roughness: 0.05, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = G.uTime; s.uniforms.uNight = G.uNight;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform float uTime; uniform float uNight;\n${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `
        vec2 q = vWP.xz;
        float c = pow(1.0 - abs(sin(vnoise(q * 0.9 + uTime * 0.6) * 6.283 + vnoise(q * 1.7 - uTime * 0.5) * 3.0)), 6.0);
        diffuseColor.rgb = mix(vec3(0.10, 0.62, 0.78), vec3(0.75, 1.0, 1.0), c * 0.6);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.05, 0.45, 0.6) * uNight * 1.2 + diffuseColor.rgb * 0.12;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float e = 0.15; vec2 qq = vWP.xz * 1.4 + uTime * 0.4;
        vec3 pn = normalize(vec3(vnoise(qq + vec2(e,0.0)) - vnoise(qq), 4.0, vnoise(qq + vec2(0.0,e)) - vnoise(qq)));
        normal = normalize((viewMatrix * vec4(pn, 0.0)).xyz);`);
  };
  m.customProgramCacheKey = () => 'pool-v1';
  return m;
}

export function createLightPoolMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: G.uNight },
    vertexShader: `attribute vec3 lcol; varying vec2 vUv; varying vec3 vCol; void main(){ vUv = uv; vCol = lcol; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uNight; varying vec2 vUv; varying vec3 vCol; void main(){ float d = length(vUv - 0.5) * 2.0; float a = pow(max(1.0 - d, 0.0), 2.2); gl_FragColor = vec4(vCol * a * uNight * 1.2, 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  });
}

// ---------- prop primitives ----------
function streetLamp(gb, x, y, z, heading, tall = 9) {
  gb.setParams({ wall: C.pole, emis: [1.0, 0.78, 0.5] });
  gb.box(x, y, z, 0.22, tall, 0.22, PART.metal);
  const ax = Math.sin(heading), az = Math.cos(heading);
  gb.box(x + ax * 1.2, y + tall - 0.15, z + az * 1.2, Math.abs(ax) * 2.4 + 0.12, 0.12, Math.abs(az) * 2.4 + 0.12, PART.metal);
  gb.box(x + ax * 2.4, y + tall - 0.35, z + az * 2.4, 0.7, 0.25, 0.7, PART.metal);
  gb.box(x + ax * 2.4, y + tall - 0.42, z + az * 2.4, 0.5, 0.08, 0.5, PART.lamp);
}

function trafficSignal(gb, node, world) {
  // poles at two opposite corners with arms over the road, heads for both axes
  let hw = 0; for (const e of node.edges) hw = Math.max(hw, world.R.roads[e].width / 2);
  const y = node.y;
  for (const [sx, sz] of [[1, 1], [-1, -1]]) {
    const px = node.x + sx * (hw + 1.2), pz = node.z + sz * (hw + 1.2);
    gb.setParams({ wall: [0.2, 0.2, 0.22], extra: 0 });
    gb.box(px, y, pz, 0.28, 6.2, 0.28, PART.metal);
    // arm along x (over N-S traffic? arm spans the E-W road)
    const armLen = hw + 0.5;
    gb.box(px - sx * armLen / 2, y + 5.9, pz, armLen, 0.18, 0.18, PART.metal);
    gb.box(px, y + 5.9, pz - sz * armLen / 2, 0.18, 0.18, armLen, PART.metal);
    // heads: facing traffic on the arm road
    const heads = [[px - sx * armLen * 0.7, pz, 1], [px, pz - sz * armLen * 0.7, 0]];
    for (const [hx, hz, axis] of heads) {
      gb.setParams({ wall: [0.08, 0.08, 0.09], extra: 0 });
      gb.box(hx, y + 4.6, hz, 0.45, 1.3, 0.45, PART.metal);
      for (let c = 0; c < 3; c++) {
        gb.setParams({ extra: axis * 3 + c + 1 });
        const ly = y + 5.55 - c * 0.4;
        gb.box(hx, ly, hz, 0.5, 0.26, 0.5, PART.signal);
      }
    }
  }
  gb.setParams({ extra: 0 });
}

function bench(gb, x, y, z, rot) {
  gb.setParams({ wall: C.wood });
  gb.box(x, y + 0.42, z, 1.8, 0.08, 0.5, PART.plain, PART.plain, rot);
  gb.setParams({ wall: C.pole });
  gb.box(x, y, z, 1.6, 0.42, 0.08, PART.metal, PART.metal, rot);
}

function palmUmbrella(gb, x, y, z, rng) {
  gb.setParams({ wall: C.white });
  gb.box(x, y, z, 0.07, 2.3, 0.07, PART.plain);
  gb.setParams({ wall: rng.pick(C.umbrella) });
  const r = 1.4, top = y + 2.5;
  const ring = ellipseLoop(x, z, r, r, 8);
  for (let i = 0; i < 8; i++) {
    const a = ring[i], b = ring[(i + 1) % 8];
    gb.poly([[x, top, z], [a[0], top - 0.45, a[1]], [b[0], top - 0.45, b[1]]], PART.plain);
  }
}
function lounger(gb, x, y, z, rot, rng) {
  gb.setParams({ wall: rng.chance(0.5) ? C.white : rng.pick(C.umbrella) });
  gb.box(x, y + 0.25, z, 0.65, 0.12, 1.9, PART.plain, PART.plain, rot);
  const c = Math.cos(rot), s = Math.sin(rot);
  const P = (lx, ly, lz) => [x + lx * c - lz * s, y + ly, z + lx * s + lz * c];
  gb.poly([P(-0.32, 0.37, -0.95), P(0.32, 0.37, -0.95), P(0.32, 0.95, -0.45), P(-0.32, 0.95, -0.45)], PART.plain);
}
function lifeguardTower(gb, x, y, z, rng, facing) {
  gb.setParams({ wall: C.white });
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) gb.box(x + sx * 1.3, y - 0.5, z + sz * 1.3, 0.18, 2.8, 0.18, PART.plain);
  gb.box(x, y + 2.2, z, 4.2, 0.2, 4.2, PART.plain);
  // ramp
  gb.poly([[x + facing * 2.1, y + 2.25, z - 0.6], [x + facing * 2.1, y + 2.25, z + 0.6], [x + facing * 6, y + 0.05, z + 0.6], [x + facing * 6, y + 0.05, z - 0.6]], PART.plain);
  const col = rng.pick(C.lifeguard);
  gb.setParams({ wall: col, glass: [0.25, 0.4, 0.5], style: 1, spacing: 1.2, floorH: 2.6, top: 255, gfH: 0 });
  gb.prism(roundedRectLoop(x, z, 3.0, 3.0, 0.9, 3), y + 2.4, y + 4.8, PART.facade, { convex: true });
  gb.setParams({ wall: rng.pick(C.lifeguard) });
  gb.poly([[x - 1.8, y + 4.8, z - 1.8], [x + 1.8, y + 4.8, z - 1.8], [x + 1.8, y + 4.8, z + 1.8], [x - 1.8, y + 4.8, z + 1.8]], PART.plain);
  gb.setParams({ wall: C.red });
  gb.box(x, y + 4.8, z, 0.06, 2.0, 0.06, PART.plain);
  gb.box(x + 0.4, y + 6.3, z, 0.8, 0.5, 0.04, PART.plain);
}

function poolAt(gb, pool, x, y, z, w, d) {
  gb.setParams({ wall: [0.88, 0.86, 0.8] });
  gb.box(x, y - 0.3, z, w + 2.4, 0.42, d + 2.4, PART.plain);
  const loop = rectLoop(x, z, w, d);
  pool.prism(loop, y - 1.4, y + 0.06, PART.plain, { convex: true });
}

function containerStack(gb, x, y, z, rot, n, rng) {
  const cols = [[0.75, 0.2, 0.15], [0.15, 0.4, 0.7], [0.2, 0.55, 0.3], [0.85, 0.6, 0.15], [0.55, 0.55, 0.58], [0.6, 0.25, 0.5], [0.9, 0.9, 0.9]];
  for (let i = 0; i < n; i++) {
    gb.setParams({ wall: rng.pick(cols) });
    gb.box(x, y + i * 2.6, z, 2.45, 2.55, 12.1, PART.metal, PART.metal, rot);
  }
}

function plane(gb, x, y, z, rot, scale, livery) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const L = 40 * scale, R = 2.1 * scale;
  gb.setParams({ wall: C.white });
  const loop = ellipseLoop(0, 0, R, R, 10);
  // fuselage as a rotated prism: build along local z
  const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  const seg = 6;
  for (let i = 0; i < seg; i++) {
    const z0 = -L / 2 + (L * i) / seg, z1 = z0 + L / seg;
    const t0 = 1 - Math.pow(Math.abs(z0) / (L / 2), 6) * 0.65, t1 = 1 - Math.pow(Math.abs(z1) / (L / 2), 6) * 0.65;
    for (let k = 0; k < loop.length; k++) {
      const a = loop[k], b = loop[(k + 1) % loop.length];
      const n = [a[0] * c, a[1], -a[0] * s];
      gb.quad(P(a[0] * t0, a[1] * t0 + R, z0), P(b[0] * t0, b[1] * t0 + R, z0), P(b[0] * t1, b[1] * t1 + R, z1), P(a[0] * t1, a[1] * t1 + R, z1), n, [0, 0, 1, 0, 1, 1, 0, 1], PART.plain);
    }
  }
  gb.setParams({ wall: livery });
  // wings & tail
  const wing = (span, chord, zc, yc) => {
    gb.poly([P(-span, yc, zc - chord * 0.2), P(span, yc, zc - chord * 0.2), P(span * 0.3, yc, zc + chord), P(-span * 0.3, yc, zc + chord)], PART.plain);
  };
  wing(17 * scale, 7 * scale, -1 * scale, R * 0.7);
  wing(6 * scale, 3 * scale, -L / 2 + 3 * scale, R * 1.6);
  gb.poly([P(0, R * 1.8, -L / 2 + 1), P(0, R * 1.8 + 7 * scale, -L / 2 + 0.5), P(0, R * 1.8 + 7 * scale, -L / 2 + 3 * scale), P(0, R * 1.8, -L / 2 + 8 * scale)], PART.plain);
  gb.setParams({ wall: [0.6, 0.6, 0.62] });
  for (const sx of [-1, 1]) gb.box(...P(sx * 6 * scale, R * 0.3, 1 * scale).slice(0, 1), y + R * 0.1, P(sx * 6 * scale, 0, 1 * scale)[2], 1.6 * scale, 1.6 * scale, 3.5 * scale, PART.metal);
}

// The pool beside a building, if it has one: [x, y, z, w, d] (water size; the deck adds 1.2 m
// round it). Deterministic, shared by the props and the grass ground cover.
export function buildingPool(world, b) {
  if (!b.pool) return null;
  const prng = new RNG(b.seed + 5);
  if (b.shape === 'house') {
    const back = { n: [0, 1], s: [0, -1], e: [-1, 0], w: [1, 0] }[b.facing] || [0, 1];
    const px = b.x + back[0] * (b.w / 2 + 5), pz = b.z + back[1] * (b.d / 2 + 5);
    if (world.T.sd[world.idx(px, pz)] <= 3) return null;
    return [px, b.y0, pz, back[0] ? 4 : prng.float(6, 9), back[0] ? prng.float(6, 9) : 4];
  }
  const side = prng.chance(0.5) ? 1 : -1;
  const px = b.x + side * (b.w / 2 + 9), pz = b.z;
  const key = world.chunkKey(b.x, b.z);
  const occupied = (world.chunkBuildings[key] || []).some((o) => o !== b && Math.abs(o.x - px) < o.w / 2 + 8 && Math.abs(o.z - pz) < o.d / 2 + 10);
  if (occupied || world.T.sd[world.idx(px, pz)] <= 4) return null;
  return [px, b.y0, pz, 9, Math.min(22, b.d * 0.7)];
}

// ---------- per-chunk detail props ----------
const NOCOL = { addBox() {}, addCircle() {}, addWall() {}, addDeck() {} };
export function buildChunkProps(world, ci, cj, mats, opts = {}) {
  const { x0, z0, x1, z1 } = world.chunkBounds(ci, cj);
  const key = world.chunkKey((x0 + x1) / 2, (z0 + z1) / 2);
  const inC = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
  const gb = new GeoBuilder(), pool = new GeoBuilder();
  const rng = new RNG(ci * 1000 + cj);
  const pools = [];
  // collision for props is registered once per chunk (chunks can be rebuilt)
  world._propCol ??= new Set();
  const col = world._propCol.has(key) ? NOCOL : world.collision;
  world._propCol.add(key);

  // building details
  for (const b of world.chunkBuildings[key]) {
    buildDetail(gb, b, 0, opts.kitLevel ?? 0);
    if (b.shape === 'house') houseYard(yardSettings.enabled ? gb : new GeoBuilder(), b, col);
    gb.setParams({ mat: [255, 255] }); // props after this point use procedural shading
    const p = buildingPool(world, b);
    if (p) {
      pools.push(p);
      // Florida screen enclosure over some back-yard pools
      if (b.shape === 'house' && yardSettings.enabled && (((b.seed * 2654435761) >>> 0) / 4294967296) < 0.45) poolCage(gb, ...p);
    }
  }
  for (const p of pools) poolAt(gb, pool, ...p);

  // street lamps & light pools
  const lp = world.P.lights, lightPool = { p: [], uv: [], c: [], i: [] };
  for (const i of world.chunkLights[key]) {
    const x = lp[i], y = lp[i + 1], z = lp[i + 2], hd = lp[i + 3];
    streetLamp(gb, x, y + (lp[i + 4] ? 0.95 : 0.15), z, hd, lp[i + 4] ? 8 : 9);
    const ax = Math.sin(hd), az = Math.cos(hd);
    const cx = x + ax * 2.4, cz = z + az * 2.4, r = 9;
    const b = lightPool.p.length / 3;
    const yy = y + 0.2;
    lightPool.p.push(cx - r, yy, cz - r, cx + r, yy, cz - r, cx + r, yy, cz + r, cx - r, yy, cz + r);
    lightPool.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let k = 0; k < 4; k++) lightPool.c.push(0.55, 0.42, 0.26);
    lightPool.i.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  // traffic signals
  for (const n of world.R.nodes) if (n.signal && inC(n.x, n.z)) trafficSignal(gb, n, world);

  // utility poles and power lines, hydrants, street-name signs
  dressChunk(dressingSettings.enabled ? gb : new GeoBuilder(), world, key, inC, col); // collision either way

  // benches & bins along urban sidewalks
  for (const r of world.chunkRoads[key]) {
    if (r.sidewalk < 3 || r.hasDeck) continue;
    const n = r.pts.length / 3;
    for (let i = 3; i < n - 3; i += 5) {
      const x = r.pts[i * 3], z = r.pts[i * 3 + 2];
      if (!inC(x, z) || hash2(i, r.id, 21) > 0.35) continue;
      const dx = r.pts[(i + 1) * 3] - x, dz = r.pts[(i + 1) * 3 + 2] - z, L = Math.hypot(dx, dz) || 1;
      const nx = -dz / L, nz = dx / L, side = hash2(i, r.id, 3) < 0.5 ? 1 : -1;
      const off = r.width / 2 + r.sidewalk - 0.6;
      const bx = x + nx * off * side, bz = z + nz * off * side, y = r.pts[i * 3 + 1] + 0.16;
      if (hash2(i, r.id, 5) < 0.6) bench(gb, bx, y, bz, Math.atan2(dx, dz) + Math.PI / 2);
      else { gb.setParams({ wall: [0.15, 0.3, 0.22] }); gb.prism(ellipseLoop(bx, bz, 0.3, 0.3, 8), y, y + 0.95, PART.plain, { convex: true }); }
    }
  }

  // parcels
  for (const p of world.chunkParcels[key]) buildParcel(gb, pool, world, p, col);

  // beach props
  const zoneBeach = new Set([ZONE_IDS.deco, ZONE_IDS.midbeach, ZONE_IDS.northbeach, ZONE_IDS.keys, ZONE_IDS.grove]);
  for (let z = z0 + 3; z < z1; z += 7) for (let x = x0 + 3; x < x1; x += 7) {
    const k = world.idx(x, z);
    if (world.T.ground[k] !== GROUND.sand || world.T.sd[k] < 6 || !zoneBeach.has(world.T.zone[k])) continue;
    const dO = world.T.dOcean[k];
    const h = hash2(x | 0, z | 0, 44);
    const y = world.heightAt(x, z);
    if (dO > 18 && dO < 62 && h < 0.14) {
      const r2 = new RNG((h * 1e6) | 0);
      palmUmbrella(gb, x, y, z, r2);
      lounger(gb, x + 1.6, y, z + 0.3, 0, r2);
      if (r2.chance(0.6)) lounger(gb, x - 1.6, y, z - 0.2, 0, r2);
    }
    if (Math.abs(((z % 260) + 260) % 260 - 130) < 3.5 && dO > 34 && dO < 42) {
      const r2 = new RNG((x * 7 + z) | 0);
      lifeguardTower(gb, x, y, z, r2, -1);
    }
    if (h > 0.997 && dO > 40 && dO < 70) { // volleyball net
      gb.setParams({ wall: C.white });
      gb.box(x, y, z - 4.5, 0.1, 2.5, 0.1, PART.plain); gb.box(x, y, z + 4.5, 0.1, 2.5, 0.1, PART.plain);
      gb.setParams({ wall: [0.1, 0.1, 0.1] }); gb.box(x, y + 1.6, z, 0.03, 0.9, 9, PART.plain);
    }
  }

  // docks
  for (const d of world.P.docks) if (inC(d.x, d.z)) buildDock(gb, world, d, col);

  const group = new THREE.Group();
  if (!gb.empty) { const m = new THREE.Mesh(gb.build(), mats.facade); m.castShadow = true; m.receiveShadow = true; group.add(m); }
  if (!pool.empty) { const m = new THREE.Mesh(pool.build(), mats.pool); m.receiveShadow = true; group.add(m); }
  if (lightPool.i.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lightPool.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(lightPool.uv, 2));
    g.setAttribute('lcol', new THREE.Float32BufferAttribute(lightPool.c, 3));
    g.setIndex(lightPool.i);
    const m = new THREE.Mesh(g, mats.lightPool); m.renderOrder = 2; group.add(m);
  }
  return group;
}

function buildDock(gb, world, d, col) {
  const { x, z, dx, dz, len } = d;
  const px = -dz, pz = dx;
  const deckY = 1.4;
  gb.setParams({ wall: C.wood });
  const w = d.type === 'pier' ? 5 : 3.2;
  const ex = x + dx * len, ez = z + dz * len;
  gb.poly([[x - px * w / 2, deckY, z - pz * w / 2], [x + px * w / 2, deckY, z + pz * w / 2], [ex + px * w / 2, deckY, ez + pz * w / 2], [ex - px * w / 2, deckY, ez - pz * w / 2]], PART.plain);
  gb.setParams({ wall: C.darkWood });
  for (let t = 0; t <= len; t += 6) for (const s of [-1, 1]) {
    gb.box(x + dx * t + px * s * w / 2, -3, z + dz * t + pz * s * w / 2, 0.35, deckY + 3.9, 0.35, PART.plain);
  }
  if (d.type === 'pier') {
    // railings + lamps + a hut at the end
    gb.setParams({ wall: C.white });
    for (const s of [-1, 1]) {
      const ax = x + px * s * w / 2, az = z + pz * s * w / 2;
      gb.poly([[ax, deckY + 1.0, az], [ax + dx * len, deckY + 1.0, az + dz * len], [ax + dx * len, deckY + 1.1, az + dz * len], [ax, deckY + 1.1, az]].map((p) => p), PART.plain);
    }
    for (let t = 20; t < len; t += 30) streetLamp(gb, x + dx * t + px * 2.2, deckY, z + dz * t + pz * 2.2, Math.atan2(-px, -pz), 5);
    gb.setParams({ wall: [0.95, 0.75, 0.55], glass: [0.3, 0.4, 0.5], style: 1, spacing: 2, floorH: 3, top: 255, gfH: 0 });
    gb.prism(rectLoop(ex, ez, 8, 8), deckY, deckY + 3.4, PART.facade, { convex: true });
    col.addBox(ex, ez, 8, 8, 0, deckY, deckY + 3.4);
  } else {
    // marina finger piers
    for (let t = 12; t < len - 4; t += 14) for (const s of [-1, 1]) {
      const bx = x + dx * t, bz = z + dz * t;
      gb.setParams({ wall: C.wood });
      gb.poly([[bx, deckY - 0.05, bz], [bx + dx * 2, deckY - 0.05, bz + dz * 2], [bx + dx * 2 + px * s * 14, deckY - 0.05, bz + dz * 2 + pz * s * 14], [bx + px * s * 14, deckY - 0.05, bz + pz * s * 14]], PART.plain);
    }
  }
}

function buildParcel(gb, pool, world, p, col) {
  const [x0, z0, x1, z1] = p.r, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  const y = world.heightAt(cx, cz) + 0.02;
  const rng = new RNG(p.seed);
  if (p.kind === 'court') {
    gb.setParams({ wall: C.courtOut });
    gb.box(cx, y - 0.2, cz, Math.min(w, 34), 0.24, Math.min(d, 20), PART.plain);
    gb.setParams({ wall: C.court });
    gb.box(cx, y - 0.2, cz, 28, 0.26, 15, PART.plain);
    gb.setParams({ wall: C.white });
    for (const s of [-1, 1]) {
      gb.box(cx + s * 13.8, y + 0.07, cz, 0.08, 0.01, 15, PART.plain);
      gb.prism(ellipseLoop(cx + s * 11, cz, 1.8, 1.8, 14), y + 0.065, y + 0.07, PART.plain, { convex: true });
      // hoop
      gb.setParams({ wall: C.pole }); gb.box(cx + s * 14.6, y, cz, 0.18, 3.9, 0.18, PART.metal);
      gb.setParams({ wall: C.white }); gb.box(cx + s * 13.9, y + 2.9, cz, 0.06, 1.05, 1.8, PART.plain);
      gb.setParams({ wall: [0.95, 0.4, 0.1] }); gb.prism(ellipseLoop(cx + s * 13.55, cz, 0.24, 0.24, 8), y + 3.03, y + 3.06, PART.plain, { convex: true });
      gb.setParams({ wall: C.white });
    }
    gb.box(cx, y + 0.07, cz, 0.08, 0.01, 15, PART.plain);
    // fence
    gb.setParams({ wall: [0.4, 0.42, 0.44] });
    for (const [a, b, c2, e] of [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]]) {
      gb.poly([[a, y, b], [c2, y, e], [c2, y + 3.2, e], [a, y + 3.2, b]], PART.metal);
    }
  } else if (p.kind === 'parking' || p.kind === 'gas') {
    gb.setParams({ wall: C.asphalt });
    gb.box(cx, y - 0.25, cz, w, 0.3, d, PART.plain);
    gb.setParams({ wall: C.white });
    if (p.kind === 'parking') {
      for (let x = x0 + 2.6; x < x1 - 2; x += 3.2) for (const zz of [z0 + 6, z1 - 6]) gb.box(x, y + 0.06, zz, 0.1, 0.01, 5, PART.plain);
    } else {
      // gas station: canopy, pumps, store, sign
      const cw = Math.min(30, w - 10), cd = Math.min(16, d - 20);
      gb.setParams({ wall: C.white });
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) gb.box(cx + sx * cw * 0.35, y, cz + sz * cd * 0.3, 0.5, 5.4, 0.5, PART.plain);
      gb.setParams({ wall: [0.1, 0.55, 0.35], emis: [0.2, 1, 0.5] });
      gb.box(cx, y + 5.4, cz, cw, 1.1, cd, PART.solid);
      gb.box(cx, y + 5.35, cz, cw * 0.95, 0.05, cd * 0.95, PART.lamp);
      gb.setParams({ wall: [0.92, 0.92, 0.9], emis: [1, 0.3, 0.2] });
      for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) {
        gb.box(cx + sx * cw * 0.3, y, cz + sz * cd * 0.18, 0.9, 1.8, 0.6, PART.plain);
        col.addBox(cx + sx * cw * 0.3, cz + sz * cd * 0.18, 1.2, 1.0, 0, y, y + 1.8);
      }
      const sx = cx, sz = z1 - 9;
      gb.setParams({ wall: [0.95, 0.93, 0.85], glass: [0.3, 0.45, 0.5], style: 1, spacing: 3, floorH: 4, top: 255, gfH: 4 });
      gb.prism(rectLoop(sx, sz, Math.min(22, w - 6), 12), y - 1, y + 4.2, PART.facade, { convex: true });
      col.addBox(sx, sz, Math.min(22, w - 6), 12, 0, y - 1, y + 4.2);
      gb.setParams({ wall: C.pole }); gb.box(x0 + 3, y, z0 + 3, 0.5, 12, 0.5, PART.metal);
      gb.setParams({ wall: [0.1, 0.5, 0.3], emis: [0.2, 1.0, 0.45] }); gb.box(x0 + 3, y + 10, z0 + 3, 4.5, 3, 0.5, PART.solid);
      gb.box(x0 + 3, y + 10.2, z0 + 2.7, 3.8, 2.4, 0.1, PART.neon);
    }
  } else if (p.kind === 'park' || p.kind === 'plaza') {
    gb.setParams({ wall: [0.78, 0.74, 0.66] });
    gb.box(cx, y - 0.25, cz, w * 0.9, 0.3, 3, PART.plain);
    gb.box(cx, y - 0.25, cz, 3, 0.3, d * 0.9, PART.plain);
    // fountain
    gb.setParams({ wall: [0.85, 0.84, 0.8] });
    gb.prism(ellipseLoop(cx, cz, 5, 5, 20), y - 0.2, y + 0.6, PART.plain, { convex: true });
    pool.prism(ellipseLoop(cx, cz, 4.5, 4.5, 20), y - 0.2, y + 0.45, PART.plain, { convex: true });
    gb.box(cx, y, cz, 0.6, 2.2, 0.6, PART.plain);
    for (let i = 0; i < 4; i++) bench(gb, cx + (i < 2 ? 1 : -1) * 9, y, cz + (i % 2 ? 1 : -1) * 3, Math.PI / 2);
  } else if (p.kind === 'yard') {
    for (let i = 0; i < 6; i++) containerStack(gb, rng.float(x0 + 8, x1 - 8), y, rng.float(z0 + 8, z1 - 8), rng.chance(0.5) ? 0 : Math.PI / 2, rng.int(1, 3), rng);
  } else if (p.kind === 'golf') {
    gb.setParams({ wall: [0.85, 0.8, 0.6] });
    gb.prism(ellipseLoop(cx + w * 0.2, cz, 6, 4, 14), y - 0.2, y + 0.03, PART.plain, { convex: true });
    gb.setParams({ wall: C.white }); gb.box(cx - w * 0.2, y, cz, 0.05, 2.2, 0.05, PART.plain);
    gb.setParams({ wall: C.red }); gb.box(cx - w * 0.2 + 0.3, y + 1.9, cz, 0.6, 0.35, 0.02, PART.plain);
  }
}

// ---------- global landmarks ----------
export function buildLandmarks(world, mats) {
  const gb = new GeoBuilder();
  const group = new THREE.Group();
  const anim = [];
  const col = world.collision;
  const rng = new RNG(31337);

  // Ferris wheel "Solara Star" in Bayfront Park
  {
    const cx = 712, cz = -540, cy = 36, R = 30;
    gb.setParams({ wall: [0.9, 0.9, 0.92] });
    for (const s of [-1, 1]) {
      gb.poly([[cx - 14, 2, cz + s * 3.2], [cx - 11, 2, cz + s * 3.2], [cx + 0.6, cy, cz + s * 3.2], [cx - 0.6, cy, cz + s * 3.2]], PART.metal);
      gb.poly([[cx + 11, 2, cz + s * 3.2], [cx + 14, 2, cz + s * 3.2], [cx + 0.6, cy, cz + s * 3.2], [cx - 0.6, cy, cz + s * 3.2]], PART.metal);
    }
    col.addBox(cx, cz, 30, 8, 0, 0, 8);
    const wb = new GeoBuilder();
    const N = 40;
    for (const s of [-1, 1]) for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      wb.setParams({ wall: [0.92, 0.92, 0.95], emis: [[1, 0.2, 0.6], [0.2, 0.9, 1], [1, 0.8, 0.2]][i % 3] });
      const p0 = [Math.cos(a0) * R, Math.sin(a0) * R], p1 = [Math.cos(a1) * R, Math.sin(a1) * R];
      wb.poly([[p0[0], p0[1], s * 2.5], [p1[0], p1[1], s * 2.5], [p1[0] * 1.03, p1[1] * 1.03, s * 2.5], [p0[0] * 1.03, p0[1] * 1.03, s * 2.5]], PART.metal);
      if (i % 2 === 0) wb.box(p0[0] * 1.04, p0[1] * 1.04 - 0.15, s * 2.6, 0.3, 0.3, 0.3, PART.neon);
    }
    wb.setParams({ wall: [0.85, 0.86, 0.9] });
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      for (const s of [-1, 1]) wb.poly([[0, -0.15, s * 2.4], [0, 0.15, s * 2.4], [Math.cos(a) * R, Math.sin(a) * R + 0.15, s * 2.4], [Math.cos(a) * R, Math.sin(a) * R - 0.15, s * 2.4]], PART.metal);
    }
    const wheel = new THREE.Mesh(wb.build(), mats.facade);
    wheel.position.set(cx, cy, cz);
    group.add(wheel);
    // gondolas (counter-rotated so they hang)
    const gondGB = new GeoBuilder();
    gondGB.setParams({ wall: [0.95, 0.95, 0.97], glass: [0.4, 0.55, 0.65], style: 0, spacing: 1, floorH: 2.4, top: 255, gfH: 0 });
    gondGB.prism(roundedRectLoop(0, 0, 2.6, 2.4, 0.8, 3), -2.6, 0, PART.facade, { convex: true });
    const gondGeo = gondGB.build();
    const gondolas = new THREE.InstancedMesh(gondGeo, mats.facade, 20);
    group.add(gondolas);
    anim.push((t) => {
      const ang = t * 0.035;
      wheel.rotation.z = ang;
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2 + ang;
        m4.makeTranslation(cx + Math.cos(a) * R, cy + Math.sin(a) * R, cz);
        gondolas.setMatrixAt(i, m4);
      }
      gondolas.instanceMatrix.needsUpdate = true;
    });
  }

  // Bayfront arena with light-strip skin
  {
    const cx = 708, cz = -330;
    gb.setParams({ wall: [0.82, 0.83, 0.86], glass: [0.3, 0.4, 0.5], style: 2, spacing: 3, floorH: 4, top: 255, gfH: 6, emis: [0.3, 0.9, 1.0] });
    gb.prism(ellipseLoop(cx, cz, 48, 36, 40), 0, 8, PART.facade, { convex: true, smooth: true });
    gb.setParams({ wall: [0.75, 0.76, 0.8] });
    gb.walls(ellipseLoop(cx, cz, 46, 34, 40), 8, 30, PART.solid, { convex: true, smooth: true });
    gb.cap(ellipseLoop(cx, cz, 46, 34, 40), 30, true, PART.roof);
    // diagonal light strips approximated with stepped neon segments
    const loop = ellipseLoop(cx, cz, 46.3, 34.3, 80);
    for (let k = 0; k < 12; k++) {
      gb.setParams({ emis: k % 3 === 0 ? [1.0, 0.6, 0.2] : [0.3, 0.9, 1.0] });
      const start = Math.floor(rng.next() * 80), steps = 14, dir = rng.chance(0.5) ? 1 : -1;
      for (let s = 0; s < steps; s++) {
        const a = loop[(start + s * dir + 160) % 80], b = loop[(start + (s + 1) * dir + 160) % 80];
        const y0 = 9 + (s / steps) * 20, y1 = 9 + ((s + 1) / steps) * 20;
        gb.poly([[a[0], y0, a[1]], [b[0], y1, b[1]], [b[0], y1 + 0.35, b[1]], [a[0], y0 + 0.35, a[1]]], PART.neon);
      }
    }
    col.addBox(cx, cz, 92, 68, 0, -2, 31);
  }

  // Port Island: gantry cranes, containers, cruise ship
  {
    for (let i = 0; i < 5; i++) {
      const x = 1262, z = 300 + i * 75;
      gb.setParams({ wall: i % 2 ? [0.85, 0.25, 0.2] : [0.15, 0.45, 0.75] });
      for (const [sx, sz] of [[-8, -9], [8, -9], [-8, 9], [8, 9]]) gb.box(x + sx, 2, z + sz, 1.2, 44, 1.2, PART.metal);
      gb.box(x + 15, 44, z - 9, 70, 2.5, 2, PART.metal); gb.box(x + 15, 44, z + 9, 70, 2.5, 2, PART.metal);
      gb.box(x, 50, z, 4, 8, 20, PART.metal);
      gb.setParams({ emis: [1, 0.1, 0.1] }); gb.box(x + 49, 46.5, z, 0.6, 0.6, 0.6, PART.lamp);
      col.addBox(x, z, 18, 20, 0, 2, 46);
    }
    for (let gx = 0; gx < 6; gx++) for (let gz = 0; gz < 4; gz++) {
      const x = 1060 + gx * 30, z = 330 + gz * 85;
      if (Math.abs(z - 500) < 25) continue;
      for (let r = 0; r < 4; r++) containerStack(gb, x + r * 2.6 - 4, 2, z, 0, rng.int(1, 4), rng);
      col.addBox(x, z, 12, 13, 0, 2, 13);
    }
    // cruise ship docked on the north side
    const sx = 980, sz = 190, L = 280, W = 34;
    gb.setParams({ wall: [0.96, 0.96, 0.97] });
    const hull = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; hull.push([sx - L / 2 + t * L, sz - W / 2 * Math.min(1, Math.sin(t * Math.PI) * 2.2)]); }
    for (let i = 12; i >= 0; i--) { const t = i / 12; hull.push([sx - L / 2 + t * L, sz + W / 2 * Math.min(1, Math.sin(t * Math.PI) * 2.2)]); }
    gb.prism(hull, -8, 14, PART.solid, {});
    gb.setParams({ wall: [0.12, 0.22, 0.45] });
    gb.walls(hull.map(([x, z]) => [x + (x - sx) * 0.002, sz + (z - sz) * 1.004]), -8, 2, PART.solid, {});
    gb.setParams({ wall: [0.97, 0.97, 0.98], glass: [0.25, 0.35, 0.45], style: 2, spacing: 2.2, floorH: 3, top: 255, gfH: 0 });
    for (let d = 0; d < 6; d++) {
      const len = L * (0.72 - d * 0.06), off = -10 - d * 3;
      gb.prism(roundedRectLoop(sx + off, sz, len, W - 4 - d * 1.5, 6, 3), 14 + d * 3.2, 17.2 + d * 3.2, PART.facade, { convex: true });
    }
    gb.setParams({ wall: [0.85, 0.15, 0.3] });
    gb.prism(roundedRectLoop(sx - 70, sz, 14, 9, 3, 3), 33, 42, PART.solid, { convex: true });
    col.addBox(sx, sz, L, W, 0, -8, 34);
  }

  // Airport: runways, terminal, tower, hangars, planes
  {
    gb.setParams({ wall: [0.16, 0.16, 0.17] });
    for (const [rx, z0, z1, wdt] of [[-2900, -2150, 150, 60], [-2500, -1900, -200, 45]]) {
      gb.box(rx, 0.5, (z0 + z1) / 2, wdt, 1.7, z1 - z0, PART.plain);
      gb.setParams({ wall: C.white });
      for (let z = z0 + 40; z < z1 - 40; z += 60) gb.box(rx, 2.21, z, 1.2, 0.01, 30, PART.plain);
      for (const s of [-1, 1]) gb.box(rx + s * (wdt / 2 - 1.5), 2.21, (z0 + z1) / 2, 0.8, 0.01, z1 - z0 - 10, PART.plain);
      for (let k = -3; k <= 3; k++) { gb.box(rx + k * 6, 2.21, z0 + 15, 3, 0.01, 22, PART.plain); gb.box(rx + k * 6, 2.21, z1 - 15, 3, 0.01, 22, PART.plain); }
      gb.setParams({ wall: [0.16, 0.16, 0.17] });
    }
    gb.box(-2700, 0.5, -1000, 400, 1.7, 30, PART.plain); // taxiway
    gb.box(-2700, 0.5, -400, 400, 1.7, 30, PART.plain);
    gb.box(-2340, 0.5, -900, 260, 1.7, 900, PART.plain); // apron
    gb.setParams({ wall: [0.94, 0.94, 0.95], glass: [0.28, 0.45, 0.55], style: 0, spacing: 2, floorH: 5, top: 255, gfH: 0 });
    gb.prism(roundedRectLoop(-2215, -900, 50, 600, 12, 4), 0, 18, PART.facade, { convex: true });
    gb.setParams({ wall: [0.9, 0.9, 0.92] });
    gb.poly([[-2245, 19.5, -1210], [-2185, 19.5, -1210], [-2185, 21.5, -590], [-2245, 21.5, -590]], PART.metal);
    col.addBox(-2215, -900, 50, 600, 0, 0, 22);
    gb.setParams({ wall: [0.92, 0.92, 0.94], glass: [0.2, 0.35, 0.45] });
    gb.prism(ellipseLoop(-2300, -1450, 4, 4, 16), 0, 52, PART.solid, { convex: true, smooth: true });
    gb.setParams({ style: 0, spacing: 1.2, floorH: 4, top: 255 });
    gb.prism(ellipseLoop(-2300, -1450, 8, 8, 16), 52, 60, PART.facade, { convex: true, smooth: true });
    gb.setParams({ emis: [1, 0.1, 0.1] }); gb.box(-2300, 60, -1450, 0.8, 4, 0.8, PART.lamp);
    col.addBox(-2300, -1450, 10, 10, 0, 0, 62);
    for (let i = 0; i < 3; i++) {
      const hz = -1900 + i * 110, hx = -2330;
      gb.setParams({ wall: [0.7, 0.72, 0.75], glass: [0.3, 0.3, 0.3], style: 4, spacing: 6, floorH: 6, top: 255, gfH: 0 });
      gb.walls(rectLoop(hx, hz, 70, 60), 0, 16, PART.facade, { convex: true });
      gb.setParams({ wall: [0.6, 0.62, 0.66] });
      for (let k = 0; k < 8; k++) {
        const a0 = (k / 8) * Math.PI, a1 = ((k + 1) / 8) * Math.PI;
        gb.poly([[hx - 35, 16 + Math.sin(a0) * 8, hz - 30 + (1 - Math.cos(a0)) * 30], [hx + 35, 16 + Math.sin(a0) * 8, hz - 30 + (1 - Math.cos(a0)) * 30], [hx + 35, 16 + Math.sin(a1) * 8, hz - 30 + (1 - Math.cos(a1)) * 30], [hx - 35, 16 + Math.sin(a1) * 8, hz - 30 + (1 - Math.cos(a1)) * 30]], PART.metal);
      }
      col.addBox(hx, hz, 70, 60, 0, 0, 24);
    }
    const liveries = [[0.85, 0.2, 0.45], [0.15, 0.5, 0.8], [0.95, 0.6, 0.15], [0.2, 0.7, 0.55]];
    for (let i = 0; i < 4; i++) {
      const px = -2310, pz = -1150 + i * 120;
      plane(gb, px, 2.2, pz, Math.PI / 2, 1, liveries[i]);
      col.addBox(px, pz, 40, 34, 0, 2, 12);
    }
  }

  // Sawgrass Speedway
  {
    const cx = -2700, cz = -3500, rx = 300, rz = 150;
    const outer = ellipseLoop(cx, cz, rx + 12, rz + 12, 64), inner = ellipseLoop(cx, cz, rx - 12, rz - 12, 64);
    const yy = world.heightAt(cx, cz) + 0.3;
    gb.setParams({ wall: [0.14, 0.14, 0.15] });
    for (let i = 0; i < 64; i++) {
      const a = outer[i], b = outer[(i + 1) % 64], c2 = inner[(i + 1) % 64], d = inner[i];
      gb.poly([[a[0], yy, a[1]], [b[0], yy, b[1]], [c2[0], yy, c2[1]], [d[0], yy, d[1]]], PART.plain);
    }
    gb.setParams({ wall: C.white });
    gb.walls(ellipseLoop(cx, cz, rx + 13, rz + 13, 64), yy - 1, yy + 1.2, PART.solid, { convex: true, smooth: true });
    gb.setParams({ wall: [0.7, 0.7, 0.72], glass: [0.3, 0.35, 0.4], style: 2, spacing: 3, floorH: 4, top: 255, gfH: 0 });
    for (let k = 0; k < 4; k++) {
      const sx2 = cx - 180 + k * 120;
      gb.prism(rectLoop(sx2, cz - rz - 45, 100, 28), yy - 1, yy + 14, PART.facade, { convex: true });
      col.addBox(sx2, cz - rz - 45, 100, 28, 0, yy - 1, yy + 14);
    }
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2, lx = cx + Math.cos(a) * (rx + 30), lz = cz + Math.sin(a) * (rz + 30);
      gb.setParams({ wall: C.pole, emis: [1, 1, 0.95] });
      gb.box(lx, yy, lz, 0.8, 30, 0.8, PART.metal); gb.box(lx, yy + 30, lz, 6, 2, 1, PART.lamp);
    }
    world.speedway = { cx, cz, rx, rz, y: yy };
  }

  // Lighthouse on Last Key + radio towers
  {
    const lx = 2560, lz = 4500, ly = Math.max(0.5, world.heightAt(lx, lz));
    for (let s = 0; s < 8; s++) {
      gb.setParams({ wall: s % 2 ? [0.85, 0.12, 0.12] : [0.96, 0.96, 0.96] });
      gb.walls(ellipseLoop(lx, lz, 3.2 - s * 0.15, 3.2 - s * 0.15, 16), ly + s * 4, ly + (s + 1) * 4, PART.solid, { convex: true, smooth: true });
    }
    gb.setParams({ emis: [1, 0.95, 0.7] });
    gb.prism(ellipseLoop(lx, lz, 2.2, 2.2, 12), ly + 32, ly + 35, PART.lamp, { convex: true });
    gb.setParams({ wall: C.black });
    gb.prism(ellipseLoop(lx, lz, 2.6, 2.6, 12), ly + 35, ly + 36, PART.metal, { convex: true });
    col.addCircle(lx, lz, 3.3, ly, ly + 36);
    for (const [tx, tz] of [[-1500, -4300], [-3200, 2600], [300, 2300]]) {
      const ty = world.heightAt(tx, tz);
      gb.setParams({ wall: [0.85, 0.3, 0.25] });
      for (let s = 0; s < 10; s++) gb.box(tx, ty + s * 12, tz, 1.4 - s * 0.1, 12, 1.4 - s * 0.1, PART.metal);
      gb.setParams({ emis: [1, 0.05, 0.05] }); gb.box(tx, ty + 120, tz, 1, 1, 1, PART.lamp);
      col.addCircle(tx, tz, 1, ty, ty + 120);
    }
  }

  // Highway billboards
  {
    for (const r of world.R.roads) {
      if (r.type !== 'highway' && r.type !== 'causeway') continue;
      const n = r.pts.length / 3;
      if (n < 12 || hash2(r.id, 3, 9) > 0.35) continue;
      const i = n >> 1, x = r.pts[i * 3], z = r.pts[i * 3 + 2], y = world.heightAt(x, z);
      const dx = r.pts[i * 3 + 3] - x, dz = r.pts[i * 3 + 5] - z, L = Math.hypot(dx, dz) || 1;
      const nx = -dz / L, nz = dx / L, off = r.width / 2 + 9;
      const bx = x + nx * off, bz = z + nz * off;
      if (world.T.sd[world.idx(bx, bz)] < 3) continue;
      const near = world.chunkBuildings[world.chunkKey(bx, bz)].some((b) => Math.abs(b.x - bx) < b.w / 2 + 8 && Math.abs(b.z - bz) < b.d / 2 + 8);
      if (near) continue;
      gb.setParams({ wall: C.pole });
      gb.box(bx, y, bz, 0.8, 14, 0.8, PART.metal);
      const rot = Math.atan2(dx, dz);
      gb.setParams({ wall: [0.2, 0.2, 0.22] });
      gb.box(bx, y + 13.5, bz, 14.4, 6.4, 0.6, PART.metal, PART.metal, -rot);
      const c = Math.cos(-rot), s = Math.sin(-rot);
      for (const side of [-1, 1]) {
        const ox = -s * 0.32 * side, oz = c * 0.32 * side;
        const P = (u, v) => [bx + ox + c * u, y + 13.5 + v, bz + oz + s * u];
        gb.quad(P(-7, 0.2), P(7, 0.2), P(7, 6.2), P(-7, 6.2), [ox * 3, 0, oz * 3], [0, 0, 14, 0, 14, 6, 0, 6], PART.billboard);
      }
      col.addCircle(bx, bz, 0.6, y, y + 20);
    }
  }

  const mesh = new THREE.Mesh(gb.build(), mats.facade);
  mesh.castShadow = true; mesh.receiveShadow = true;
  group.add(mesh);
  group.userData.animate = (t) => { for (const f of anim) f(t); };
  return group;
}

// Night-time far lights: every street lamp as a glowing point (cheap city glow from afar)
export function buildLampPoints(world) {
  const lp = world.P.lights;
  const pos = [];
  for (let i = 0; i < lp.length; i += 5) {
    const hd = lp[i + 3];
    pos.push(lp[i] + Math.sin(hd) * 2.4, lp[i + 1] + 8.6, lp[i + 2] + Math.cos(hd) * 2.4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uNight: G.uNight, uScale: { value: 600 } },
    vertexShader: `uniform float uScale; varying float vFade; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); float d = -mv.z; gl_PointSize = clamp(uScale * 1.4 / d, 1.5, 6.0); vFade = smoothstep(120.0, 300.0, d); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uNight; varying float vFade; void main(){ vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(c)); gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * a * uNight * vFade * 2.5, 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

export { WORLD };
