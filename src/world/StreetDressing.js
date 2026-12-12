// Street dressing for the neighbourhood streets: wooden utility poles with crossarms, insulators and
// the odd transformer, three sagging power lines between them (Miami's overhead wiring), fire
// hydrants along the sidewalks and green street-name blades at junctions. Built with the chunk
// props; each span belongs to the chunk holding its first pole, so nothing is built twice.
import { PART, ellipseLoop } from './buildings/GeoBuilder.js';
import { ZONE_KEYS } from './gen/layout.js';
import { rod } from './buildings/HouseYard.js';

export const dressingSettings = { enabled: true, span: 36 };
const WIRED = new Set(['suburbs', 'eastside', 'north', 'grove', 'callesol', 'keys', 'design', 'isles', 'rural', 'industrial']);
const h01 = (a, b, k) => { let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(k | 0, 83492791)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return (h ^ (h >>> 16)) / 4294967296; };
const NOMAT = [255, 255];

// pole positions along a road: [x, y, z, heading(along road), nx, nz(outward side)] (deterministic)
export function roadPoles(world, r) {
  const zk = ZONE_KEYS[r.zone];
  if (!WIRED.has(zk) || r.type === 'highway' || r.type === 'causeway' || r.hasDeck) return [];
  const P = r.pts, n = P.length / 3, side = h01(r.id, 3, 1) < 0.5 ? -1 : 1;
  const off = r.width / 2 + Math.max(0.6, (r.sidewalk || 0) - 0.6);
  // cumulative length
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 2] - P[i * 3 - 1]));
  const L = cum[n - 1], span = dressingSettings.span, out = [];
  if (L < span + 20) return out;
  const count = Math.floor((L - 24) / span), start = (L - count * span) / 2;
  let seg = 0;
  for (let k = 0; k <= count; k++) {
    const s = start + k * span;
    while (seg < n - 2 && cum[seg + 1] < s) seg++;
    const t = (s - cum[seg]) / Math.max(1e-6, cum[seg + 1] - cum[seg]);
    const ax = P[seg * 3], az = P[seg * 3 + 2], bx = P[seg * 3 + 3], bz = P[seg * 3 + 5];
    const dx = bx - ax, dz = bz - az, dl = Math.hypot(dx, dz) || 1;
    const nx = (-dz / dl) * side, nz = (dx / dl) * side;
    const x = ax + dx * t + nx * off, z = az + dz * t + nz * off;
    out.push([x, world.heightAt(x, z), z, Math.atan2(dx, dz), nx, nz]);
  }
  return out;
}

function pole(gb, p, i, roadId, col) {
  const [x, y, z, , nx, nz] = p, H = 10.5;
  gb.setParams({ wall: [0.36, 0.28, 0.2], mat: NOMAT });
  gb.obox(x, y - 0.3, z, 0.3, H + 0.3, 0.3, PART.plain, Math.atan2(nz, nx));
  // crossarm across the road (along the normal), three insulators
  gb.obox(x, y + H - 0.7, z, 2.4, 0.14, 0.14, PART.plain, Math.atan2(nz, nx));
  gb.setParams({ wall: [0.82, 0.86, 0.82] });
  for (const s of [-1, 0, 1]) gb.obox(x + nx * s * 1.0, y + H - 0.56, z + nz * s * 1.0, 0.1, 0.18, 0.1, PART.metal);
  // transformer can on some poles, and a streetlight-style service drop
  if (h01(roadId, i, 9) < 0.22) {
    gb.setParams({ wall: [0.52, 0.55, 0.52] });
    gb.prism(ellipseLoop(x + nx * 0.35, z + nz * 0.35, 0.32, 0.32, 10), y + H - 3.3, y + H - 2.1, PART.metal, { convex: true, smooth: true });
  }
  col.addBox(x, z, 0.32, 0.32, 0, y - 0.3, y + H);
}

