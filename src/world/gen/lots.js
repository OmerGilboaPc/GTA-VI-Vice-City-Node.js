// Blocks, lots and building specifications for every district.
import { WORLD, GRID, ISLAND_AVENUES, ISLAND_STREET_Z, HIGHWAY_X, EXPRESSWAY_Z, ZONE_IDS, ZONE_KEYS, DOWNTOWN_CENTER, HEIGHTS_CENTER, ISLETS } from './layout.js';
import { RNG, hash2, fbm } from '../../core/rng.js';
import { clamp } from '../../core/math.js';
import { assignModels } from './modelLots.js';
import { styleHouses } from './houseStyles.js';

export const FACADE = { curtain: 0, punched: 1, ribbon: 2, deco: 3, warehouse: 4, house: 5, balcony: 6 };

const GLASS = [[0.30, 0.50, 0.56], [0.18, 0.30, 0.46], [0.50, 0.56, 0.62], [0.42, 0.36, 0.30], [0.22, 0.46, 0.46], [0.36, 0.42, 0.52]];
const WHITE = [[0.84, 0.83, 0.79], [0.80, 0.79, 0.76], [0.86, 0.85, 0.82], [0.74, 0.73, 0.70], [0.66, 0.66, 0.66], [0.58, 0.56, 0.54], [0.78, 0.74, 0.66], [0.70, 0.66, 0.60]];
const PASTEL = [[0.92, 0.66, 0.72], [0.62, 0.88, 0.78], [0.62, 0.78, 0.92], [0.94, 0.86, 0.56], [0.95, 0.74, 0.60], [0.78, 0.68, 0.92], [0.86, 0.86, 0.82], [0.70, 0.90, 0.88]];
const VIVID = [[0.95, 0.62, 0.38], [0.98, 0.84, 0.36], [0.35, 0.78, 0.76], [0.95, 0.50, 0.48], [0.62, 0.82, 0.48], [0.95, 0.70, 0.75], [0.55, 0.70, 0.92], [0.92, 0.88, 0.80]];
const ROOFS = [[0.70, 0.36, 0.24], [0.62, 0.30, 0.20], [0.40, 0.40, 0.42], [0.30, 0.31, 0.34], [0.78, 0.50, 0.32]];
const NEON = [0xff3fa4, 0x3ff0ff, 0xb04fff, 0x4fff9a, 0xff9a3f, 0xff4060, 0x40a0ff];

