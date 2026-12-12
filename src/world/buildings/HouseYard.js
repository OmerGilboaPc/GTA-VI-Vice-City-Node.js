// Front yards for houses: driveway to the garage (or carport), a walk to the porch, a boundary
// along the street edge of the lot (stucco wall, low MiMo wall, picket fence or hedge) with gaps
// for the drive and the walk, sometimes a side boundary, and a mailbox. Pool screen cages
// (Florida "lanai" enclosures) are added over some back-yard pools. Built with the chunk props.
import { PART } from './GeoBuilder.js';
import { houseFront } from './BuildingFactory.js';
import { MATERIAL_INDEX as M } from '../materials/manifest.js';

const h01 = (seed, k) => (((seed + k * 7919) * 2654435761) >>> 0) / 4294967296;
const NOMAT = [255, 255];

export const yardSettings = { enabled: true };

// boundary kind along the street edge, by house style
export function yardBoundary(b) {
  if (b.shape !== 'house' || !b.lot) return null;
  const v = h01(b.seed, 40);
  switch (b.houseStyle) {
    case 'mediterranean': return v < 0.7 ? 'wall' : 'hedge';
    case 'mimo': return v < 0.6 ? 'low wall' : 'none';
    case 'conch': return 'picket';
    case 'ranch': return v < 0.65 ? 'hedge' : 'none';
    default: return v < 0.4 ? 'hedge' : v < 0.65 ? 'picket' : 'none';
  }
}

