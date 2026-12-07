// Builds the heightmap, zone map, ground-type map and water-type map.
import { WORLD, MAINLAND, BARRIER_ISLAND, PORT_ISLAND, ISLETS, RIVER, BAY_POLY, DISTRICT_RECTS, ZONE_IDS } from './layout.js';
import { fbm, valueNoise } from '../../core/rng.js';
import { pointInPoly, clamp, smoothstep, lerp } from '../../core/math.js';

export const GROUND = { grass: 0, sand: 1, pavement: 2, mud: 3, dryGrass: 4, rock: 5, tarmac: 6 };
export const WATER = { land: 0, ocean: 1, bay: 2, river: 3, swamp: 4 };

function fillPoly(mask, poly, value) {
  const { gw, gh, res, minX, minZ } = WORLD;
  let pzMin = Infinity, pzMax = -Infinity;
  for (const p of poly) { pzMin = Math.min(pzMin, p[1]); pzMax = Math.max(pzMax, p[1]); }
  const j0 = Math.max(0, Math.floor((pzMin - minZ) / res)), j1 = Math.min(gh - 1, Math.ceil((pzMax - minZ) / res));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const z = minZ + j * res;
    xs.length = 0;
    for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
      const [xi, zi] = poly[i], [xk, zk] = poly[k];
      if ((zi > z) !== (zk > z)) xs.push(xi + ((z - zi) / (zk - zi)) * (xk - xi));
    }
    xs.sort((a, b) => a - b);
    for (let n = 0; n + 1 < xs.length; n += 2) {
      const a = Math.max(0, Math.ceil((xs[n] - minX) / res)), b = Math.min(gw - 1, Math.floor((xs[n + 1] - minX) / res));
      for (let i = a; i <= b; i++) mask[j * gw + i] = value;
    }
  }
}

function fillEllipse(mask, cx, cz, rx, rz, rot, value) {
  const { gw, gh, res, minX, minZ } = WORLD;
  const r = Math.max(rx, rz) + res;
  const i0 = Math.max(0, Math.floor((cx - r - minX) / res)), i1 = Math.min(gw - 1, Math.ceil((cx + r - minX) / res));
  const j0 = Math.max(0, Math.floor((cz - r - minZ) / res)), j1 = Math.min(gh - 1, Math.ceil((cz + r - minZ) / res));
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = minX + i * res - cx, dz = minZ + j * res - cz;
    const lx = dx * c + dz * s, lz = -dx * s + dz * c;
    if ((lx * lx) / (rx * rx) + (lz * lz) / (rz * rz) <= 1) mask[j * gw + i] = value;
  }
}

// Two-pass chamfer distance transform. src: 1 = feature cells (distance 0).
function distanceTransform(isFeature, out) {
  const { gw, gh, res } = WORLD;
  const INF = 1e9, a = res, b = res * Math.SQRT2;
  for (let k = 0; k < gw * gh; k++) out[k] = isFeature[k] ? 0 : INF;
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const k = j * gw + i; let v = out[k];
    if (i > 0) v = Math.min(v, out[k - 1] + a);
    if (j > 0) {
      v = Math.min(v, out[k - gw] + a);
      if (i > 0) v = Math.min(v, out[k - gw - 1] + b);
      if (i < gw - 1) v = Math.min(v, out[k - gw + 1] + b);
    }
    out[k] = v;
  }
  for (let j = gh - 1; j >= 0; j--) for (let i = gw - 1; i >= 0; i--) {
    const k = j * gw + i; let v = out[k];
    if (i < gw - 1) v = Math.min(v, out[k + 1] + a);
    if (j < gh - 1) {
      v = Math.min(v, out[k + gw] + a);
      if (i < gw - 1) v = Math.min(v, out[k + gw + 1] + b);
      if (i > 0) v = Math.min(v, out[k + gw - 1] + b);
    }
    out[k] = v;
  }
}

export function districtAt(x, z) {
  for (const r of DISTRICT_RECTS) if (x >= r[1] && x < r[3] && z >= r[2] && z < r[4]) return r[0];
  return 'none';
}