export function generateLots(T, R) {
  const { gw, res, minX, minZ } = WORLD;
  const idx = (x, z) => clamp(Math.round((z - minZ) / res), 0, WORLD.gh - 1) * gw + clamp(Math.round((x - minX) / res), 0, gw - 1);
  const sdAt = (x, z) => T.sd[idx(x, z)];
  const zoneAt = (x, z) => T.zone[idx(x, z)];
  const buildings = [];
  const parcels = []; // non-building parcels (parks, parking, courts, pools, golf)

  const exclusions = [
    [HIGHWAY_X - 18, -5000, HIGHWAY_X + 18, 3000],
    [HIGHWAY_X - 30, EXPRESSWAY_Z - 16, 1620, EXPRESSWAY_Z + 16],
  ];
  // road corridors that cut through blocks (rural / special roads)
  for (const r of R.roads) {
    if (r.type === 'rural' || r.type === 'causeway' || r.type === 'service') {
      const n = r.pts.length / 3;
      for (let i = 0; i < n; i += 2) {
        const x = r.pts[i * 3], z = r.pts[i * 3 + 2], w = r.width / 2 + 6;
        exclusions.push([x - w, z - w, x + w, z + w]);
      }
    }
  }
  const excluded = (x0, z0, x1, z1) => {
    for (const e of exclusions) if (x0 < e[2] && x1 > e[0] && z0 < e[3] && z1 > e[1]) return true;
    return false;
  };
  const landOK = (x0, z0, x1, z1, margin = 6) => {
    const pts = [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2], [(x0 + x1) / 2, z0], [(x0 + x1) / 2, z1], [x0, (z0 + z1) / 2], [x1, (z0 + z1) / 2]];
    for (const [x, z] of pts) if (sdAt(x, z) < margin) return false;
    return true;
  };

  let nextId = 0;
  function add(spec) {
    spec.id = nextId++;
    spec.y0 = WORLD.cityHeight;
    buildings.push(spec);
    return spec;
  }

  // ---------- spec builders ----------
  function tower(rng, x, z, w, d, h, district) {
    const r = rng.next();
    const glass = rng.pick(GLASS);
    const wall = (district === 'midbeach' || district === 'northbeach') && rng.chance(0.4) ? rng.pick(PASTEL) : rng.pick(WHITE);
    let shape = 'box', facade = FACADE.curtain;
    if (district === 'heights') {
      shape = rng.weighted([['wave', 0.24], ['slab', 0.34], ['stepped', 0.16], ['box', 0.16], ['rounded', 0.10]]);
      facade = shape === 'slab' ? FACADE.balcony : FACADE.curtain;
    } else if (district === 'downtown') {
      shape = rng.weighted([['box', 0.34], ['tiered', 0.26], ['rounded', 0.14], ['ellipse', 0.10], ['slab', 0.08], ['deco', 0.08]]);
      facade = shape === 'slab' ? FACADE.balcony : shape === 'deco' ? FACADE.deco : (r < 0.25 ? FACADE.ribbon : FACADE.curtain);
    } else {
      const beach = district === 'midbeach' || district === 'northbeach';
      shape = rng.weighted(beach ? [['box', 0.18], ['rounded', 0.18], ['slab', 0.38], ['wave', 0.16], ['stepped', 0.1]] : [['box', 0.4], ['rounded', 0.2], ['slab', 0.25], ['wave', 0.08], ['stepped', 0.07]]);
      facade = shape === 'slab' ? FACADE.balcony : (r < 0.3 ? FACADE.ribbon : FACADE.curtain);
    }
    if (shape === 'wave' || shape === 'ellipse') { w = Math.min(w, d * 1.6); d = Math.min(d, w * 1.2); }
    return {
      shape, x, z, w, d, rot: 0, h, floorH: rng.float(3.3, 3.9), facade, wall, glass, trim: rng.pick(WHITE),
      neon: rng.chance(0.35) ? rng.pick(NEON) : null, roof: 'flat', seed: rng.int(0, 1e6), district,
      podiumH: shape === 'tiered' || rng.chance(0.35) ? rng.float(8, 18) : 0,
      crown: rng.weighted([['lights', 0.4], ['helipad', 0.2], ['spire', 0.12], ['none', 0.28]]),
      pool: district === 'heights' || district === 'midbeach' ? rng.chance(0.5) : false,
    };
  }

  function midrise(rng, x, z, w, d, h, district, palette = WHITE) {
    const shape = rng.weighted([['box', 0.6], ['rounded', 0.15], ['deco', 0.25]]);
    const facade = shape === 'deco' ? FACADE.deco : rng.weighted([[FACADE.punched, 0.5], [FACADE.ribbon, 0.3], [FACADE.curtain, 0.2]]);
    return {
      shape, x, z, w, d, rot: 0, h, floorH: rng.float(3.2, 3.8), facade, wall: rng.pick(palette), glass: rng.pick(GLASS),
      trim: rng.pick(WHITE), neon: rng.chance(0.3) ? rng.pick(NEON) : null, roof: 'flat', seed: rng.int(0, 1e6), district,
      podiumH: 0, crown: rng.chance(0.2) ? 'lights' : 'none', shops: true,
    };
  }

  function decoHotel(rng, x, z, w, d, h, district) {
    return {
      shape: 'deco', x, z, w, d, rot: 0, h, floorH: 3.4, facade: FACADE.deco, wall: rng.pick(PASTEL), glass: rng.pick(GLASS),
      trim: rng.pick(PASTEL), neon: rng.pick(NEON), roof: 'flat', seed: rng.int(0, 1e6), district, podiumH: 0, crown: 'sign',
      shops: true, awning: true,
    };
  }

  function house(rng, x, z, w, d, district, facing) {
    const big = district === 'grove' || district === 'isles';
    const floors = big ? rng.int(1, 2) : rng.weighted([[1, 0.7], [2, 0.3]]);
    const palette = district === 'eastside' || district === 'callesol' ? VIVID : rng.chance(0.6) ? PASTEL : WHITE;
    return {
      shape: 'house', x, z, w, d, rot: 0, h: floors * 3.2 + 0.6, floorH: 3.2, facade: FACADE.house, wall: rng.pick(palette),
      glass: [0.25, 0.32, 0.38], trim: rng.pick(WHITE), neon: null, roof: rng.weighted([['hip', 0.6], ['gable', 0.25], ['flat', 0.15]]),
      roofColor: rng.pick(ROOFS), seed: rng.int(0, 1e6), district, podiumH: 0, crown: 'none', facing,
      pool: big ? rng.chance(0.8) : rng.chance(0.3),
    };
  }

  function warehouse(rng, x, z, w, d, district) {
    return {
      shape: 'warehouse', x, z, w, d, rot: 0, h: rng.float(7, 13), floorH: 4.5, facade: FACADE.warehouse,
      wall: rng.pick([[0.84, 0.84, 0.82], [0.74, 0.79, 0.84], [0.88, 0.84, 0.76], [0.72, 0.77, 0.72], [0.92, 0.92, 0.90]]),
      glass: [0.3, 0.35, 0.4], trim: [0.4, 0.4, 0.42], neon: null, roof: 'saw', seed: rng.int(0, 1e6), district, podiumH: 0, crown: 'none',
    };
  }

  // BSP split of a rectangle into lots
  function bsp(rng, x0, z0, x1, z1, minSize, out, depth = 0) {
    const w = x1 - x0, d = z1 - z0;
    if ((w < minSize * 2 && d < minSize * 2) || depth > 4 || (depth > 0 && rng.chance(0.18))) { out.push([x0, z0, x1, z1]); return; }
    const gap = 3;
    if (w > d && w >= minSize * 2) {
      const s = x0 + w * rng.float(0.38, 0.62);
      bsp(rng, x0, z0, s - gap / 2, z1, minSize, out, depth + 1); bsp(rng, s + gap / 2, z0, x1, z1, minSize, out, depth + 1);
    } else if (d >= minSize * 2) {
      const s = z0 + d * rng.float(0.38, 0.62);
      bsp(rng, x0, z0, x1, s - gap / 2, minSize, out, depth + 1); bsp(rng, x0, s + gap / 2, x1, z1, minSize, out, depth + 1);
    } else out.push([x0, z0, x1, z1]);
  }

  function perimeterHouses(rng, x0, z0, x1, z1, district, lotW, depth, setback) {
    const out = [];
    const w = x1 - x0, d = z1 - z0;
    // two rows along the longer axis, facing the streets
    if (w >= d) {
      const n = Math.max(1, Math.floor(w / lotW)), lw = w / n;
      for (let i = 0; i < n; i++) {
        out.push({ r: [x0 + i * lw, z0, x0 + (i + 1) * lw, z0 + Math.min(depth, d / 2)], facing: 'n' });
        out.push({ r: [x0 + i * lw, z1 - Math.min(depth, d / 2), x0 + (i + 1) * lw, z1], facing: 's' });
      }
    } else {
      const n = Math.max(1, Math.floor(d / lotW)), lw = d / n;
      for (let i = 0; i < n; i++) {
        out.push({ r: [x0, z0 + i * lw, x0 + Math.min(depth, w / 2), z0 + (i + 1) * lw], facing: 'w' });
        out.push({ r: [x1 - Math.min(depth, w / 2), z0 + i * lw, x1, z0 + (i + 1) * lw], facing: 'e' });
      }
    }
    for (const o of out) {
      const [a, b, c, e] = o.r;
      const lw2 = c - a, ld = e - b;
      const hw = Math.min(lw2 - 4, rng.float(10, 16) * (district === 'grove' || district === 'isles' ? 1.5 : 1));
      const hd = Math.min(ld - setback - 4, rng.float(10, 14) * (district === 'grove' || district === 'isles' ? 1.4 : 1));
      if (hw < 6 || hd < 6) continue;
      let cx = (a + c) / 2, cz = (b + e) / 2;
      if (o.facing === 'n') cz = b + setback + hd / 2;
      if (o.facing === 's') cz = e - setback - hd / 2;
      if (o.facing === 'w') cx = a + setback + hw / 2;
      if (o.facing === 'e') cx = c - setback - hw / 2;
      const bw = o.facing === 'n' || o.facing === 's' ? hw : hd, bd = o.facing === 'n' || o.facing === 's' ? hd : hw;
      if (!landOK(cx - bw / 2, cz - bd / 2, cx + bw / 2, cz + bd / 2, 4) || excluded(cx - bw / 2, cz - bd / 2, cx + bw / 2, cz + bd / 2)) continue;
      const hs = add(house(rng, cx, cz, bw, bd, district, o.facing));
      hs.lot = o.r;
    }
  }

  function processBlock(bx0, bz0, bx1, bz1, district, seed) {
    const rng = new RNG(seed);
    const inset = 13;
    let x0 = bx0 + inset, z0 = bz0 + inset, x1 = bx1 - inset, z1 = bz1 - inset;
    if (x1 - x0 < 20 || z1 - z0 < 20) return;
    if (!landOK(x0, z0, x1, z1, 2)) {
      // partially on land: try shrinking toward the land
      let ok = false;
      for (let s = 0; s < 3 && !ok; s++) {
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        x0 = (x0 + cx) / 2 + (x0 - cx) * 0.25; x1 = (x1 + cx) / 2 + (x1 - cx) * 0.25;
        z0 = (z0 + cz) / 2 + (z0 - cz) * 0.25; z1 = (z1 + cz) / 2 + (z1 - cz) * 0.25;
        ok = landOK(x0, z0, x1, z1, 2);
      }
      if (!ok || x1 - x0 < 18 || z1 - z0 < 18) return;
    }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const special = rng.next();
    const parkChance = { downtown: 0.05, heights: 0.08, design: 0.07, callesol: 0.06, eastside: 0.08, suburbs: 0.06, grove: 0.12, industrial: 0.03, north: 0.06, deco: 0.03, midbeach: 0.05, northbeach: 0.14 }[district] ?? 0.05;
    if (special < parkChance && !excluded(x0, z0, x1, z1)) {
      parcels.push({ kind: district === 'northbeach' ? 'golf' : rng.chance(0.25) ? 'court' : 'park', r: [x0, z0, x1, z1], district, seed: rng.int(0, 1e6) });
      return;
    }
    if (special < parkChance + 0.04 && ['downtown', 'design', 'callesol', 'eastside', 'north'].includes(district) && !excluded(x0, z0, x1, z1)) {
      parcels.push({ kind: 'parking', r: [x0, z0, x1, z1], district, seed: rng.int(0, 1e6) });
      return;
    }

    if (district === 'downtown' || district === 'heights') {
      const lots = []; bsp(rng, x0, z0, x1, z1, district === 'downtown' ? 32 : 40, lots);
      const ctr = district === 'downtown' ? DOWNTOWN_CENTER : HEIGHTS_CENTER;
      for (const l of lots) {
        const lw = l[2] - l[0], ld = l[3] - l[1];
        if (lw < 14 || ld < 14 || excluded(l[0], l[1], l[2], l[3])) continue;
        const lx = (l[0] + l[2]) / 2, lz = (l[1] + l[3]) / 2;
        const dist = Math.hypot(lx - ctr[0], lz - ctr[1]);
        const fall = clamp(1 - dist / (district === 'downtown' ? 950 : 700), 0.12, 1);
        const h = Math.max(24, (district === 'downtown' ? 45 : 40) + Math.pow(rng.next(), 1.4) * (district === 'downtown' ? 215 : 150) * fall);
        const margin = rng.float(2, 7);
        const w = lw - margin * 2, d = ld - margin * 2;
        if (rng.chance(0.08)) { parcels.push({ kind: 'plaza', r: l, district, seed: rng.int(0, 1e6) }); continue; }
        if (h < 50 && rng.chance(0.4)) add(midrise(rng, lx, lz, w, d, h, district));
        else add(tower(rng, lx, lz, w, d, h, district));
      }
      return;
    }
    if (district === 'design' || district === 'north' && rng.chance(0.35)) {
      const lots = []; bsp(rng, x0, z0, x1, z1, 28, lots);
      for (const l of lots) {
        const lw = l[2] - l[0], ld = l[3] - l[1];
        if (lw < 12 || ld < 12 || excluded(l[0], l[1], l[2], l[3])) continue;
        const lx = (l[0] + l[2]) / 2, lz = (l[1] + l[3]) / 2;
        const h = rng.float(10, district === 'design' ? 55 : 22);
        if (rng.chance(0.15)) add(warehouse(rng, lx, lz, lw - 2, ld - 2, district));
        else add(midrise(rng, lx, lz, lw - 2, ld - 2, h, district, rng.chance(0.4) ? VIVID : WHITE));
      }
      return;
    }
    if (district === 'callesol') {
      // strips of shops & apartments with no setback
      const lots = [];
      const w = x1 - x0, d = z1 - z0, lotW = rng.float(15, 24);
      const n = Math.max(1, Math.floor(w / lotW)), lw = w / n, depth = Math.min(32, d / 2 - 2);
      for (let i = 0; i < n; i++) {
        lots.push([x0 + i * lw, z0, x0 + (i + 1) * lw, z0 + depth, 'n']);
        lots.push([x0 + i * lw, z1 - depth, x0 + (i + 1) * lw, z1, 's']);
      }
      for (const l of lots) {
        if (excluded(l[0], l[1], l[2], l[3]) || !landOK(l[0], l[1], l[2], l[3], 3)) continue;
        const lx = (l[0] + l[2]) / 2, lz = (l[1] + l[3]) / 2;
        const s = midrise(rng, lx, lz, l[2] - l[0] - 1, l[3] - l[1] - 1, rng.float(6, 15), district, VIVID);
        s.shape = rng.chance(0.2) ? 'deco' : 'box'; s.facade = s.shape === 'deco' ? FACADE.deco : FACADE.punched; s.awning = true; s.facing = l[4];
        add(s);
      }
      return;
    }
    if (district === 'industrial') {
      const lots = []; bsp(rng, x0, z0, x1, z1, 40, lots);
      for (const l of lots) {
        if (excluded(l[0], l[1], l[2], l[3])) continue;
        const lx = (l[0] + l[2]) / 2, lz = (l[1] + l[3]) / 2;
        if (rng.chance(0.2)) parcels.push({ kind: 'yard', r: l, district, seed: rng.int(0, 1e6) });
        else add(warehouse(rng, lx, lz, l[2] - l[0] - 4, l[3] - l[1] - 4, district));
      }
      return;
    }
    if (district === 'eastside') {
      if (rng.chance(0.3)) {
        const lots = []; bsp(rng, x0, z0, x1, z1, 26, lots);
        for (const l of lots) {
          if (excluded(l[0], l[1], l[2], l[3])) continue;
          const lx = (l[0] + l[2]) / 2, lz = (l[1] + l[3]) / 2;
          const s = rng.chance(0.3) ? warehouse(rng, lx, lz, l[2] - l[0] - 3, l[3] - l[1] - 3, district) : midrise(rng, lx, lz, l[2] - l[0] - 3, l[3] - l[1] - 3, rng.float(4, 9), district, VIVID);
          s.shops = true; add(s);
        }
      } else perimeterHouses(rng, x0, z0, x1, z1, district, 19, 42, 6);
      return;
    }
    if (district === 'suburbs' || district === 'grove' || district === 'north') {
      if (district === 'grove' && rng.chance(0.12)) {
        add(tower(rng, cx, cz, Math.min(45, x1 - x0 - 10), Math.min(40, z1 - z0 - 10), rng.float(30, 90), district));
        return;
      }
      if (district === 'north' && rng.chance(0.2)) { // strip mall
        add(midrise(rng, cx, z0 + 20, x1 - x0 - 6, 26, 6, district, PASTEL)).shops = true;
        parcels.push({ kind: 'parking', r: [x0, z0 + 36, x1, z1], district, seed: rng.int(0, 1e6) });
        return;
      }
      perimeterHouses(rng, x0, z0, x1, z1, district, district === 'grove' ? 33 : 22, district === 'grove' ? 48 : 44, 7);
      return;
    }
  }

  // ---------- mainland blocks ----------
  const avenues = [], streets = [];
  for (let x = GRID.avenueX0; x <= GRID.avenueX1; x += GRID.step) avenues.push(x);
  for (let z = GRID.streetZ0; z <= GRID.streetZ1; z += GRID.step) streets.push(z);
  for (let i = 0; i + 1 < avenues.length; i++) for (let j = 0; j + 1 < streets.length; j++) {
    const x0 = avenues[i], x1 = avenues[i + 1], z0 = streets[j], z1 = streets[j + 1];
    const zk = ZONE_KEYS[zoneAt((x0 + x1) / 2, (z0 + z1) / 2)];
    if (!['downtown', 'heights', 'design', 'callesol', 'eastside', 'suburbs', 'grove', 'industrial', 'north'].includes(zk)) continue;
    processBlock(x0, z0, x1, z1, zk, (hash2(i, j, 7) * 1e9) | 0);
  }
  // blocks east of the last avenue up to the bay (waterfront strip)
  for (let j = 0; j + 1 < streets.length; j++) {
    const x0 = 625, z0 = streets[j], z1 = streets[j + 1];
    const zk = ZONE_KEYS[zoneAt(x0 + 60, (z0 + z1) / 2)];
    if (zk === 'heights' || zk === 'design' || zk === 'grove' || zk === 'north') processBlock(x0, z0, x0 + 125, z1, zk, (hash2(99, j, 7) * 1e9) | 0);
  }

  // ---------- barrier island ----------
  const iz = []; for (let z = ISLAND_STREET_Z.z0; z <= ISLAND_STREET_Z.z1; z += GRID.step) iz.push(z);
  const iav = [1500, ...ISLAND_AVENUES];
  for (let i = 0; i + 1 < iav.length; i++) for (let j = 0; j + 1 < iz.length; j++) {
    const x0 = iav[i], x1 = iav[i + 1], z0 = iz[j], z1 = iz[j + 1];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const zk = ZONE_KEYS[zoneAt(cx, cz)];
    if (!['deco', 'midbeach', 'northbeach'].includes(zk)) continue;
    const rng = new RNG((hash2(i + 50, j, 3) * 1e9) | 0);
    const inset = i === 0 ? 4 : 12;
    let bx0 = x0 + inset, bx1 = x1 - 12, bz0 = z0 + 12, bz1 = z1 - 12;
    if (i === 0) { // west waterfront strip: shrink to land
      while (bx0 < bx1 - 20 && sdAt(bx0, cz) < 8) bx0 += 8;
    }
    if (bx1 - bx0 < 18 || !landOK(bx0, bz0, bx1, bz1, 3) || excluded(bx0, bz0, bx1, bz1)) continue;
    if (zk === 'northbeach' && rng.chance(0.25)) { parcels.push({ kind: 'golf', r: [bx0, bz0, bx1, bz1], district: zk, seed: rng.int(0, 1e6) }); continue; }
    if (zk === 'deco' && cz > 950) {
      add(tower(rng, (bx0 + bx1) / 2, (bz0 + bz1) / 2, bx1 - bx0 - 6, bz1 - bz0 - 6, rng.float(70, 160), 'heights'));
      continue;
    }
    if (zk === 'deco') {
      // Art Deco hotels: two to three per block, facing Ocean Drive / avenues
      const n = rng.int(2, 3), lw = (bz1 - bz0) / n;
      for (let k = 0; k < n; k++) {
        const lz0 = bz0 + k * lw, lz1 = lz0 + lw - 2;
        const h = x1 === 1990 ? rng.float(11, 26) : rng.float(9, 22);
        add(decoHotel(rng, (bx0 + bx1) / 2, (lz0 + lz1) / 2, bx1 - bx0 - 2, lz1 - lz0, h, zk));
      }
      continue;
    }
    // mid / north beach resorts & condos: one or two slender slabs per block with pool decks
    const n = rng.chance(0.55) ? 2 : 1, bw = bx1 - bx0, bd = bz1 - bz0;
    for (let k = 0; k < n; k++) {
      const h = zk === 'midbeach' ? rng.float(30, 130) : rng.float(25, 100);
      const along = rng.chance(0.5);
      const w = along ? Math.min(bw - 8, rng.float(40, 70)) : rng.float(24, 34);
      const d = along ? rng.float(22, 32) : Math.min(bd / n - 6, rng.float(40, 64));
      const cz = n === 1 ? (bz0 + bz1) / 2 + rng.float(-0.15, 0.15) * bd : bz0 + bd * (k === 0 ? 0.27 : 0.73);
      const cx = (bx0 + bx1) / 2 + (bw - w) * rng.float(-0.3, 0.3);
      const s = tower(rng, cx, cz, w, Math.min(d, bd / n - 4), h, zk);
      s.pool = true;
      add(s);
    }
  }
  // beachfront hotels east of Ocean Drive are avoided (that's the beach). North of Ocean Drive's
  // end, resorts sit directly on the dune line.
  for (let j = 0; j + 1 < iz.length; j++) {
    const z0 = iz[j] + 14, z1 = iz[j + 1] - 14, cz = (z0 + z1) / 2;
    const zk = ZONE_KEYS[zoneAt(2000, cz)];
    if (zk !== 'midbeach' && zk !== 'northbeach') continue;
    const rng = new RNG((hash2(j, 77, 1) * 1e9) | 0);
    const bx0 = 2004, bx1 = bx0 + rng.float(30, 46);
    if (!landOK(bx0, z0, bx1, z1, 6) || T.dOcean[idx(bx1, cz)] < 90) continue;
    const s = tower(rng, (bx0 + bx1) / 2, cz, bx1 - bx0, z1 - z0, rng.float(40, 140), zk);
    s.pool = true; add(s);
  }

  // ---------- islets (mansions) & keys (stilt houses / cottages) ----------
  ISLETS.forEach((e, ei) => {
    const [ex, ez, rx, rz, rot, kind] = e;
    if (kind === 'sandbar') return;
    const rng = new RNG(1000 + ei);
    const n = Math.floor((rx * rz) / (kind === 'keys' ? 2600 : 3200));
    let placed = 0;
    for (let t = 0; t < n * 6 && placed < n; t++) {
      const a = rng.float(0, Math.PI * 2), rr = Math.sqrt(rng.next()) * 0.8;
      const lx = Math.cos(a) * rx * rr, lz = Math.sin(a) * rz * rr;
      const x = ex + lx * Math.cos(rot) - lz * Math.sin(rot), z = ez + lx * Math.sin(rot) + lz * Math.cos(rot);
      const w = kind === 'keys' ? rng.float(9, 13) : rng.float(18, 28), d = kind === 'keys' ? rng.float(8, 12) : rng.float(16, 24);
      if (!landOK(x - w / 2 - 3, z - d / 2 - 3, x + w / 2 + 3, z + d / 2 + 3, 4) || excluded(x - w / 2 - 6, z - d / 2 - 6, x + w / 2 + 6, z + d / 2 + 6)) continue;
      let clash = false;
      for (let q = buildings.length - 1; q >= 0 && q > buildings.length - 60; q--) {
        const b = buildings[q];
        if (Math.abs(b.x - x) < (b.w + w) / 2 + 6 && Math.abs(b.z - z) < (b.d + d) / 2 + 6) { clash = true; break; }
      }
      if (clash) continue;
      const s = house(rng, x, z, w, d, kind === 'keys' ? 'keys' : 'isles', 'n');
      if (kind === 'keys') { s.stilts = rng.chance(0.5); s.wall = rng.pick(PASTEL); }
      s.y0 = 0; // resolved later from terrain
      add(s); placed++;
    }
  });

  // swap suitable lots for modelled buildings
  assignModels(buildings);
  // house architectural styles (seed-driven post-pass: no RNG draws, footprints unchanged)
  styleHouses(buildings);

  // final ground heights from terrain
  for (const b of buildings) {
    const h = T.height[idx(b.x, b.z)];
    b.y0 = Math.max(0.3, Math.min(h, WORLD.cityHeight + 0.5));
    if (b.y0 < WORLD.cityHeight - 0.1) b.y0 = Math.max(0.4, h);
  }
  return { buildings, parcels };
}