export function houseYard(gb, b, col) {
  if (b.shape !== 'house' || !b.lot) return; // (collision is registered even when yards are hidden)
  const F = houseFront(b), { nx, nz, tx, tz, fx, fz } = F;
  const sb = F.setback, y0 = b.y0;
  if (sb < 2.5) return;
  const at = (u, o) => [fx + tx * u + nx * o, fz + tz * u + nz * o];
  // axis-aligned box: wu along the front, dn outward
  const box = (u, o, y, wu, h, dn, part) => { const [x, z] = at(u, o); gb.obox(x, y, z, nx ? dn : wu, h, nx ? wu : dn, part); };
  const solid = (u, o, y, wu, h, dn, part) => {
    box(u, o, y, wu, h, dn, part);
    const [x, z] = at(u, o);
    col.addBox(x, z, nx ? dn : wu, nx ? wu : dn, 0, y, y + h);
  };
  // lot extent along the front (relative to the front centre)
  const [x0, z0, x1, z1] = b.lot;
  const ua = tx * (x0 - fx) + tz * (z0 - fz), ub = tx * (x1 - fx) + tz * (z1 - fz);
  const u0 = Math.min(ua, ub) + 0.3, u1 = Math.max(ua, ub) - 0.3;
  const drive = !b.stilts && b.houseStyle !== 'conch';

  // driveway and walk (concrete slabs just above the lawn)
  gb.setParams({ wall: [0.76, 0.75, 0.72], mat: [M.pavement, 255] });
  if (drive) box(F.garageU, sb / 2, y0 - 0.08, 3.2, 0.13, sb, PART.solid);
  box(F.doorU, sb / 2 + 0.3, y0 - 0.08, 1.2, 0.12, sb - 0.6, PART.solid);

  // street boundary with gaps for the drive and the walk
  const kind = yardBoundary(b);
  if (kind !== 'none') {
    const gaps = [[F.doorU - 0.9, F.doorU + 0.9]];
    if (drive) gaps.push([F.garageU - 2.0, F.garageU + 2.0]);
    gaps.sort((a, c) => a[0] - c[0]);
    const segs = []; let u = u0;
    for (const [g0, g1] of gaps) { if (g0 > u + 0.4) segs.push([u, Math.min(g0, u1)]); u = Math.max(u, g1); }
    if (u1 > u + 0.4) segs.push([u, u1]);
    const o = sb - 0.4;
    for (const [s0, s1] of segs) boundary(kind, (s0 + s1) / 2, o, s1 - s0, true);
    // side boundary on one side only (the neighbour draws the other), from the street to the back
    if (kind !== 'low wall' && h01(b.seed, 41) < 0.45) {
      const back = -(nx ? b.w : b.d) - 4, len = o - back;
      boundary(kind, u1, (o + back) / 2, len, false);
    }
  }

  function boundary(kind, u, o, L, alongFront) {
    const W = alongFront ? L : 0.3, D = alongFront ? 0.3 : L;
    if (kind === 'wall' || kind === 'low wall') {
      const h = kind === 'wall' ? 1.0 : 0.7;
      gb.setParams({ wall: kind === 'wall' ? b.wall : [0.95, 0.95, 0.93], mat: [b.mats?.[0] ?? 255, 255] });
      solid(u, o, y0, alongFront ? L : 0.25, h, alongFront ? 0.25 : L, PART.solid);
      gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93], mat: NOMAT });
      box(u, o, y0 + h, alongFront ? L + 0.1 : 0.36, 0.08, alongFront ? 0.36 : L + 0.1, PART.plain);
      if (kind === 'wall') for (const s of [-1, 1]) {
        const pu = alongFront ? u + s * (L / 2 - 0.22) : u, po = alongFront ? o : o + s * (L / 2 - 0.22);
        gb.setParams({ wall: b.wall, mat: [b.mats?.[0] ?? 255, 255] });
        box(pu, po, y0, 0.45, 1.3, 0.45, PART.solid);
      }
    } else if (kind === 'hedge') {
      gb.setParams({ wall: [0.2, 0.38, 0.16], mat: NOMAT });
      solid(u, o, y0, alongFront ? L : 0.8, 1.1, alongFront ? 0.8 : L, PART.planter);
    } else if (kind === 'picket') {
      gb.setParams({ wall: [0.97, 0.97, 0.95], mat: NOMAT });
      const n = Math.max(1, Math.floor(L / 0.28));
      for (let i = 0; i <= n; i++) {
        const t = -L / 2 + (L * i) / n;
        box(alongFront ? u + t : u, alongFront ? o : o + t, y0, 0.07, 1.0, 0.04, PART.plain);
      }
      for (const yy of [0.3, 0.75]) box(u, o, y0 + yy, W === 0.3 ? 0.05 : W, 0.07, D === 0.3 ? 0.05 : D, PART.plain);
      const [x, z] = at(u, o);
      col.addBox(x, z, nx ? D : W, nx ? W : D, 0, y0, y0 + 1.0);
    }
  }

  // foundation planting along the front: shrubs, and flowering bushes on many houses
  {
    const fl = h01(b.seed, 43), flower = fl < 0.3 ? [0.86, 0.12, 0.55] : fl < 0.48 ? [0.92, 0.16, 0.14] : fl < 0.58 ? [0.98, 0.72, 0.2] : null;
    const along = F.along, gaps = [[F.doorU - 1.3, F.doorU + 1.3]];
    if (drive) gaps.push([F.garageU - 2.1, F.garageU + 2.1]);
    for (let u = -along / 2 + 0.7; u < along / 2 - 0.5; u += 1.15) {
      if (gaps.some(([g0, g1]) => u > g0 && u < g1)) continue;
      const k = Math.floor(u * 7);
      const r = 0.45 + h01(b.seed, 50 + k) * 0.3, hgt = 0.6 + h01(b.seed, 70 + k) * 0.5;
      const bloom = flower && h01(b.seed, 90 + k) < 0.75;
      gb.setParams({ wall: bloom ? flower : [0.2, 0.38, 0.16], mat: NOMAT });
      const [x, z] = at(u, 0.75);
      shrub(gb, x, y0, z, r, hgt, r * 0.9);
    }
    // a pair of bushes at the street corners of the lot
    if (sb > 4) for (const uu of [u0 + 0.8, u1 - 0.8]) {
      gb.setParams({ wall: flower && h01(b.seed, 44) < 0.5 ? flower : [0.2, 0.38, 0.16], mat: NOMAT });
      const [x, z] = at(uu, sb - 1.2);
      shrub(gb, x, y0, z, 0.8, 1.1, 0.8);
    }
  }

  // mailbox by the drive (or the walk)
  const mu = drive ? F.garageU + 2.4 : F.doorU + 1.4;
  gb.setParams({ wall: [0.3, 0.26, 0.22], mat: NOMAT });
  box(mu, sb - 0.9, y0, 0.1, 1.05, 0.1, PART.plain);
  gb.setParams({ wall: h01(b.seed, 42) < 0.5 ? [0.15, 0.17, 0.2] : [0.95, 0.95, 0.93] });
  box(mu, sb - 0.9, y0 + 1.05, 0.22, 0.24, 0.45, PART.metal);
  gb.setParams({ mat: NOMAT });
}