function wires(gb, a, b) {
  const H = 10.5 - 0.48;
  gb.setParams({ wall: [0.06, 0.06, 0.07], mat: NOMAT });
  for (const s of [-1, 0, 1]) {
    const A = [a[0] + a[4] * s, a[1] + H, a[2] + a[5] * s], B = [b[0] + b[4] * s, b[1] + H, b[2] + b[5] * s];
    const span = Math.hypot(B[0] - A[0], B[2] - A[2]), sag = 0.35 + span * 0.018, SEG = 8;
    let prev = A;
    for (let k = 1; k <= SEG; k++) {
      const t = k / SEG;
      const q = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t - sag * 4 * t * (1 - t), A[2] + (B[2] - A[2]) * t];
      rod(gb, prev, q, 0.035);
      prev = q;
    }
  }
}

function hydrant(gb, x, y, z, yellow) {
  gb.setParams({ wall: yellow ? [0.95, 0.78, 0.12] : [0.82, 0.12, 0.1], mat: NOMAT });
  gb.prism(ellipseLoop(x, z, 0.16, 0.16, 8), y, y + 0.62, PART.metal, { convex: true, smooth: true });
  gb.prism(ellipseLoop(x, z, 0.2, 0.2, 8), y + 0.62, y + 0.72, PART.metal, { convex: true, smooth: true });
  gb.obox(x, y + 0.38, z, 0.5, 0.1, 0.1, PART.metal);
}

function streetSign(gb, x, y, z, hd) {
  gb.setParams({ wall: [0.55, 0.57, 0.6], mat: NOMAT });
  gb.obox(x, y, z, 0.08, 3.1, 0.08, PART.metal);
  gb.setParams({ wall: [0.06, 0.42, 0.2] });
  gb.obox(x, y + 2.75, z, 1.1, 0.24, 0.03, PART.plain, hd);
  gb.obox(x, y + 2.47, z, 1.1, 0.24, 0.03, PART.plain, hd + Math.PI / 2);
  gb.setParams({ wall: [0.92, 0.92, 0.9] });
  gb.obox(x, y + 2.75, z, 0.9, 0.06, 0.035, PART.plain, hd); // lettering band (reads as text at a distance)
  gb.obox(x, y + 2.47, z, 0.9, 0.06, 0.035, PART.plain, hd + Math.PI / 2);
}

// everything for one chunk (inC: is a point inside this chunk)
export function dressChunk(gb, world, key, inC, col) {
  let poles = 0;
  for (const r of world.chunkRoads[key] || []) {
    const ps = roadPoles(world, r);
    for (let i = 0; i < ps.length; i++) {
      if (!inC(ps[i][0], ps[i][2])) continue;
      pole(gb, ps[i], i, r.id, col); poles++;
      if (i + 1 < ps.length) wires(gb, ps[i], ps[i + 1]);
      // a hydrant on the sidewalk every third pole, between the poles
      if (i % 3 === 1 && i + 1 < ps.length) {
        const a = ps[i], b = ps[i + 1];
        const hx = (a[0] + b[0]) / 2 - a[4] * 0.3, hz = (a[2] + b[2]) / 2 - a[5] * 0.3;
        hydrant(gb, hx, world.heightAt(hx, hz), hz, h01(r.id, i, 4) < 0.4);
        col.addBox(hx, hz, 0.45, 0.45, 0, world.heightAt(hx, hz), world.heightAt(hx, hz) + 0.75);
      }
    }
  }
  // street-name blades on one corner of each neighbourhood junction
  for (const nd of world.R.nodes) {
    if (!inC(nd.x, nd.z) || (nd.edges || []).length < 3) continue;
    const zk = world.zoneKey(nd.x, nd.z);
    if (!WIRED.has(zk)) continue;
    let hw = 0, sw = 0;
    for (const e of nd.edges) { const r = world.R.roads[e]; hw = Math.max(hw, r.width / 2); sw = Math.max(sw, r.sidewalk || 0); }
    if (sw <= 0) continue;
    const c = h01(nd.x, nd.z, 2) < 0.5 ? 1 : -1, d = h01(nd.z, nd.x, 3) < 0.5 ? 1 : -1;
    const x = nd.x + c * (hw + sw * 0.5), z = nd.z + d * (hw + sw * 0.5);
    streetSign(gb, x, world.heightAt(x, z) + 0.15, z, 0);
    col.addBox(x, z, 0.12, 0.12, 0, nd.y, nd.y + 3);
  }
  return { poles };
}