export function generateTerrain() {
  const { gw, gh, res, minX, minZ, cityHeight } = WORLD;
  const N = gw * gh;
  const land = new Uint8Array(N);
  const zone = new Uint8Array(N);
  const waterType = new Uint8Array(N);
  const ground = new Uint8Array(N);
  const height = new Float32Array(N);

  // 1. land masks
  fillPoly(land, MAINLAND, 1);
  fillPoly(land, BARRIER_ISLAND, 2);
  fillPoly(land, PORT_ISLAND, 3);
  const isletZone = new Uint8Array(N);
  for (const e of ISLETS) {
    fillEllipse(land, e[0], e[1], e[2], e[3], e[4], 4);
    fillEllipse(isletZone, e[0], e[1], e[2], e[3], e[4], ZONE_IDS[e[5]]);
  }

  // 2. river carve
  const riverDist = new Float32Array(N).fill(1e9);
  for (let s = 0; s + 1 < RIVER.length; s++) {
    const [ax, az, aw] = RIVER[s], [bx, bz, bw] = RIVER[s + 1];
    const pad = Math.max(aw, bw) + 40;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad - minX) / res)), i1 = Math.min(gw - 1, Math.ceil((Math.max(ax, bx) + pad - minX) / res));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - pad - minZ) / res)), j1 = Math.min(gh - 1, Math.ceil((Math.max(az, bz) + pad - minZ) / res));
    const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = minX + i * res, z = minZ + j * res;
      let t = ((x - ax) * vx + (z - az) * vz) / L2; t = clamp(t, 0, 1);
      const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t)) - lerp(aw, bw, t) / 2;
      const k = j * gw + i; if (d < riverDist[k]) riverDist[k] = d;
    }
  }

  // 3. zones (before swamp carving so we know where the swamp is)
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const k = j * gw + i, x = minX + i * res, z = minZ + j * res;
    if (isletZone[k]) { zone[k] = isletZone[k]; continue; }
    if (land[k] === 3) { zone[k] = ZONE_IDS.port; continue; }
    zone[k] = ZONE_IDS[districtAt(x, z)] || 0;
  }

  // swamp ponds and channels
  for (let k = 0; k < N; k++) {
    if (!land[k]) continue;
    const i = k % gw, j = (k / gw) | 0, x = minX + i * res, z = minZ + j * res;
    if (riverDist[k] < 0) { land[k] = 0; continue; }
    if (zone[k] === ZONE_IDS.swamp) {
      const n = fbm(x / 260, z / 260, 4, 77);
      const ch = Math.abs(valueNoise(x / 420, z / 420, 91) - 0.5);
      if (n > 0.58 || ch < 0.035) land[k] = 0;
    }
  }

  // 4. signed distance to coast with natural noise
  const isLand = new Uint8Array(N), isWater = new Uint8Array(N);
  for (let k = 0; k < N; k++) { isLand[k] = land[k] ? 1 : 0; isWater[k] = land[k] ? 0 : 1; }
  const dWater = new Float32Array(N), dLand = new Float32Array(N);
  distanceTransform(isWater, dWater); // for land cells: distance to nearest water
  distanceTransform(isLand, dLand);   // for water cells: distance to nearest land
  const sd = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const i = k % gw, j = (k / gw) | 0, x = minX + i * res, z = minZ + j * res;
    let s = land[k] ? dWater[k] - res * 0.5 : -(dLand[k] - res * 0.5);
    const zk = zone[k];
    const urbanCoast = zk === ZONE_IDS.downtown || zk === ZONE_IDS.heights || zk === ZONE_IDS.port || zk === ZONE_IDS.bayfront || zk === ZONE_IDS.design;
    const amp = urbanCoast ? 2 : (zk === ZONE_IDS.swamp ? 18 : 12);
    s += (fbm(x / 90, z / 90, 3, 5) - 0.5) * 2 * amp;
    sd[k] = s;
  }

  // 5. water classification: river / swamp / bay / ocean
  for (let k = 0; k < N; k++) {
    if (sd[k] > 0) { waterType[k] = WATER.land; continue; }
    const i = k % gw, j = (k / gw) | 0, x = minX + i * res, z = minZ + j * res;
    if (riverDist[k] < 6) waterType[k] = WATER.river;
    else if (zone[k] === ZONE_IDS.swamp && x > -3550 && z < 3300) waterType[k] = WATER.swamp;
    else if (pointInPoly(x, z, BAY_POLY)) waterType[k] = WATER.bay;
    else waterType[k] = WATER.ocean;
  }

  // distance from open ocean water (beaches face the ocean)
  const isOcean = new Uint8Array(N);
  for (let k = 0; k < N; k++) isOcean[k] = waterType[k] === WATER.ocean ? 1 : 0;
  const dOcean = new Float32Array(N);
  distanceTransform(isOcean, dOcean);

  // 6. heights and ground types
  for (let k = 0; k < N; k++) {
    const i = k % gw, j = (k / gw) | 0, x = minX + i * res, z = minZ + j * res;
    const s = sd[k], zk = zone[k];
    const urban = !(zk === ZONE_IDS.swamp || zk === ZONE_IDS.rural || zk === ZONE_IDS.keys || zk === ZONE_IDS.sandbar || zk === 0);
    if (s > 0) {
      // ---- land ----
      let h;
      const natural = 1.0 + Math.min(s, 400) / 400 * 2.2 + (fbm(x / 500, z / 500, 4, 11) - 0.5) * 4;
      if (zk === ZONE_IDS.swamp) h = 0.45 + Math.min(s, 60) / 60 * 0.6 + fbm(x / 60, z / 60, 2, 3) * 0.4;
      else if (zk === ZONE_IDS.sandbar) h = 0.15 + Math.min(s, 30) * 0.03;
      else if (zk === ZONE_IDS.keys) h = 0.5 + Math.min(s, 80) / 80 * 1.8;
      else if (urban) h = cityHeight;
      else h = Math.max(natural, 1.2);
      if (zk === ZONE_IDS.rural) h = Math.max(1.5, natural + fbm(x / 900, z / 900, 3, 41) * 6);

      const beachy = dOcean[k] < 120 && zk !== ZONE_IDS.port && zk !== ZONE_IDS.downtown && zk !== ZONE_IDS.industrial && zk !== ZONE_IDS.airport && zk !== ZONE_IDS.swamp;
      let g = urban ? GROUND.pavement : GROUND.grass;
      if (zk === ZONE_IDS.suburbs || zk === ZONE_IDS.grove || zk === ZONE_IDS.isles || zk === ZONE_IDS.northbeach) g = GROUND.grass;
      if (zk === ZONE_IDS.swamp) g = GROUND.mud;
      if (zk === ZONE_IDS.rural) g = GROUND.dryGrass;
      if (zk === ZONE_IDS.airport) g = GROUND.dryGrass;
      if (zk === ZONE_IDS.keys) g = GROUND.grass;
      if (zk === ZONE_IDS.sandbar) g = GROUND.sand;
      if (beachy) {
        // sandy beach that slopes gently into the sea
        const beachW = (zk === ZONE_IDS.deco || zk === ZONE_IDS.midbeach || zk === ZONE_IDS.northbeach) ? 95 : 45;
        const bd = dOcean[k];
        if (bd < beachW) {
          g = GROUND.sand;
          h = Math.min(h, 0.25 + bd * 0.022 + (bd > beachW * 0.6 ? (bd - beachW * 0.6) * 0.05 : 0));
        } else if (bd < beachW + 20) {
          h = lerp(Math.min(h, 0.25 + beachW * 0.022 + beachW * 0.4 * 0.05), h, (bd - beachW) / 20);
        }
      } else if (urban && s < 6) {
        // seawall
        h = s < 2 ? lerp(-1.5, cityHeight, smoothstep(0, 2, s)) : cityHeight;
        g = GROUND.pavement;
      } else if (!urban && s < 30 && zk !== ZONE_IDS.swamp) {
        h = lerp(0.3, h, smoothstep(0, 30, s));
        if (s < 12) g = GROUND.sand;
      }
      if (zk === ZONE_IDS.isles && s < 25) { g = GROUND.grass; h = Math.max(1.2, lerp(0.4, cityHeight, smoothstep(0, 10, s))); }
      height[k] = h;
      ground[k] = g;
    } else {
      // ---- water ----
      const d = -s;
      const wt = waterType[k];
      let depth;
      if (wt === WATER.river) depth = 1.5 + Math.min(d, 15) * 0.25;
      else if (wt === WATER.swamp) depth = 0.6 + Math.min(d, 20) * 0.05;
      else {
        depth = d < 350 ? 0.4 + d * 0.018 : 6.7 + (d - 350) * 0.06;
        depth += (fbm(x / 220, z / 220, 3, 21) - 0.5) * 2.5;
        depth = Math.min(depth, 40);
        // shallow reef shelves around the keys
        const reef = smoothstep(2300, 2900, z);
        depth *= 1 - reef * 0.45 * (1 - smoothstep(0.35, 0.7, fbm(x / 400, z / 400, 3, 33)));
      }
      height[k] = -Math.max(0.3, depth);
      ground[k] = GROUND.sand;
    }
  }

  return { height, zone, ground, waterType, sd, dOcean };
}