// Screen enclosure over a back-yard pool: aluminium posts, eave ring, hip ridges and purlins.
export function poolCage(gb, x, y, z, w, d) {
  const W = w + 3.2, D = d + 3.2, H = 3.2, R = 1.6, x0 = x - W / 2, x1 = x + W / 2, z0 = z - D / 2, z1 = z + D / 2;
  gb.setParams({ wall: [0.88, 0.89, 0.9], mat: NOMAT });
  const post = (px, pz) => gb.obox(px, y, pz, 0.09, H, 0.09, PART.metal);
  for (let px = x0; px <= x1 + 1e-3; px += W / Math.max(1, Math.round(W / 2))) { post(px, z0); post(px, z1); }
  for (let pz = z0 + D / Math.max(1, Math.round(D / 2)); pz < z1 - 1e-3; pz += D / Math.max(1, Math.round(D / 2))) { post(x0, pz); post(x1, pz); }
  // eave ring and a mid rail
  for (const yy of [H, 1.0]) {
    gb.obox(x, y + yy, z0, W, 0.08, 0.08, PART.metal); gb.obox(x, y + yy, z1, W, 0.08, 0.08, PART.metal);
    gb.obox(x0, y + yy, z, 0.08, 0.08, D, PART.metal); gb.obox(x1, y + yy, z, 0.08, 0.08, D, PART.metal);
  }
  // hip roof frame: ridge along the long side, hips to the corners, purlins across
  const alongX = W >= D, rl = Math.abs(W - D) / 2;
  const ra = alongX ? [x - rl, z] : [x, z - rl], rb = alongX ? [x + rl, z] : [x, z + rl];
  const bar = (a, c, ya, yc) => rod(gb, [a[0], ya, a[1]], [c[0], yc, c[1]], 0.07);
  // purlin ring half way up the roof
  {
    const yy = y + H + R * 0.5, hx = (alongX ? rl : 0) + (alongX ? W / 2 - rl : W / 2) * 0.5, hz = (alongX ? 0 : rl) + (alongX ? D / 2 : D / 2 - rl) * 0.5;
    bar([x - hx, z - hz], [x + hx, z - hz], yy, yy); bar([x - hx, z + hz], [x + hx, z + hz], yy, yy);
    bar([x - hx, z - hz], [x - hx, z + hz], yy, yy); bar([x + hx, z - hz], [x + hx, z + hz], yy, yy);
  }
  if (rl > 0.1) bar(ra, rb, y + H + R, y + H + R);
  for (const [cx, cz] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
    const r = (alongX ? cx < x : cz < z) ? ra : rb;
    bar([cx, cz], r, y + H, y + H + R);
  }
}

// thin straight bar between two 3D points (square section t), four faces
export function rod(gb, a, c, t) {
  const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
  const d = [dx / L, dy / L, dz / L];
  let p = [-d[2], 0, d[0]]; const pl = Math.hypot(p[0], p[2]);
  p = pl < 1e-4 ? [1, 0, 0] : [p[0] / pl, 0, p[2] / pl];
  const q = [d[1] * p[2] - d[2] * p[1], d[2] * p[0] - d[0] * p[2], d[0] * p[1] - d[1] * p[0]];
  const h = t / 2, off = (s1, s2) => [p[0] * s1 * h + q[0] * s2 * h, p[1] * s1 * h + q[1] * s2 * h, p[2] * s1 * h + q[2] * s2 * h];
  const add = (v, o) => [v[0] + o[0], v[1] + o[1], v[2] + o[2]];
  for (const [s1, s2, n] of [[1, 0, p], [-1, 0, p.map((v) => -v)], [0, 1, q], [0, -1, q.map((v) => -v)]]) {
    // the two section corners on this side
    const c1 = s1 ? off(s1, 1) : off(1, s2), c2 = s1 ? off(s1, -1) : off(-1, s2);
    gb.quad(add(a, c1), add(c, c1), add(c, c2), add(a, c2), n, [0, 0, L, 0, L, t, 0, t], PART.metal);
  }
}

// low-poly rounded shrub (a squashed dome, 8 x 4 facets) in the planting part
export function shrub(gb, x, y, z, rx, h, rz) {
  const SEG = 8, RING = 4, pts = [];
  for (let j = 0; j <= RING; j++) {
    const t = j / RING, ry = Math.sin(t * Math.PI / 2), rr = Math.cos(t * Math.PI / 2) * (j === 0 ? 0.85 : 1);
    const row = [];
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2 + j * 0.4, wob = 1 + Math.sin(a * 3 + x) * 0.08;
      row.push([x + Math.cos(a) * rx * rr * wob, y + ry * h - (j === 0 ? 0.05 : 0), z + Math.sin(a) * rz * rr * wob]);
    }
    pts.push(row);
  }
  for (let j = 0; j < RING; j++) for (let i = 0; i < SEG; i++) {
    const a = pts[j][i], b = pts[j][(i + 1) % SEG], c = pts[j + 1][(i + 1) % SEG], d = pts[j + 1][i];
    const mx = (a[0] + b[0] + c[0] + d[0]) / 4 - x, my = ((a[1] + b[1] + c[1] + d[1]) / 4 - y) / Math.max(h, 0.1), mz = (a[2] + b[2] + c[2] + d[2]) / 4 - z;
    const L = Math.hypot(mx / rx, my, mz / rz) || 1;
    gb.quad(a, b, c, d, [mx / rx / L, my / L, mz / rz / L], [0, 0, 1, 0, 1, 1, 0, 1], PART.planter);
  }
}
