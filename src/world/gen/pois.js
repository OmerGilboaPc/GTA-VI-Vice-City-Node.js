// Points of interest, vegetation, street furniture and activity placement.
import { WORLD, ZONE_IDS, ZONE_KEYS, ISLETS } from './layout.js';
import { RNG, hash2, fbm } from '../../core/rng.js';
import { clamp } from '../../core/math.js';

export const VEG = { royalPalm: 0, coconutPalm: 1, broadleaf: 2, mangrove: 3, bush: 4, cypress: 5 };

export function generatePOIs(T, R, L) {
  const { gw, res, minX, minZ } = WORLD;
  const idx = (x, z) => clamp(Math.round((z - minZ) / res), 0, WORLD.gh - 1) * gw + clamp(Math.round((x - minX) / res), 0, gw - 1);
  const sdAt = (x, z) => T.sd[idx(x, z)];
  const hAt = (x, z) => T.height[idx(x, z)];
  const zoneKey = (x, z) => ZONE_KEYS[T.zone[idx(x, z)]];
  const rng = new RNG(4242);

  // ---------- nearest road helper ----------
  const roadGrid = new Map();
  const RG = 100;
  R.roads.forEach((r) => {
    const n = r.pts.length / 3;
    for (let i = 0; i < n; i++) {
      const key = `${Math.floor(r.pts[i * 3] / RG)},${Math.floor(r.pts[i * 3 + 2] / RG)}`;
      let arr = roadGrid.get(key); if (!arr) roadGrid.set(key, (arr = new Set()));
      arr.add(r.id);
    }
  });
  function nearestRoadPoint(x, z, maxR = 300, groundOnly = true) {
    let best = null, bd = Infinity;
    const c = Math.ceil(maxR / RG);
    const gx = Math.floor(x / RG), gz = Math.floor(z / RG);
    for (let a = -c; a <= c; a++) for (let b = -c; b <= c; b++) {
      const set = roadGrid.get(`${gx + a},${gz + b}`); if (!set) continue;
      for (const id of set) {
        const r = R.roads[id], n = r.pts.length / 3;
        for (let i = 0; i < n; i++) {
          if (groundOnly && r.deck[i]) continue;
          const d = Math.hypot(r.pts[i * 3] - x, r.pts[i * 3 + 2] - z);
          if (d < bd) { bd = d; best = { road: r, i, x: r.pts[i * 3], y: r.pts[i * 3 + 1], z: r.pts[i * 3 + 2], d }; }
        }
      }
    }
    return best;
  }

  // ---------- buildings index ----------
  const pick = (pred, near, count = 1, minSpacing = 0) => {
    const cands = L.buildings.filter(pred);
    if (near) cands.sort((a, b) => Math.hypot(a.x - near[0], a.z - near[1]) - Math.hypot(b.x - near[0], b.z - near[1]));
    const out = [];
    for (const c of cands) {
      if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < minSpacing)) continue;
      if (c.poi) continue;
      out.push(c); if (out.length >= count) break;
    }
    return out;
  };
  // front door: point on the side of the building facing the nearest road
  function frontOf(b) {
    const rp = nearestRoadPoint(b.x, b.z, 200);
    if (!rp) return { x: b.x, y: b.y0, z: b.z + b.d / 2 + 2, heading: 0 };
    const dx = rp.x - b.x, dz = rp.z - b.z;
    let fx, fz;
    if (Math.abs(dx) / b.w > Math.abs(dz) / b.d) { fx = b.x + Math.sign(dx) * (b.w / 2 + 2.2); fz = b.z; }
    else { fx = b.x; fz = b.z + Math.sign(dz) * (b.d / 2 + 2.2); }
    return { x: fx, y: b.y0, z: fz, heading: Math.atan2(fx - b.x, fz - b.z) };
  }

  const pois = [];
  function addPOI(type, b, extra = {}) {
    if (!b) return null;
    b.poi = type;
    const f = frontOf(b);
    const p = { id: pois.length, type, x: f.x, y: f.y, z: f.z, heading: f.heading, building: b.id, district: zoneKey(b.x, b.z), ...extra };
    pois.push(p); return p;
  }
  function addPOIAt(type, x, z, extra = {}) {
    const p = { id: pois.length, type, x, y: Math.max(hAt(x, z), 0), z, heading: 0, district: zoneKey(x, z), ...extra };
    pois.push(p); return p;
  }

  const small = (d) => (b) => b.district === d && b.h < 20 && b.shape !== 'house' && b.w < 40;
  // Shops & services
  for (const b of pick((b) => (b.district === 'callesol' || b.district === 'eastside' || b.district === 'north' || b.district === 'keys') && b.shops && b.h < 18, null, 9, 500)) addPOI('store', b, { name: rng.pick(['24/7 Sunrise Mart', 'Gator Stop', 'Palm Quik-E', 'Coral Corner Store']) });
  for (const b of pick(small('deco'), [1900, 300], 1)) addPOI('clothes', b, { name: 'Flamingo Threads' });
  for (const b of pick(small('callesol'), [-800, 200], 1)) addPOI('clothes', b, { name: 'Sol Boutique' });
  for (const b of pick((b) => b.shape === 'warehouse' && (b.district === 'eastside' || b.district === 'design'), [-1100, -1300], 1)) addPOI('customs', b, { name: 'Tidal Customs' });
  for (const b of pick((b) => b.shape === 'warehouse' && b.district === 'north', [-300, -3200], 1)) addPOI('customs', b, { name: 'Northgate Kustoms' });
  for (const b of pick((b) => b.shops && b.district === 'eastside', [-1500, -1800], 1)) addPOI('guns', b, { name: 'Ironside Arms' });
  for (const b of pick((b) => b.shops && b.district === 'design', [100, -2000], 1)) addPOI('guns', b, { name: 'Bayline Sporting Goods' });
  for (const b of pick((b) => b.district === 'design' && b.h > 18 && b.h < 45, [300, -1300], 1)) addPOI('hospital', b, { name: 'Solara Memorial Hospital' });
  for (const b of pick((b) => b.district === 'suburbs' || (b.district === 'grove' && b.shape !== 'house'), [-1200, 1700], 1)) addPOI('hospital', b, { name: 'Palmetto General' });
  for (const b of pick((b) => b.district === 'downtown' && b.h < 45, [-200, 300], 1)) addPOI('police', b, { name: 'PSPD Central Station' });
  for (const b of pick((b) => b.district === 'deco' && b.h < 20, [1800, -350], 1)) addPOI('police', b, { name: 'PSPD Beach Precinct' });
  for (const b of pick(small('deco'), [1950, 100], 1)) addPOI('bar', b, { name: 'The Velvet Lounge' });
  for (const b of pick(small('callesol'), [-600, 600], 1)) addPOI('bar', b, { name: 'Café Dominó' });
  for (const b of pick(small('design'), [200, -1600], 1)) addPOI('arcade', b, { name: 'Pixel Palace Arcade' });
  for (const b of pick(small('deco'), [1800, 800], 1)) addPOI('arcade', b, { name: 'Boardwalk Arcade' });
  for (const b of pick((b) => b.district === 'callesol' && b.shops, [-700, -200], 1)) addPOI('pizza', b, { name: 'Palmo Pizza' });
  for (const b of pick((b) => b.district === 'downtown' && b.h < 40, [300, -500], 1)) addPOI('taxi', b, { name: 'Sunshine Cab Co.' });
  for (const b of pick((b) => b.district === 'design' && b.h > 25, [400, -1800], 1)) addPOI('gym', b, { name: 'Iron Tide Gym' });

  // ---------- gas stations (convert parcels) ----------
  const parkingParcels = L.parcels.filter((p) => p.kind === 'parking' || p.kind === 'park');
  const gasTargets = [[-1200, -1500], [-300, -3500], [-1500, 600], [300, 2000], [-1000, 2400]];
  for (const t of gasTargets) {
    let best = null, bd = Infinity;
    for (const p of parkingParcels) {
      if (p.kind === 'gas') continue;
      const cx = (p.r[0] + p.r[2]) / 2, cz = (p.r[1] + p.r[3]) / 2, d = Math.hypot(cx - t[0], cz - t[1]);
      if (d < bd) { bd = d; best = p; }
    }
    if (best && bd < 900) {
      best.kind = 'gas';
      addPOIAt('gas', (best.r[0] + best.r[2]) / 2, (best.r[1] + best.r[3]) / 2, { name: 'Gator Gas' });
    }
  }
  for (const p of L.parcels) if (p.kind === 'court') addPOIAt('court', (p.r[0] + p.r[2]) / 2, (p.r[1] + p.r[3]) / 2, { name: 'Basketball Court' });

  // ---------- waterfront ----------
  function coastPointNear(x, z, wantOcean = false, maxR = 400) {
    let best = null, bd = Infinity;
    for (let a = -maxR; a <= maxR; a += 8) for (let b = -maxR; b <= maxR; b += 8) {
      const px = x + a, pz = z + b, k = idx(px, pz);
      const s = T.sd[k];
      if (s < -6 || s > 2) continue;
      if (wantOcean && T.dOcean[k] > 30) continue;
      const d = a * a + b * b;
      if (d < bd) { bd = d; best = [px, pz]; }
    }
    return best;
  }
  function waterDir(x, z) {
    let bx = 0, bz = 0;
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2, px = x + Math.cos(ang) * 30, pz = z + Math.sin(ang) * 30;
      if (T.sd[idx(px, pz)] < 0) { bx += Math.cos(ang); bz += Math.sin(ang); }
    }
    const L2 = Math.hypot(bx, bz) || 1; return [bx / L2, bz / L2];
  }
  const docks = [];
  function addDock(x, z, type, name, len = 60) {
    const cp = coastPointNear(x, z);
    if (!cp) return null;
    const [dx, dz] = waterDir(cp[0], cp[1]);
    const dock = { id: docks.length, x: cp[0], z: cp[1], dx, dz, len, type, name };
    docks.push(dock);
    addPOIAt(type, cp[0] - dx * 6, cp[1] - dz * 6, { name, dock: dock.id, heading: Math.atan2(dx, dz), wx: cp[0] + dx * (len * 0.7), wz: cp[1] + dz * (len * 0.7) });
    return dock;
  }
  addDock(760, -700, 'marina', 'Bayside Marina', 110);
  addDock(640, 1650, 'marina', 'Grove Harbour', 90);
  addDock(1560, -2900, 'marina', 'North Shore Yacht Club', 80);
  addDock(1760, 4000, 'marina', 'Marlin Key Marina', 70);
  addDock(-2650, 1250, 'seaplane', 'Gator Flats Air & Airboats', 60);
  addDock(2120, 120, 'beachRental', 'Coral Beach Watersports', 40);
  addDock(2100, -1600, 'beachRental', 'Mid Beach Rentals', 40);
  addDock(300, 3100, 'beachRental', 'Keys Kayak & Jet Ski', 40);
  addDock(2110, 500, 'pier', 'Coral Beach Fishing Pier', 150);
  addDock(2350, 4300, 'pier', 'Last Key Pier', 110);
  addDock(-1050, 2950, 'pier', 'Palm Grove Pier', 80);
  addPOIAt('heliport', 1230, 300, { name: 'Port Island Heliport' });
  addPOIAt('heliport', -2200, -1700, { name: 'Solara Intl. Helipad' });
  addPOIAt('airport', -2300, -900, { name: 'Solara International Airport' });
  addPOIAt('speedway', -2700, -3500, { name: 'Sawgrass Speedway' });

  // ---------- properties for sale ----------
  const props = [];
  function addProperty(b, name, price, income, kind) {
    if (!b) return;
    const p = addPOI('property', b, { name, price, income, kind });
    props.push(p);
  }
  addProperty(pick((b) => b.district === 'callesol' && b.h < 14 && !b.poi, [-500, 450], 1)[0], 'Calle Sol Apartment', 0, 0, 'safehouse');
  addProperty(pick((b) => b.district === 'heights' && b.shape === 'wave' && !b.poi, [400, 900], 1)[0], 'Sunset Heights Penthouse', 250000, 0, 'safehouse');
  addProperty(pick((b) => b.district === 'isles' && !b.poi, [950, -1375], 1)[0], 'Canal Isles Mansion', 900000, 0, 'safehouse');
  addProperty(pick((b) => b.district === 'keys' && !b.poi, [1720, 4010], 1)[0], 'Marlin Key Beach House', 180000, 0, 'safehouse');
  addProperty(pick((b) => b.district === 'deco' && b.shape === 'deco' && !b.poi, [1950, -100], 1)[0], 'Club Neon (Nightclub)', 350000, 4000, 'business');
  addProperty(pick((b) => b.district === 'eastside' && b.shape === 'warehouse' && !b.poi, [-900, -1000], 1)[0], 'Sparkle Car Wash', 120000, 1500, 'business');
  addProperty(pick((b) => b.district === 'design' && !b.poi, [500, -2200], 1)[0], 'Neon Ink Tattoo Parlor', 90000, 1100, 'business');
  addProperty(pick((b) => b.district === 'downtown' && b.h > 120 && !b.poi, [180, -160], 1)[0], 'Vista Tower Office', 1500000, 12000, 'business');
  addProperty(pick((b) => b.district === 'industrial' && !b.poi, [-1500, -3500], 1)[0], 'Ironworks Chop Shop', 200000, 2600, 'business');

  // ---------- vegetation ----------
  const veg = [];
  const pushVeg = (x, z, type, scale) => {
    const h = hAt(x, z);
    if (h < 0.2 && type !== VEG.mangrove) return;
    veg.push(x, Math.max(h, 0), z, scale, hash2(x | 0, z | 0, 5) * Math.PI * 2, type);
  };
  const collidesBuilding = (x, z, pad) => {
    for (const b of bGrid.get(`${Math.floor(x / 100)},${Math.floor(z / 100)}`) || []) {
      if (Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad) return true;
    }
    return false;
  };
  const bGrid = new Map();
  for (const b of L.buildings) {
    const x0 = Math.floor((b.x - b.w / 2) / 100), x1 = Math.floor((b.x + b.w / 2) / 100);
    const z0 = Math.floor((b.z - b.d / 2) / 100), z1 = Math.floor((b.z + b.d / 2) / 100);
    for (let a = x0; a <= x1; a++) for (let c = z0; c <= z1; c++) {
      const k = `${a},${c}`; let arr = bGrid.get(k); if (!arr) bGrid.set(k, (arr = [])); arr.push(b);
    }
  }
  // avenue palms
  const palmDistricts = new Set(['deco', 'heights', 'grove', 'midbeach', 'northbeach', 'downtown', 'bayfront', 'isles', 'design', 'keys', 'port']);
  for (const r of R.roads) {
    if (r.type === 'highway' || r.hasDeck && r.deck.every((d) => d)) continue;
    const zk = ZONE_KEYS[r.zone];
    if (!palmDistricts.has(zk) && !(r.type === 'avenue' && fbm(r.pts[0] / 700, r.pts[2] / 700, 2, 3) > 0.55)) continue;
    const n = r.pts.length / 3, spacing = zk === 'downtown' ? 3 : 2;
    for (let i = 1; i < n - 1; i += spacing) {
      if (r.deck[i]) continue;
      const x = r.pts[i * 3], z = r.pts[i * 3 + 2];
      const dx = r.pts[(i + 1) * 3] - r.pts[(i - 1) * 3], dz = r.pts[(i + 1) * 3 + 2] - r.pts[(i - 1) * 3 + 2];
      const L2 = Math.hypot(dx, dz) || 1, nx = -dz / L2, nz = dx / L2;
      const off = r.width / 2 + Math.max(1.4, r.sidewalk * 0.7);
      // skip near intersections
      const da = Math.hypot(x - r.pts[0], z - r.pts[2]), db = Math.hypot(x - r.pts[(n - 1) * 3], z - r.pts[(n - 1) * 3 + 2]);
      if (da < 16 || db < 16) continue;
      for (const s of [-1, 1]) {
        const px = x + nx * off * s, pz = z + nz * off * s;
        if (sdAt(px, pz) < 2 || collidesBuilding(px, pz, 1)) continue;
        pushVeg(px, pz, r.type === 'avenue' || zk === 'deco' ? VEG.royalPalm : VEG.coconutPalm, 0.85 + hash2(i, s, r.id) * 0.35);
      }
    }
  }
  // beaches, parks, yards, swamp, keys, rural
  for (let z = WORLD.minZ; z < WORLD.maxZ; z += 10) for (let x = WORLD.minX; x < WORLD.maxX; x += 10) {
    const jx = x + (hash2(x, z, 1) - 0.5) * 9, jz = z + (hash2(x, z, 2) - 0.5) * 9;
    const k = idx(jx, jz), s = T.sd[k];
    if (s < -4) continue;
    const zk = ZONE_KEYS[T.zone[k]], r1 = hash2(x, z, 3), dO = T.dOcean[k];
    if (s > 0 && dO > 60 && dO < 130 && (zk === 'deco' || zk === 'midbeach' || zk === 'northbeach')) {
      if (r1 < 0.32) pushVeg(jx, jz, VEG.coconutPalm, 0.9 + r1);
      continue;
    }
    if (s > 0 && dO < 60 && T.ground[k] === 1 && zk !== 'deco' && zk !== 'midbeach' && r1 < 0.015) { pushVeg(jx, jz, VEG.coconutPalm, 1); continue; }
    if (zk === 'swamp') {
      if (s > -3 && s < 10 && r1 < 0.5) pushVeg(jx, jz, VEG.mangrove, 0.8 + r1);
      else if (s >= 10 && r1 < 0.16) pushVeg(jx, jz, r1 < 0.07 ? VEG.cypress : r1 < 0.11 ? VEG.broadleaf : VEG.coconutPalm, 0.8 + r1 * 2);
      continue;
    }
    if (zk === 'keys' || zk === 'isles' || zk === 'sandbar') {
      if (s > -2 && s < 8 && zk === 'keys' && r1 < 0.35) pushVeg(jx, jz, VEG.mangrove, 0.7 + r1);
      else if (s > 4 && r1 < 0.12 && !collidesBuilding(jx, jz, 3)) pushVeg(jx, jz, VEG.coconutPalm, 0.9 + r1);
      continue;
    }
    if (zk === 'rural' || zk === 'airport') {
      if (zk === 'airport' && Math.abs(jx + 2900) < 120) continue;
      if (zk === 'airport' && Math.abs(jx + 2500) < 120) continue;
      if (zk === 'airport' && jx > -2400) continue;
      if (s > 10 && r1 < 0.03 + fbm(jx / 300, jz / 300, 2, 8) * 0.06) pushVeg(jx, jz, r1 < 0.03 ? VEG.broadleaf : VEG.cypress, 0.9 + r1 * 4);
      continue;
    }
  }
  for (const p of L.parcels) {
    if (p.kind !== 'park' && p.kind !== 'golf' && p.kind !== 'plaza') continue;
    const prng = new RNG(p.seed);
    const area = (p.r[2] - p.r[0]) * (p.r[3] - p.r[1]);
    const n = Math.floor(area / (p.kind === 'plaza' ? 220 : 160));
    for (let i = 0; i < n; i++) {
      const x = prng.float(p.r[0] + 3, p.r[2] - 3), z = prng.float(p.r[1] + 3, p.r[3] - 3);
      pushVeg(x, z, prng.chance(0.65) ? (prng.chance(0.5) ? VEG.royalPalm : VEG.coconutPalm) : prng.chance(0.6) ? VEG.broadleaf : VEG.bush, prng.float(0.8, 1.3));
    }
  }
  for (const b of L.buildings) {
    if (b.shape !== 'house' && !(b.pool && b.h < 200)) continue;
    const brng = new RNG(b.seed + 3);
    const n = b.shape === 'house' ? brng.int(1, 3) : brng.int(3, 7);
    for (let i = 0; i < n; i++) {
      const a = brng.float(0, Math.PI * 2), rad = Math.max(b.w, b.d) / 2 + brng.float(4, 9);
      const x = b.x + Math.cos(a) * rad, z = b.z + Math.sin(a) * rad;
      if (collidesBuilding(x, z, 1.5) || sdAt(x, z) < 3) continue;
      if (nearestRoadPoint(x, z, 20)?.d < 9) continue;
      pushVeg(x, z, brng.chance(0.6) ? VEG.coconutPalm : brng.chance(0.5) ? VEG.broadleaf : VEG.bush, brng.float(0.7, 1.2));
    }
  }

  // ---------- street lights ----------
  const lights = [];
  for (const r of R.roads) {
    const n = r.pts.length / 3, spacing = r.type === 'highway' || r.type === 'causeway' ? 6 : 4;
    for (let i = 2; i < n - 2; i += spacing) {
      const x = r.pts[i * 3], y = r.pts[i * 3 + 1], z = r.pts[i * 3 + 2];
      const dx = r.pts[(i + 1) * 3] - r.pts[(i - 1) * 3], dz = r.pts[(i + 1) * 3 + 2] - r.pts[(i - 1) * 3 + 2];
      const L2 = Math.hypot(dx, dz) || 1, nx = -dz / L2, nz = dx / L2;
      const side = ((i / spacing) | 0) % 2 ? 1 : -1;
      const off = r.width / 2 + (r.deck[i] ? 0.6 : Math.max(0.8, r.sidewalk * 0.35));
      lights.push(x + nx * off * side, y, z + nz * off * side, Math.atan2(-nx * side, -nz * side), r.deck[i] ? 1 : 0);
    }
  }

  // ---------- parked car spots ----------
  const parked = [];
  for (const r of R.roads) {
    if (r.type !== 'street' || r.hasDeck) continue;
    const zk = ZONE_KEYS[r.zone];
    if (!['downtown', 'callesol', 'eastside', 'suburbs', 'grove', 'deco', 'design', 'north', 'heights'].includes(zk)) continue;
    const n = r.pts.length / 3;
    for (let i = 3; i < n - 3; i += 2) {
      if (hash2(i, r.id, 9) > 0.32) continue;
      const x = r.pts[i * 3], y = r.pts[i * 3 + 1], z = r.pts[i * 3 + 2];
      const dx = r.pts[(i + 1) * 3] - r.pts[(i - 1) * 3], dz = r.pts[(i + 1) * 3 + 2] - r.pts[(i - 1) * 3 + 2];
      const L2 = Math.hypot(dx, dz) || 1, nx = -dz / L2, nz = dx / L2;
      const side = hash2(i, r.id, 4) < 0.5 ? 1 : -1;
      const off = r.width / 2 - 1.2;
      const heading = Math.atan2(dx * side, dz * side);
      parked.push({ x: x + nx * off * side, y, z: z + nz * off * side, heading, seed: (hash2(i, r.id, 11) * 1e6) | 0 });
    }
  }
  for (const p of L.parcels) {
    if (p.kind !== 'parking') continue;
    const prng = new RNG(p.seed);
    for (let x = p.r[0] + 4; x < p.r[2] - 4; x += 3.2) for (const z of [p.r[1] + 6, p.r[3] - 6]) {
      if (prng.chance(0.55)) parked.push({ x, y: hAt(x, z), z, heading: z < (p.r[1] + p.r[3]) / 2 ? 0 : Math.PI, seed: prng.int(0, 1e6) });
    }
  }

  // ---------- collectibles ----------
  const shells = [];
  const crng = new RNG(777);
  let tries = 0;
  while (shells.length < 40 && tries++ < 50000) {
    const x = crng.float(WORLD.minX, WORLD.maxX), z = crng.float(WORLD.minZ, WORLD.maxZ);
    const k = idx(x, z);
    if (T.sd[k] < 1 || T.ground[k] !== 1) continue;
    if (shells.some((s) => Math.hypot(s.x - x, s.z - z) < 300)) continue;
    shells.push({ id: shells.length, x, y: T.height[k], z });
  }
  const tags = [];
  for (const b of pick((b) => ['eastside', 'callesol', 'design', 'industrial'].includes(b.district) && b.h < 25 && b.shape !== 'house', null, 400, 0)) {
    if (tags.length >= 30) break;
    if (crng.next() > 0.08 || tags.some((t) => Math.hypot(t.x - b.x, t.z - b.z) < 250)) continue;
    const side = crng.int(0, 3);
    const nx = [1, -1, 0, 0][side], nz = [0, 0, 1, -1][side];
    tags.push({ id: tags.length, x: b.x + nx * (b.w / 2 + 0.05), y: b.y0 + 2.5, z: b.z + nz * (b.d / 2 + 0.05), nx, nz });
  }

  return { pois, docks, veg: new Float32Array(veg), lights: new Float32Array(lights), parked, shells, tags, nearestRoadPoint };
}
