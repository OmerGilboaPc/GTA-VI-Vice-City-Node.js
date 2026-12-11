// Turns building specs into geometry (shell = always-loaded mass, detail = close-range extras).
import { PART, rectLoop, roundedRectLoop, ellipseLoop } from './GeoBuilder.js';
import { FACADE } from '../gen/lots.js';
import { RNG } from '../../core/rng.js';
import { MATERIAL_INDEX as M } from '../materials/manifest.js';
import { addFacadeKit } from './FacadeDetail.js';
import { NAMES } from '../../config/names.js';

const hex2rgb = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const SPACING = { [FACADE.curtain]: 1.6, [FACADE.punched]: 3.2, [FACADE.ribbon]: 2.6, [FACADE.deco]: 2.8, [FACADE.warehouse]: 5.5, [FACADE.house]: 3.0, [FACADE.balcony]: 1.8 };

// Real-world surface materials for a building (layers of the PBR material arrays). Picked from
// the seed so world generation stays identical. Returns [wall, roof].
export function buildingMaterials(b) {
  const h = ((b.seed * 2654435761) >>> 0) / 4294967296, h2 = ((b.seed * 40503 + 12345) % 65536) / 65536;
  let wall, roof = M.roofflat;
  switch (b.shape) {
    case 'house':
      wall = h < 0.55 ? M.stucco : h < 0.85 ? M.stucco2 : M.plaster;
      if (b.roofMetal) roof = M.corrugated;
      else if (b.roofTile === 'barrel') roof = M.rooftile;
      else if (b.roofTile === 'shingle') roof = M.rooftile2;
      else if (b.roof !== 'flat' && b.roof !== 'butterfly') roof = h2 < 0.8 ? M.rooftile : M.rooftile2;
      break;
    case 'warehouse': wall = h < 0.5 ? M.corrugated : h < 0.8 ? M.concrete : M.brick; break;
    case 'deco': wall = h < 0.7 ? M.stucco : M.stucco2; break;
    default:
      if (b.district === 'eastside' || b.district === 'industrial') wall = h < 0.45 ? M.brick : h < 0.75 ? M.stucco2 : M.concrete;
      else if (b.facade === FACADE.curtain) wall = h < 0.4 ? M.panel : h < 0.75 ? M.concrete : M.plaster;
      else wall = h < 0.5 ? M.plaster : h < 0.8 ? M.stucco2 : M.concrete;
  }
  return [wall ?? 255, roof ?? 255];
}

// deterministic 0..1 hash per building and purpose (keeps world generation unchanged)
const hash01 = (seed, k) => (((seed + k * 7919) * 2654435761) >>> 0) / 4294967296;

// House massing variant: classic box, main block + lower wing, corner tower, modern stacked
// cubes, or a split-level. Every variant still fills the footprint at ground level.
export function houseVariant(b) {
  if (b.shape !== 'house') return null;
  if (b._hv) return b._hv;
  const v = hash01(b.seed, 1);
  const twoFloors = b.h > 6;
  let hv = b.stilts || Math.min(b.w, b.d) < 7 ? 'classic'
    : v < 0.3 ? 'classic' : v < 0.55 ? 'wing' : v < 0.7 ? 'tower' : v < 0.85 && twoFloors ? 'modern' : v < 0.85 ? 'wing' : 'split';
  // styles keep to the massings that suit them
  const st = b.houseStyle;
  if ((st === 'ranch' || st === 'conch') && hv !== 'classic') hv = v < 0.6 ? 'classic' : 'wing';
  if (st === 'mimo' && (hv === 'tower' || hv === 'wing')) hv = twoFloors ? 'modern' : 'split';
  return (b._hv = hv);
}

export const houseStyle = (b) => (b.shape === 'house' ? b.houseStyle || 'classic' : null);

// Rect loop with chamfered corners (c = cut size; mask bit i cuts corner i: -x-z, +x-z, +x+z, -x+z)
function chamferLoop(cx, cz, w, d, c, mask = 15) {
  const hw = w / 2, hd = d / 2, out = [];
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  // directions to the previous and next corner from each corner
  const prev = [[0, 1], [-1, 0], [0, -1], [1, 0]], next = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  corners.forEach(([x, z], i) => {
    if (mask & (1 << i)) {
      out.push([cx + x + prev[i][0] * c, cz + z + prev[i][1] * c]);
      out.push([cx + x + next[i][0] * c, cz + z + next[i][1] * c]);
    } else out.push([cx + x, cz + z]);
  });
  return out;
}

// stack a prism of a loop from yb to yt (windows keep counting floors from the ground)
function storey(gb, b, loop, yb, yt, opts = {}) {
  gb.walls(loop, yb, yt, PART.facade, { convex: true, vBase: yb - b.y0, ...opts });
  gb.cap(loop, yt, true, opts.capPart ?? PART.roof);
}

function setFor(gb, b, overrides = {}) {
  const rng = new RNG(b.seed);
  gb.setParams({
    mat: b.mats || (b.mats = buildingMaterials(b)),
    floorH: b.floorH, spacing: (SPACING[b.facade] ?? 3) * rng.float(0.9, 1.15), style: b.facade, seed: b.seed % 256,
    gfH: b.shops || b.podiumH ? (b.shape === 'house' ? 0 : b.shape === 'box' && b.h <= 14 && shopUnits(b)?.arcade ? 4.2 : 5) : 0, top: Math.min(255, b.h - 0.8),
    wall: b.wall, glass: b.glass, emis: b.neon != null ? hex2rgb(b.neon) : [1, 0.85, 0.6], ...overrides,
  });
}

export function buildShell(gb, b) {
  const y0 = b.y0, H = b.h, base = y0 - 3; // extend below ground to hide slopes
  setFor(gb, b);
  const rng = new RNG(b.seed + 11);
  switch (b.shape) {
    case 'model': { // fallback when the model library is unavailable: a plain glass box
      const loop = rectLoop(b.x, b.z, b.w * 0.92, b.d * 0.92);
      gb.walls(loop, base, y0 + H, PART.facade, { convex: true, vBase: -3 });
      gb.cap(loop, y0 + H, true, PART.roof);
      break;
    }
    case 'box': case 'rounded': case 'ellipse': {
      let loop;
      const podium = b.podiumH > 0 && b.h > 40;
      const tw = podium ? b.w * rng.float(0.6, 0.8) : b.w, td = podium ? b.d * rng.float(0.6, 0.8) : b.d;
      if (podium) {
        gb.setParams({ style: FACADE.ribbon, gfH: 5, top: b.podiumH - 0.5, spacing: 3 });
        gb.prism(rectLoop(b.x, b.z, b.w, b.d), base, y0 + b.podiumH, PART.facade, { convex: true, vBase: -3 });
        setFor(gb, b, { gfH: 0 });
      }
      const ty0 = podium ? y0 + b.podiumH : base;
      if (b.shape === 'box') {
        const top = boxVariant(gb, b, tw, td, ty0, rng);
        crown(gb, b, top.loop, top.y, rng);
        if (b.h > 14 && officeVariant(b) !== 'penthouse' && !officeHelipad(b)) officeRoof(gb, b, top.loop, top.y, rng);
        break;
      }
      const rr = b.shape === 'rounded' ? rng.float(0.18, 0.4) : 0;
      const top = roundVariant(gb, b, tw, td, ty0, rr, podium);
      crown(gb, b, top.loop, top.y, rng);
      break;
    }
    case 'glass': glassTower(gb, b, rng); break;
    case 'tiered': {
      const tiers = rng.int(2, 4);
      let w = b.w, d = b.d, yb = base, vb = -3;
      for (let t = 0; t < tiers; t++) {
        const yt = y0 + H * [0.5, 0.75, 0.9, 1][t + (4 - tiers)] ;
        const top = t === tiers - 1 ? y0 + H : yt;
        const tv = condoVariant(b);
        const ox = tv === 'offset' ? (b.w - w) / 2 * (hash01(b.seed, 55) < 0.5 ? -1 : 1) : 0, oz = tv === 'offset' ? (b.d - d) / 2 * (hash01(b.seed, 56) < 0.5 ? -1 : 1) : 0;
        const loop = tv === 'rotated' && t > 0 ? chamferLoop(b.x, b.z, w, d, Math.min(w, d) * 0.29) : rectLoop(b.x + ox, b.z + oz, w, d);
        gb.setParams({ top: top - y0 - 0.8, gfH: t === 0 ? 5 : 0 });
        gb.walls(loop, yb, top, PART.facade, { convex: true, vBase: vb });
        gb.cap(loop, top, true, PART.roof);
        vb += top - yb; yb = top; w *= rng.float(0.72, 0.85); d *= rng.float(0.72, 0.85);
        if (t === tiers - 1) crown(gb, b, loop, top, rng);
      }
      break;
    }
    case 'slab': {
      if (condoVariant(b) !== 'classic') { const top = slabVariant(gb, b); crown(gb, b, top.loop, top.y, rng); break; }
      // balcony condo: core + continuous balcony slabs on the long faces
      const loop = rectLoop(b.x, b.z, b.w - 3.2, b.d - 3.2);
      gb.walls(loop, base, y0 + H, PART.facade, { convex: true, vBase: -3 });
      gb.cap(loop, y0 + H, true, PART.roof);
      const floors = Math.floor((H - 5) / b.floorH);
      gb.setParams({ wall: b.trim });
      for (let f = 1; f <= floors; f++) {
        const y = y0 + 5 + (f - 1) * b.floorH;
        slabRing(gb, rectLoop(b.x, b.z, b.w, b.d), y - 0.3, y, PART.slab);
      }
      setFor(gb, b);
      crown(gb, b, loop, y0 + H, rng);
      break;
    }
    case 'wave': {
      if (condoVariant(b) !== 'classic') { waveVariant(gb, b); break; }
      const rx = b.w / 2 - 2.5, rz = b.d / 2 - 2.5;
      const core = ellipseLoop(b.x, b.z, rx, rz, 28);
      gb.walls(core, base, y0 + H, PART.facade, { convex: true, smooth: true, vBase: -3 });
      gb.cap(core, y0 + H, true, PART.roof);
      const floors = Math.floor((H - 5) / b.floorH);
      const ph = rng.float(0, 6), amp = rng.float(1.4, 2.6), freq = rng.float(0.09, 0.16);
      gb.setParams({ wall: [0.94, 0.93, 0.9] });
      for (let f = 0; f <= floors; f++) {
        const y = y0 + 5 + f * b.floorH;
        const ox = Math.sin(f * freq + ph) * amp, oz = Math.cos(f * freq * 0.7 + ph) * amp * 0.5;
        const s = 1 + 0.04 * Math.sin(f * freq * 1.7 + ph);
        const ring = ellipseLoop(b.x + ox * 0.5, b.z + oz * 0.5, (rx + 2.2 + Math.abs(ox) * 0.5) * s, (rz + 2.2 + Math.abs(oz) * 0.5) * s, 24);
        slabRing(gb, ring, y - 0.35, y, PART.slab);
      }
      setFor(gb, b);
      break;
    }
    case 'stepped': {
      // terraced pyramid stepping back toward one side
      // variants: one-sided terraces (classic), symmetric ziggurat, or a pyramid stepping on both axes
      const sv = condoVariant(b);
      const steps = Math.max(4, Math.floor(H / (b.floorH * 3)));
      const dir = rng.chance(0.5) ? 1 : -1;
      const along = b.w > b.d ? 'x' : 'z';
      const full = along === 'x' ? b.w : b.d, other = along === 'x' ? b.d : b.w;
      let yb = base, vb = -3;
      for (let s = 0; s < steps; s++) {
        const top = y0 + (H * (s + 1)) / steps;
        const len = full * (1 - (s / steps) * 0.65);
        const off = sv === 'classic' ? (full - len) / 2 * dir : 0;
        const wid = sv === 'pyramid' ? other * (1 - (s / steps) * 0.45) : other;
        const loop = along === 'x' ? rectLoop(b.x + off, b.z, len, wid) : rectLoop(b.x, b.z + off, wid, len);
        gb.setParams({ top: top - y0 - 0.6 });
        gb.walls(loop, yb, top, PART.facade, { convex: true, vBase: vb });
        gb.cap(loop, top, true, s === steps - 1 ? PART.roof : PART.planter);
        if (s < steps - 1) { // terrace railing around the planted step
          gb.setParams({ wall: lightenTrim(b) });
          gb.walls(loop, top, top + 1.0, PART.solid, { convex: true });
          setFor(gb, b);
        }
        vb += top - yb; yb = top;
      }
      break;
    }
    case 'deco': {
      decoHotel(gb, b);
      break;
    }
    case 'house': {
      const ry = b.stilts ? y0 + 2.6 : y0;
      if (b.stilts) {
        gb.setParams({ wall: [0.45, 0.38, 0.3] });
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1]]) gb.box(b.x + sx * (b.w / 2 - 0.4), y0 - 3, b.z + sz * (b.d / 2 - 0.4), 0.35, 5.6, 0.35, PART.plain);
        gb.box(b.x, ry - 0.3, b.z, b.w + 2, 0.3, b.d + 2, PART.plain);
        setFor(gb, b);
      }
      const wallTop = ry + b.h - 0.6;
      gb.setParams({ top: 255 });
      houseMassing(gb, b, ry, base, wallTop, rng);
      break;
    }
    case 'warehouse': {
      const wv = warehouseVariant(b);
      if (wv !== 'saw') { warehouseMassing(gb, b, wv); break; }
      const loop = rectLoop(b.x, b.z, b.w, b.d);
      gb.walls(loop, base, y0 + b.h, PART.facade, { convex: true, vBase: -3 });
      if (b.roof === 'saw' && b.w > 18) {
        const teeth = Math.max(2, Math.floor(b.w / 12)), tw = b.w / teeth;
        gb.setParams({ wall: [0.55, 0.57, 0.6] });
        for (let t = 0; t < teeth; t++) {
          const x0 = b.x - b.w / 2 + t * tw, x1 = x0 + tw, yt = y0 + b.h, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
          gb.poly([[x0, yt, z0], [x1, yt + 2.5, z0], [x1, yt + 2.5, z1], [x0, yt, z1]], PART.metal);
          gb.setParams({ wall: [0.2, 0.25, 0.3] });
          gb.quad([x1, yt, z0], [x1, yt, z1], [x1, yt + 2.5, z1], [x1, yt + 2.5, z0], [-1, 0, 0], [0, 0, b.d, 0, b.d, 2.5, 0, 2.5], PART.glass);
          gb.poly([[x0, yt, z0], [x1, yt, z0], [x1, yt + 2.5, z0]], PART.metal);
          gb.poly([[x0, yt, z1], [x1, yt, z1], [x1, yt + 2.5, z1]], PART.metal);
          gb.setParams({ wall: [0.55, 0.57, 0.6] });
        }
        setFor(gb, b);
      } else gb.cap(loop, y0 + b.h, true, PART.roof);
      break;
    }
  }
}

function slabRing(gb, loop, y0, y1, part) {
  gb.walls(loop, y0, y1, part, { convex: true, smooth: true });
  gb.cap(loop, y1, true, part);
  gb.cap(loop, y0, false, part);
}
function neonRing(gb, loop, y, h) { gb.walls(loop, y - h / 2, y + h / 2, PART.neon, { convex: true, smooth: true }); }

function crown(gb, b, loop, yTop, rng) {
  if (b.crown === 'lights' && b.h > 35) {
    const cx = loop.reduce((s, p) => s + p[0], 0) / loop.length, cz = loop.reduce((s, p) => s + p[1], 0) / loop.length;
    const grow = loop.map((p) => [cx + (p[0] - cx) * 1.005 + Math.sign(p[0] - cx) * 0.05, cz + (p[1] - cz) * 1.005 + Math.sign(p[1] - cz) * 0.05]);
    const neon = b.neon ?? 0x40c0ff;
    gb.setParams({ emis: hex2rgb(neon) });
    gb.walls(grow, yTop - 1.2, yTop - 0.6, PART.neon, { convex: true, smooth: true });
    if (rng.chance(0.5)) gb.walls(grow, yTop - 6, yTop - 5.6, PART.neon, { convex: true, smooth: true });
  } else if (b.crown === 'spire' && b.h > 80) {
    gb.setParams({ wall: [0.75, 0.77, 0.8] });
    gb.box(b.x, yTop, b.z, 1.2, b.h * 0.18, 1.2, PART.metal);
    gb.setParams({ emis: [1, 0.15, 0.1] });
    gb.box(b.x, yTop + b.h * 0.18, b.z, 0.5, 0.6, 0.5, PART.neon);
  }
  setFor(gb, b);
}

// ---------- shape variants ----------
// Plain rectangular boxes (midrises and towers) get one of several massings. Returns the top
// loop and height for the crown.
// Which massing a box building gets (w, d: the tower's plan above any podium).
function officeKind(b, w, d) {
  const H = b.h, fh = b.floorH, v = hash01(b.seed, 2), mn = Math.min(w, d);
  if (H <= 14) return v < 0.3 && mn >= 10 ? 'chamfered shop' : 'shopfront';
  if (H <= 32) {
    const floors = Math.floor(H / fh);
    if (v < 0.18 && floors >= 3 && mn >= 12) return 'penthouse';
    if (v < 0.34 && mn >= 10) return 'chamfer';
    if (v < 0.48 && mn >= 10) return 'corner tower';
    if (v < 0.62 && mn >= 10 && floors >= 2) return 'bays';
    if (v < 0.76 && mn >= 18 && floors >= 3) return 'courtyard';
    if (v < 0.88 && mn >= 12) return 'glass corner';
    return 'plain';
  }
  if (v < 0.2) return 'setbacks';
  if (v < 0.38) return 'octagon';
  if (v < 0.54) return 'taper';
  if (v < 0.7 && H > 60) return 'twist';
  if (v < 0.82 && mn >= 14) return 'notched';
  if (v < 0.92 && mn >= 12) return 'glass corner';
  return 'plain';
}
// the tower plan above a podium, exactly as buildShell draws it
function boxPlan(b) {
  const rng = new RNG(b.seed + 11), podium = b.podiumH > 0 && b.h > 40;
  const w = podium ? b.w * rng.float(0.6, 0.8) : b.w, d = podium ? b.d * rng.float(0.6, 0.8) : b.d;
  return { w, d };
}
export const OFFICE_VARIANTS = ['penthouse', 'chamfer', 'corner tower', 'bays', 'courtyard', 'glass corner', 'plain', 'setbacks', 'octagon', 'taper', 'twist', 'notched'];
export function officeVariant(b) {
  if (b.shape !== 'box') return null;
  if (!b._ov) { const p = boxPlan(b); b._ov = officeKind(b, p.w, p.d); }
  return b._ov;
}
// punched / ribbon offices with horizontal brise-soleil louvres (drawn by the facade kit)
export function officeSunshade(b) {
  return b.shape === 'box' && b.h > 14 && (b.facade === FACADE.punched || b.facade === FACADE.ribbon) && hash01(b.seed, 12) < 0.4;
}
// cross plan: every corner recessed by n
function crossLoop(x, z, w, d, n) {
  const hw = w / 2, hd = d / 2;
  return [[-hw + n, -hd], [hw - n, -hd], [hw - n, -hd + n], [hw, -hd + n], [hw, hd - n], [hw - n, hd - n], [hw - n, hd], [-hw + n, hd], [-hw + n, hd - n], [-hw, hd - n], [-hw, -hd + n], [-hw + n, -hd + n]].map(([a, c]) => [x + a, z + c]);
}

function boxVariant(gb, b, w, d, yb, rng) {
  const y0 = b.y0, H = b.h, x = b.x, z = b.z, fh = b.floorH;
  const mn = Math.min(w, d), kind = officeKind(b, w, d);
  const top = (loop, y) => ({ loop, y });
  if (H <= 14) {
    // ---- low shop strips: decorative false fronts, some with a chamfered corner ----
    const chamfer = kind === 'chamfered shop';
    if (shopUnits(b)) { shopStrip(gb, b, yb); return top(rectLoop(x, z, w, d), y0 + H); }
    const loop = chamfer ? chamferLoop(x, z, w, d, mn * 0.2, 1 << Math.floor(hash01(b.seed, 6) * 4)) : rectLoop(x, z, w, d);
    storey(gb, b, loop, yb, y0 + H);
    if (!chamfer) falseFront(gb, b, w, d);
    return top(loop, y0 + H);
  }
  if (H <= 32) {
    // ---- midrise ----
    if (kind === 'penthouse') {
      // penthouse: top floor set back behind a terrace with a parapet
      const yT = y0 + H - fh;
      const main = rectLoop(x, z, w, d);
      storey(gb, b, main, yb, yT);
      gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] });
      gb.walls(rectLoop(x, z, w + 0.2, d + 0.2), yT, yT + 1.05, PART.solid, { convex: true });
      setFor(gb, b);
      const pent = rectLoop(x - w * 0.08, z - d * 0.08, w * 0.62, d * 0.62);
      storey(gb, b, pent, yT, y0 + H);
      // pergola over the open terrace
      gb.setParams({ wall: [0.45, 0.32, 0.22], mat: [M.wood, 255] });
      const px = x + w * 0.3, pz = z + d * 0.3;
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) gb.obox(px + sx * w * 0.1, yT, pz + sz * d * 0.1, 0.16, 2.6, 0.16, PART.plain);
      for (let k = -2; k <= 2; k++) gb.obox(px + k * w * 0.05, yT + 2.6, pz, 0.12, 0.14, d * 0.24, PART.plain);
      setFor(gb, b);
      return top(pent, y0 + H);
    }
    if (kind === 'chamfer') {
      // chamfered street corner(s)
      const mask = hash01(b.seed, 5) < 0.5 ? 1 << Math.floor(hash01(b.seed, 6) * 4) : 15;
      const loop = chamferLoop(x, z, w, d, mn * 0.2, mask);
      storey(gb, b, loop, yb, y0 + H);
      return top(loop, y0 + H);
    }
    if (kind === 'corner tower') {
      // corner tower rising above the roofline (Mediterranean / Deco revival)
      storey(gb, b, rectLoop(x, z, w, d), yb, y0 + H);
      const c = Math.floor(hash01(b.seed, 7) * 4), sx = c & 1 ? 1 : -1, sz = c & 2 ? 1 : -1;
      const ts = Math.min(6, mn * 0.32);
      const tx = x + sx * (w / 2 - ts / 2), tz = z + sz * (d / 2 - ts / 2);
      const tl = rectLoop(tx, tz, ts, ts);
      const tH = y0 + H + fh * 1.3;
      storey(gb, b, tl, y0 + H, tH);
      gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] });
      gb.walls(rectLoop(tx, tz, ts + 0.5, ts + 0.5), tH - 0.2, tH + 0.6, PART.solid, { convex: true });
      setFor(gb, b);
      if (hash01(b.seed, 8) < 0.5) roofRect(gb, b, tx, tz, ts, ts, tH + 0.6, 'hip', 1.4);
      return top(rectLoop(x, z, w, d), y0 + H);
    }
    if (kind === 'bays') {
      // projecting bay windows running up the long faces
      storey(gb, b, rectLoop(x, z, w, d), yb, y0 + H);
      const alongX = w >= d, L = alongX ? w : d, n = L > 24 ? 2 : 1;
      for (const side of [-1, 1]) for (let k = 0; k < n; k++) {
        const t = n === 1 ? 0 : (k ? 0.25 : -0.25) * L;
        const bx = alongX ? x + t : x + side * (w / 2 + 0.55), bz = alongX ? z + side * (d / 2 + 0.55) : z + t;
        const bl = alongX ? rectLoop(bx, bz, 3.4, 1.1) : rectLoop(bx, bz, 1.1, 3.4);
        storey(gb, b, bl, y0 + Math.max(3.4, fh), y0 + H - 0.6, { capPart: PART.solid });
        gb.cap(bl, y0 + Math.max(3.4, fh), false, PART.solid);
      }
      return top(rectLoop(x, z, w, d), y0 + H);
    }
    if (kind === 'courtyard') return officeCourtyard(gb, b, w, d, yb);
    if (kind === 'glass corner') return glassCorner(gb, b, w, d, yb);
    const loop = rectLoop(x, z, w, d);
    storey(gb, b, loop, yb, y0 + H);
    return top(loop, y0 + H);
  }
  // ---- tower ----
  if (kind === 'setbacks') {
    // wedding-cake setbacks
    const tiers = H > 90 ? 3 : 2, fr = tiers === 3 ? [0.62, 0.85, 1] : [0.7, 1];
    let tb = yb, tw = w, td = d, loop;
    for (let t = 0; t < tiers; t++) {
      const yt = y0 + H * fr[t];
      loop = rectLoop(x, z, tw, td);
      storey(gb, b, loop, tb, yt);
      tb = yt; tw *= 0.82; td *= 0.82;
    }
    return top(loop, y0 + H);
  }
  if (kind === 'octagon') {
    // octagonal plan: all four corners cut
    const loop = chamferLoop(x, z, w, d, mn * 0.22, 15);
    storey(gb, b, loop, yb, y0 + H);
    return top(loop, y0 + H);
  }
  if (kind === 'taper') {
    // tapering shaft: every few floors the plan shrinks a little
    const seg = Math.max(3, Math.round(H / fh / 8)) * fh;
    let tb = yb, loop;
    for (let k = 0; tb < y0 + H - 0.1; k++) {
      const yt = Math.min(y0 + H, (k === 0 ? y0 : tb) + seg);
      const s = 1 - 0.28 * ((Math.max(tb, y0) - y0) / H);
      loop = rectLoop(x, z, w * s, d * s);
      storey(gb, b, loop, tb, yt);
      tb = yt;
    }
    return top(loop, y0 + H);
  }
  if (kind === 'twist') {
    // twisting tower: square floor plates rotating up the height
    const s = mn * 0.72, segF = 2, seg = segF * fh, turn = (hash01(b.seed, 9) < 0.5 ? -1 : 1) * (0.35 + hash01(b.seed, 10) * 0.2);
    let tb = yb, loop;
    for (let k = 0; tb < y0 + H - 0.1; k++) {
      const yt = Math.min(y0 + H, (k === 0 ? y0 : tb) + seg);
      loop = rectLoop(x, z, s, s, turn * ((tb - y0) / H));
      storey(gb, b, loop, tb, yt, { capPart: PART.slab });
      tb = yt;
    }
    return top(loop, y0 + H);
  }
  if (kind === 'notched') {
    // cross plan above a full-footprint lobby: every corner recessed for the full height
    const lob = y0 + 5.4;
    storey(gb, b, rectLoop(x, z, w, d), yb, lob);
    const loop = crossLoop(x, z, w, d, mn * 0.2);
    gb.walls(loop, lob, y0 + H, PART.facade, { vBase: lob - y0 });
    gb.cap(loop, y0 + H, true, PART.roof);
    return top(rectLoop(x, z, w - mn * 0.4, d - mn * 0.4), y0 + H);
  }
  if (kind === 'glass corner') return glassCorner(gb, b, w, d, yb);
  const loop = rectLoop(x, z, w, d);
  storey(gb, b, loop, yb, y0 + H);
  return top(loop, y0 + H);
}

// Office with one corner cut out of the plan and filled by a full-height glass curtain-wall
// prism that rises a little above the roof.
function glassCorner(gb, b, w, d, yb) {
  const y0 = b.y0, H = b.h, x = b.x, z = b.z, hw = w / 2, hd = d / 2;
  const c = Math.floor(hash01(b.seed, 13) * 4), sx = c & 1 ? 1 : -1, sz = c & 2 ? 1 : -1;
  const cw = Math.min(10, w * 0.34), cd = Math.min(10, d * 0.34);
  // L-shaped main block (the footprint minus the corner)
  const main = [[-hw, -hd], [hw, -hd], [hw, hd - cd], [hw - cw, hd - cd], [hw - cw, hd], [-hw, hd]].map(([a, e]) => [x + a * sx, z + e * sz]);
  gb.walls(main, yb, y0 + H, PART.facade, { vBase: yb - y0 });
  gb.cap(main, y0 + H, true, PART.roof);
  const cl = rectLoop(x + sx * (hw - cw / 2), z + sz * (hd - cd / 2), cw, cd);
  gb.setParams({ style: FACADE.curtain, spacing: 1.6, wall: [0.72, 0.74, 0.77] });
  storey(gb, b, cl, yb, y0 + H + Math.min(4, b.floorH));
  setFor(gb, b);
  return { loop: rectLoop(x - sx * cw / 2, z - sz * cd / 2, w - cw, d - cd), y: y0 + H };
}

// Midrise office around a courtyard: a full ground floor, then a U (or L) of wings open to the
// street side, with planters in the court.
function officeCourtyard(gb, b, w, d, yb) {
  const y0 = b.y0, H = b.h, x = b.x, z = b.z, yG = y0 + 5.4;
  const face = b.facing || ['n', 's', 'e', 'w'][Math.floor(hash01(b.seed, 14) * 4)];
  const ns = face === 'n' || face === 's', U = ns ? w : d, D = ns ? d : w, sgn = face === 's' || face === 'e' ? 1 : -1;
  // local rect: u across the open face (centred), t from the back (0) to the front (D)
  const R = (u0, u1, t0, t1) => {
    const cu = (u0 + u1) / 2, ct = -D / 2 + (t0 + t1) / 2;
    return ns ? rectLoop(x + cu, z + sgn * ct, u1 - u0, t1 - t0) : rectLoop(x + sgn * ct, z + cu, t1 - t0, u1 - u0);
  };
  storey(gb, b, rectLoop(x, z, w, d), yb, yG);
  setFor(gb, b, { gfH: 0 });
  const bd = D * 0.4, sw = U * 0.3, ell = hash01(b.seed, 15) < 0.3;
  const back = R(-U / 2, U / 2, 0, bd);
  storey(gb, b, back, yG, y0 + H);
  storey(gb, b, R(-U / 2, -U / 2 + sw, bd, D), yG, y0 + H);
  if (!ell) storey(gb, b, R(U / 2 - sw, U / 2, bd, D), yG, y0 + H);
  // planters in the court
  gb.setParams({ wall: [0.3, 0.45, 0.25], mat: [255, 255] });
  const pl = R(-U / 2 + sw + 1.5, (ell ? U / 2 : U / 2 - sw) - 1.5, bd + 1.5, D - 2);
  const px = pl.reduce((a, p) => a + p[0], 0) / 4, pz = pl.reduce((a, p) => a + p[1], 0) / 4;
  gb.obox(px, yG, pz, ns ? 1.2 : 4, 0.6, ns ? 4 : 1.2, PART.planter);
  setFor(gb, b);
  return { loop: back, y: y0 + H };
}

// helipad on an office roof that is flat and wide enough at the top
function officeHelipad(b) {
  if (b.crown !== 'helipad' || b.h <= 60) return false;
  const p = boxPlan(b), k = officeVariant(b);
  return Math.min(p.w, p.d) > 22 && (k === 'plain' || k === 'octagon' || k === 'notched' || k === 'glass corner');
}

// Lobby entrance canopy on two posts, on the office's street side (detail range)
function officeCanopy(gb, b) {
  const k = officeVariant(b);
  if (b.shops || b.awning || (b.podiumH > 0 && b.h > 40) || k === 'twist') return;
  const p = boxPlan(b);
  // bays project from the middle of the long faces: put the entrance on a short face there
  let face = b.facing || (p.w >= p.d ? 's' : 'e');
  if (k === 'bays') face = p.w >= p.d ? 'e' : 's';
  const ns = face === 'n' || face === 's', sg = face === 's' || face === 'e' ? 1 : -1;
  const half = ns ? p.d / 2 : p.w / 2, L = Math.min(10, (ns ? p.w : p.d) * 0.4), out = 2.8, y = b.y0 + 4.3;
  const cx = ns ? b.x : b.x + sg * (half + out / 2), cz = ns ? b.z + sg * (half + out / 2) : b.z;
  gb.setParams({ wall: b.trim || [0.92, 0.92, 0.9] });
  gb.obox(cx, y, cz, ns ? L : out, 0.28, ns ? out : L, PART.slab);
  gb.setParams({ wall: [0.55, 0.57, 0.6] });
  for (const s2 of [-1, 1]) {
    const px = ns ? cx + s2 * (L / 2 - 0.3) : b.x + sg * (half + out - 0.3), pz = ns ? b.z + sg * (half + out - 0.3) : cz + s2 * (L / 2 - 0.3);
    gb.obox(px, b.y0, pz, 0.18, 4.3, 0.18, PART.metal);
  }
  setFor(gb, b);
}

// Screened mechanical penthouse (louvred metal box) and cooling units on an office roof.
function officeRoof(gb, b, loop, y, rng) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [px, pz] of loop) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, bw = x1 - x0, bd = z1 - z0;
  if (bw < 8 || bd < 8) return;
  const pw = bw * 0.26, pd = bd * 0.26, ox = (hash01(b.seed, 16) - 0.5) * bw * 0.12, oz = (hash01(b.seed, 17) - 0.5) * bd * 0.12;
  gb.setParams({ wall: [0.6, 0.62, 0.64], mat: [255, 255] });
  const sl = rectLoop(cx + ox, cz + oz, pw, pd);
  gb.walls(sl, y, y + 3.2, PART.metal, { convex: true });
  gb.cap(sl, y + 3.2, true, PART.roof);
  setFor(gb, b);
  roofPlant(gb, b, cx, cz, bw * 0.5, bd * 0.5, y, rng);
}

// Low shop strips: a decorative raised parapet on every face (stepped Deco, Mission arch-like
// centre block or a plain band), like Miami's 1930s-50s commercial fronts.
function falseFront(gb, b, w, d) {
  const y = b.y0 + b.h, kind = Math.floor(hash01(b.seed, 11) * 3);
  gb.setParams({ wall: b.wall });
  const faces = [[b.x, b.z - d / 2, w, 0], [b.x, b.z + d / 2, w, 0], [b.x - w / 2, b.z, d, 1], [b.x + w / 2, b.z, d, 1]];
  for (const [cx, cz, L, alongZ] of faces) {
    const piece = (off, len, h) => gb.obox(alongZ ? cx : cx + off, y, alongZ ? cz + off : cz, alongZ ? 0.3 : len, h, alongZ ? len : 0.3, PART.solid);
    if (kind === 0) { piece(0, L + 0.3, 0.9); piece(0, L * 0.45, 1.9); piece(0, L * 0.2, 2.7); }      // stepped Deco
    else if (kind === 1) { piece(0, L + 0.3, 0.7); piece(0, L * 0.34, 2.2); }                         // raised centre panel
    else piece(0, L + 0.3, 1.2);                                                                      // plain high band
  }
  gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] });
  for (const [cx, cz, L, alongZ] of faces) gb.obox(cx, y + (kind === 2 ? 1.2 : kind === 1 ? 0.7 : 0.9), cz, alongZ ? 0.45 : L + 0.5, 0.12, alongZ ? L + 0.5 : 0.45, PART.solid);
  setFor(gb, b);
}

// ---------- shop strips: a row of separate little storefronts (Calle Sol and other strips) ----------
// The street frontage is split into 1-4 units, each the full lot depth with its own height (never
// above the lot height), colour, parapet and shop name. A quarter of the Calle Sol strips have an
// arcade: the shops sit behind a row of arches carrying the upper floors.
const CALLE = [[0.95, 0.62, 0.38], [0.98, 0.84, 0.36], [0.35, 0.78, 0.76], [0.95, 0.5, 0.48], [0.62, 0.82, 0.48], [0.95, 0.7, 0.75], [0.55, 0.7, 0.92], [0.92, 0.88, 0.8], [0.98, 0.76, 0.52], [0.7, 0.6, 0.88]];
const SIGN_NEON = [0xff5a3c, 0xffd23f, 0x3cf0ff, 0xff3fa4, 0x7cff6b, 0xfff4d6];
export const PARAPETS = ['deco', 'centre', 'band', 'mission'];
export function shopUnits(b) {
  if (b._su !== undefined) return b._su;
  b._su = null;
  if (b.shape !== 'box' || b.h > 14 || !b.shops || officeVariant(b) !== 'shopfront') return null;
  const face = b.facing || (b.w >= b.d ? 's' : 'e');
  const ns = face === 'n' || face === 's', sgn = face === 's' || face === 'e' ? 1 : -1;
  const F = ns ? b.w : b.d, D = ns ? b.d : b.w;
  const n = Math.max(1, Math.min(4, Math.round(F / (6.5 + hash01(b.seed, 110) * 3.5))));
  const wts = [];
  for (let i = 0; i < n; i++) wts.push(0.75 + hash01(b.seed, 111 + i) * 0.5);
  const sum = wts.reduce((a, c) => a + c, 0), fh = b.floorH;
  const tall = Math.floor(hash01(b.seed, 119) * n); // this unit keeps the lot height
  const units = [];
  let u = -F / 2, prev = -1;
  for (let i = 0; i < n; i++) {
    const wu = (F * wts[i]) / sum, hv = hash01(b.seed, 120 + i);
    const floors = hv < 0.35 ? 1 : hv < 0.8 ? 2 : 3;
    let h = i === tall ? b.h : Math.min(b.h, 5.6 + (floors - 1) * fh);
    h = Math.max(Math.min(b.h, 5.4), h);
    let c = Math.floor(hash01(b.seed, 130 + i) * CALLE.length);
    if (c === prev) c = (c + 3) % CALLE.length;
    prev = c;
    units.push({
      u0: u, u1: u + wu, h, wall: CALLE[c], parapet: PARAPETS[Math.floor(hash01(b.seed, 140 + i) * PARAPETS.length)],
      name: Math.floor(hash01(b.seed, 150 + i) * NAMES.shops.length), neon: SIGN_NEON[Math.floor(hash01(b.seed, 155 + i) * SIGN_NEON.length)],
      balcony: h >= 8 && hash01(b.seed, 160 + i) < 0.55,
    });
    u += wu;
  }
  const arcade = b.district === 'callesol' && D >= 10 && b.h >= 6 && hash01(b.seed, 170) < 0.25;
  return (b._su = { ns, sgn, F, D, units, arcade, nx: ns ? 0 : sgn, nz: ns ? sgn : 0 });
}
// world point of local (u along the frontage, t across the depth, front at t = sgn*D/2)
const stripAt = (b, S, u, t) => (S.ns ? [b.x + u, b.z + t] : [b.x + t, b.z + u]);
function stripRect(b, S, u0, u1, t0, t1) {
  const [cx, cz] = stripAt(b, S, (u0 + u1) / 2, (t0 + t1) / 2);
  return S.ns ? rectLoop(cx, cz, u1 - u0, Math.abs(t1 - t0)) : rectLoop(cx, cz, Math.abs(t1 - t0), u1 - u0);
}
// sign positions, one per unit above its storefront (pure: no geometry needed)
export function shopSigns(b) {
  const S = shopUnits(b);
  if (!S) return [];
  const front = (S.sgn * S.D) / 2, y = b.y0 + (S.arcade ? 4.35 : 5.05);
  return S.units.map((un) => {
    const [x, z] = stripAt(b, S, (un.u0 + un.u1) / 2, front);
    return { x, z, y, w: Math.min(4.4, (un.u1 - un.u0) * 0.8), h: 0.8, nx: S.nx, nz: S.nz, tx: -S.nz, tz: S.nx, name: un.name, neon: un.neon };
  });
}

function shopStrip(gb, b, yb) {
  const S = shopUnits(b), y0 = b.y0, D = S.D, front = (S.sgn * D) / 2;
  for (const un of S.units) {
    const top = y0 + un.h;
    gb.setParams({ wall: un.wall });
    if (S.arcade) {
      // ground floor recessed behind arches, upper floors on top across the full depth
      const yA = y0 + 4.2, inner = front - S.sgn * 2.6;
      storey(gb, b, stripRect(b, S, un.u0, un.u1, -front, inner), yb, yA);
      const up = stripRect(b, S, un.u0, un.u1, -D / 2, D / 2), yt = Math.max(top, yA + 1.2);
      gb.walls(up, yA, yt, PART.facade, { convex: true, vBase: yA - y0 });
      gb.cap(up, yt, true, PART.roof);
      gb.cap(up, yA, false, PART.solid);
      const A = stripAt(b, S, un.u0, front), B = stripAt(b, S, un.u1, front);
      arcadeFace(gb, A[0], A[1], B[0], B[1], S.nx, S.nz, y0 - 0.3, yA, Math.max(1, Math.round((un.u1 - un.u0) / 3.4)), { pier: 0.45, thick: 0.4 });
      shopParapet(gb, b, S, un, yt);
    } else {
      storey(gb, b, stripRect(b, S, un.u0, un.u1, -D / 2, D / 2), yb, top);
      shopParapet(gb, b, S, un, top);
    }
  }
  setFor(gb, b);
}

// coping round the unit's roof and a decorative false front on its street face
function shopParapet(gb, b, S, un, top) {
  const D = S.D, front = (S.sgn * D) / 2, L = un.u1 - un.u0, cu = (un.u0 + un.u1) / 2;
  gb.setParams({ wall: un.wall });
  gb.walls(stripRect(b, S, un.u0, un.u1, -D / 2, D / 2), top, top + 0.45, PART.solid, { convex: true });
  const piece = (off, len, h) => {
    const [x, z] = stripAt(b, S, cu + off, front - S.sgn * 0.1);
    gb.obox(x, top, z, S.ns ? len : 0.3, h, S.ns ? 0.3 : len, PART.solid);
  };
  if (un.parapet === 'deco') { piece(0, L, 0.9); piece(0, L * 0.45, 1.9); piece(0, L * 0.2, 2.7); }
  else if (un.parapet === 'centre') { piece(0, L, 0.7); piece(0, L * 0.34, 2.2); }
  else if (un.parapet === 'band') piece(0, L, 1.2);
  else {
    // Mission revival: a curved central gable rising out of a low band
    const hump = Math.min(1.8, L * 0.18);
    profileWall(gb, stripAt(b, S, un.u0, front + S.sgn * 0.05), stripAt(b, S, un.u1, front + S.sgn * 0.05), S.nx, S.nz, top, (s) => {
      const q = (s - 0.5) / 0.32;
      return 0.6 + (Math.abs(q) < 1 ? hump * Math.sqrt(1 - q * q) : 0);
    }, 0.3, 16);
  }
  gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] });
  const [x, z] = stripAt(b, S, cu, front + S.sgn * 0.05);
  gb.obox(x, top + (un.parapet === 'band' ? 1.2 : un.parapet === 'centre' ? 0.7 : un.parapet === 'deco' ? 0.9 : 0.6) - 0.05, z, S.ns ? L + 0.1 : 0.5, 0.12, S.ns ? 0.5 : L + 0.1, PART.solid);
  setFor(gb, b);
}

// Wall in the vertical plane A-B (outward normal n, thickness going inward) whose top follows
// y0 + height(s), s = 0..1 along A-B: built as vertical strips with front, back and top faces.
function profileWall(gb, A, B, nx, nz, y0, height, thick, seg) {
  const P = (s, y, o) => [A[0] + (B[0] - A[0]) * s - nx * o, y, A[1] + (B[1] - A[1]) * s - nz * o];
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  for (let k = 0; k < seg; k++) {
    const s0 = k / seg, s1 = (k + 1) / seg, h0 = y0 + height(s0), h1 = y0 + height(s1);
    gb.quad(P(s0, y0, 0), P(s1, y0, 0), P(s1, h1, 0), P(s0, h0, 0), [nx, 0, nz], [s0 * L, 0, s1 * L, 0, s1 * L, h1 - y0, s0 * L, h0 - y0], PART.solid);
    gb.quad(P(s0, y0, thick), P(s1, y0, thick), P(s1, h1, thick), P(s0, h0, thick), [-nx, 0, -nz], [s0 * L, 0, s1 * L, 0, s1 * L, h1 - y0, s0 * L, h0 - y0], PART.solid);
    gb.quad(P(s0, h0, 0), P(s1, h1, 0), P(s1, h1, thick), P(s0, h0, thick), [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], PART.solid);
  }
  const ex = (B[0] - A[0]) / L, ez = (B[1] - A[1]) / L;
  for (const [s, sg] of [[0, -1], [1, 1]]) {
    const h = y0 + height(s);
    gb.quad(P(s, y0, 0), P(s, y0, thick), P(s, h, thick), P(s, h, 0), [ex * sg, 0, ez * sg], [0, 0, thick, 0, thick, h - y0, 0, h - y0], PART.solid);
  }
}

// ---------- condos: slab, wave, stepped and tiered variants ----------
const lightenTrim = (b) => (b.trim || [0.95, 0.95, 0.93]).map((v) => Math.min(1, v + (1 - v) * 0.5));
export function condoVariant(b) {
  const v = hash01(b.seed, 50);
  switch (b.shape) {
    case 'slab': return v < 0.3 ? 'classic' : v < 0.55 ? 'staggered' : v < 0.8 ? 'roundend' : 'setback';
    // (the twist turns an elongated ring around the core, so it needs a near-round plan)
    case 'wave': return v < 0.3 ? 'classic' : v < 0.55 ? (Math.abs(b.w - b.d) < 6 ? 'twist' : 'pinwheel') : v < 0.8 ? 'pinwheel' : 'tapered';
    case 'stepped': return v < 0.35 ? 'classic' : v < 0.7 ? 'ziggurat' : 'pyramid';
    case 'tiered': return v < 0.35 ? 'classic' : v < 0.7 ? 'rotated' : 'offset';
    default: return null;
  }
}
// balcony slab and its solid white parapet
function balcony(gb, b, loop, y, smooth = false) {
  gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] });
  slabRing(gb, loop, y - 0.3, y, PART.slab);
  gb.setParams({ wall: lightenTrim(b) });
  gb.walls(loop, y, y + 1.0, PART.solid, { convex: true, smooth });
  setFor(gb, b);
}

// Slab condos: staggered balconies, stadium-shaped (rounded ends) plan, or a setback top
function slabVariant(gb, b) {
  const v = condoVariant(b), y0 = b.y0, H = b.h, fh = b.floorH, base = y0 - 3, x = b.x, z = b.z;
  const floors = Math.floor((H - 5) / fh), alongX = b.w >= b.d;
  if (v === 'roundend') {
    const r = Math.min(b.w, b.d) * 0.45;
    const core = roundedRectLoop(x, z, b.w - 3.2, b.d - 3.2, Math.max(0.5, r - 1.6), 6);
    gb.walls(core, base, y0 + H, PART.facade, { convex: true, smooth: true, vBase: -3 });
    gb.cap(core, y0 + H, true, PART.roof);
    const outer = roundedRectLoop(x, z, b.w, b.d, r, 6);
    for (let f = 1; f < floors; f++) balcony(gb, b, outer, y0 + 5 + (f - 1) * fh, true);
    return { loop: core, y: y0 + H };
  }
  if (v === 'setback') {
    const yS = y0 + 5 + Math.floor(floors * 0.7) * fh;
    const lw = b.w - 3.2, ld = b.d - 3.2, uw = alongX ? lw * 0.75 : lw * 0.8, ud = alongX ? ld * 0.8 : ld * 0.75;
    const low = rectLoop(x, z, lw, ld), up = rectLoop(x, z, uw, ud);
    gb.walls(low, base, yS, PART.facade, { convex: true, vBase: -3 });
    gb.cap(low, yS, true, PART.roof);
    gb.walls(up, yS, y0 + H, PART.facade, { convex: true, vBase: yS - y0 });
    gb.cap(up, y0 + H, true, PART.roof);
    for (let f = 1; f < floors; f++) {
      const y = y0 + 5 + (f - 1) * fh;
      balcony(gb, b, y < yS ? rectLoop(x, z, b.w, b.d) : rectLoop(x, z, uw + 3.2, ud + 3.2), y);
    }
    gb.setParams({ wall: lightenTrim(b) });
    gb.walls(rectLoop(x, z, b.w, b.d), yS, yS + 1.0, PART.solid, { convex: true }); // roof-terrace rail
    setFor(gb, b);
    return { loop: up, y: y0 + H };
  }
  // staggered: balconies shift back and forth along the long side, floor by floor
  const core = rectLoop(x, z, b.w - 3.2, b.d - 3.2);
  gb.walls(core, base, y0 + H, PART.facade, { convex: true, vBase: -3 });
  gb.cap(core, y0 + H, true, PART.roof);
  for (let f = 1; f < floors; f++) {
    // each floor's balcony covers 60% of the length, wrapping one end; the end swaps floor by floor
    const full = alongX ? b.w : b.d, L = full * 0.6, sh = (f % 2 ? 1 : -1) * (full - L) / 2;
    const loop = alongX ? rectLoop(x + sh, z, L, b.d) : rectLoop(x, z + sh, b.w, L);
    balcony(gb, b, loop, y0 + 5 + (f - 1) * fh);
  }
  return { loop: core, y: y0 + H };
}

// Wave condos: twisting, pinwheel (balconies alternate direction in groups of floors) or tapering
function waveVariant(gb, b) {
  const v = condoVariant(b), y0 = b.y0, H = b.h, fh = b.floorH, base = y0 - 3, x = b.x, z = b.z;
  const rx = b.w / 2 - 2.5, rz = b.d / 2 - 2.5, floors = Math.floor((H - 5) / fh);
  if (v === 'tapered') {
    // core in segments that shrink with height; balconies follow
    const seg = 4 * fh;
    let yb = base;
    for (let k = 0; yb < y0 + H - 0.1; k++) {
      const yt = Math.min(y0 + H, (k === 0 ? y0 : yb) + seg), s = 1 - 0.3 * ((Math.max(yb, y0) - y0) / H);
      const core = ellipseLoop(x, z, rx * s, rz * s, 28);
      gb.walls(core, yb, yt, PART.facade, { convex: true, smooth: true, vBase: yb - y0 });
      gb.cap(core, yt, true, PART.roof);
      yb = yt;
    }
    for (let f = 0; f < floors; f++) {
      const y = y0 + 5 + f * fh, s = 1 - 0.3 * ((y - y0) / H);
      balcony(gb, b, ellipseLoop(x, z, rx * s + 2.2, rz * s + 2.2, 24), y, true);
    }
    return;
  }
  const core = ellipseLoop(x, z, rx, rz, 28);
  gb.walls(core, base, y0 + H, PART.facade, { convex: true, smooth: true, vBase: -3 });
  gb.cap(core, y0 + H, true, PART.roof);
  const turn = (hash01(b.seed, 51) < 0.5 ? -1 : 1) * (0.05 + hash01(b.seed, 52) * 0.04);
  for (let f = 0; f < floors; f++) {
    const y = y0 + 5 + f * fh;
    let ring;
    if (v === 'twist') {
      // balconies extend along a slowly rotating axis: a corkscrew silhouette
      // (an elongated ellipse turned a little more on each floor; the short axis stays tight to the core)
      const m = Math.max(rx, rz);
      ring = ellipseLoop(x, z, m + 3.8, m + 1.3, 28, f * turn);
    } else {
      // pinwheel: every three floors the deep side of the balconies swings a quarter turn around the tower
      const g = Math.floor(f / 3) % 4, a = g * Math.PI / 2, o = Math.min(2.8, Math.min(rx, rz) * 0.1 + 1.2);
      ring = ellipseLoop(x + Math.cos(a) * o, z + Math.sin(a) * o, rx + 1.2 + o, rz + 1.2 + o, 28);
    }
    balcony(gb, b, ring, y, true);
  }
}

// ---------- glass towers (lots that used low-poly model prototypes, see modelLots.PROCEDURAL) ----------
// Variants: slanted roof, sail (one face bowed out) with a blade fin, notched cross plan, stacked
// offset blocks, faceted corners, stone podium with a glass shaft, twin shafts with a sky bridge,
// and a stepped crown with a mast. Each keeps the lot's footprint and height.
const GLASS_HINT = { mz_octa: 'faceted', mz_bevel: 'faceted', mz_tier: 'stacked', podium_tower: 'podium', twin_bridge: 'twin', deco_spire: 'spire', mz_steeple: 'spire' };
const GLASS_ALL = ['slant', 'sail', 'notched', 'stacked', 'faceted', 'podium', 'twin', 'spire'];
export const GLASS_VARIANTS = GLASS_ALL;
export function glassVariant(b) {
  if (b.shape !== 'glass') return null;
  if (b._gv) return b._gv;
  const mn = Math.min(b.w, b.d), mx = Math.max(b.w, b.d);
  const ok = (v) => (v !== 'twin' || (mx / mn >= 1.45 && mn >= 12)) && (v !== 'sail' || mn >= 14) && (v !== 'stacked' || b.h >= 40) && (v !== 'podium' || mn >= 16);
  const hint = GLASS_HINT[b.glassFrom];
  let v = hint && hash01(b.seed, 60) < 0.6 ? hint : GLASS_ALL[Math.floor(hash01(b.seed, 61) * GLASS_ALL.length)];
  // fall back through the list (seeded start) until a variant fits the lot
  for (let k = 0; !ok(v) && k < GLASS_ALL.length; k++) v = GLASS_ALL[(Math.floor(hash01(b.seed, 62) * 8) + k) % GLASS_ALL.length];
  if (!ok(v)) v = 'spire';
  return (b._gv = v);
}

// walls and roof of a prism whose top follows top(x, z) (a sloped plane): used for slanted crowns.
// No facade edges are recorded, so the 3D kit stops below the slope.
function slopedPrism(gb, b, loop, yb, top) {
  const n = loop.length, edges = gb.edges; gb.edges = null;
  const cx = loop.reduce((s2, p) => s2 + p[0], 0) / n, cz = loop.reduce((s2, p) => s2 + p[1], 0) / n;
  const sp = gb.cur.spacing, vBase = yb - b.y0;
  for (let i = 0; i < n; i++) {
    const A = loop[i], B = loop[(i + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (L < 1e-4) continue;
    let nx = B[1] - A[1], nz = -(B[0] - A[0]); nx /= L; nz /= L;
    if (((A[0] + B[0]) / 2 - cx) * nx + ((A[1] + B[1]) / 2 - cz) * nz < 0) { nx = -nx; nz = -nz; }
    const pad = (L - Math.floor(L / sp) * sp) / 2, uA = -pad, uB = L - pad;
    gb._span = [uA, uB];
    const tA = top(A[0], A[1]), tB = top(B[0], B[1]);
    const i0 = gb.vertex(A[0], yb, A[1], nx, 0, nz, uA, vBase, PART.facade);
    const i1 = gb.vertex(B[0], yb, B[1], nx, 0, nz, uB, vBase, PART.facade);
    const i2 = gb.vertex(B[0], tB, B[1], nx, 0, nz, uB, vBase + tB - yb, PART.facade);
    const i3 = gb.vertex(A[0], tA, A[1], nx, 0, nz, uA, vBase + tA - yb, PART.facade);
    gb.tri(i0, i1, i2, nx, 0, nz); gb.tri(i0, i2, i3, nx, 0, nz);
  }
  gb._span = [-1e5, 1e5];
  gb.edges = edges;
  gb.poly(loop.map((p) => [p[0], top(p[0], p[1]), p[1]]), PART.roof);
}

// rooftop plant on a flat roof of size w x d at (x, yTop, z)
function roofPlant(gb, b, x, z, w, d, yTop, rng) {
  if (w < 6 || d < 6) return;
  gb.setParams({ wall: [0.68, 0.69, 0.7], mat: [255, 255] });
  const n = Math.min(4, 1 + Math.floor(w * d / 120));
  for (let i = 0; i < n; i++) gb.obox(x + rng.float(-w / 2 + 2.5, w / 2 - 2.5), yTop, z + rng.float(-d / 2 + 2.5, d / 2 - 2.5), rng.float(1.4, 3), rng.float(0.9, 2), rng.float(1.4, 2.6), PART.metal, 0, false, true);
  setFor(gb, b);
}

function glassTower(gb, b, rng) {
  const v = glassVariant(b), y0 = b.y0, H = b.h, x = b.x, z = b.z, w = b.w, d = b.d, fh = b.floorH, base = y0 - 3;
  const mn = Math.min(w, d), alongX = w >= d, lobby = y0 + 5.4;
  setFor(gb, b, { gfH: 5 });
  const lobbyBase = () => { storey(gb, b, rectLoop(x, z, w, d), base, lobby); setFor(gb, b, { gfH: 0 }); };
  const trim = b.trim || [0.92, 0.92, 0.9];
  switch (v) {
    case 'slant': {
      // roof cut on a slope along the long axis (a 25-40% drop over the plan)
      const yL = y0 + H * (0.8 - hash01(b.seed, 63) * 0.08), dir = hash01(b.seed, 64) < 0.5 ? -1 : 1;
      const loop = rectLoop(x, z, w, d);
      gb.walls(loop, base, yL, PART.facade, { convex: true, vBase: -3 });
      const L = alongX ? w : d;
      slopedPrism(gb, b, loop, yL, (px, pz) => yL + (y0 + H - yL) * (0.5 + dir * ((alongX ? px - x : pz - z) / L)));
      gb.setParams({ wall: [0.7, 0.72, 0.75], mat: [255, 255] });
      const hx = alongX ? x + dir * (w / 2 - 0.2) : x, hz = alongX ? z : z + dir * (d / 2 - 0.2);
      gb.obox(hx, y0 + H, hz, alongX ? 0.4 : w, 0.5, alongX ? d : 0.4, PART.metal); // crest rail
      setFor(gb, b);
      return;
    }
    case 'sail': {
      // three straight faces and one long face bowed out as an arc, plus a blade fin at one end
      lobbyBase();
      const bulge = Math.min(6, mn * 0.22), hw = (alongX ? w : d) / 2, hd = (alongX ? d : w) / 2, side = hash01(b.seed, 65) < 0.5 ? -1 : 1;
      const pts = [[-hw, -hd * side], [hw, -hd * side]];
      // circular arc from (hw, hd - bulge) to (-hw, hd - bulge) through (0, hd)
      const R = (hw * hw + bulge * bulge) / (2 * bulge), cy = hd - R, a0 = Math.atan2(hd - bulge - cy, hw);
      for (let k = 0; k <= 10; k++) { const a = a0 + (Math.PI - 2 * a0) * (k / 10); pts.push([Math.cos(a) * R, (cy + Math.sin(a) * R) * side]); }
      const loop = pts.map(([u, t]) => (alongX ? [x + u, z + t] : [x + t, z + u]));
      storey(gb, b, loop, lobby, y0 + H);
      // blade fin rising past the roof at one end of the arc
      gb.setParams({ wall: trim, mat: [b.mats?.[0] ?? 255, 255] });
      const fu = (hash01(b.seed, 66) < 0.5 ? -1 : 1) * (hw - 0.6), extra = Math.min(16, H * 0.12);
      const fx = alongX ? x + fu : x, fz = alongX ? z : z + fu;
      gb.obox(fx, y0 + H - 2, fz, alongX ? 0.8 : hd * 0.7, extra + 2, alongX ? hd * 0.7 : 0.8, PART.solid, 0, false, true);
      setFor(gb, b);
      return;
    }
    case 'notched': {
      // cross plan: every corner recessed for the full height above the lobby
      lobbyBase();
      const n = mn * 0.22, loop = crossLoop(x, z, w, d, n);
      gb.walls(loop, lobby, y0 + H, PART.facade, { vBase: lobby - y0 });
      gb.cap(loop, y0 + H, true, PART.roof);
      roofPlant(gb, b, x, z, w - 2 * n, d - 2 * n, y0 + H, rng);
      return;
    }
    case 'stacked': {
      // 3-4 blocks shifted against each other inside the lot, terrace rails on the overhangs
      const K = H > 90 ? 4 : 3;
      let yb = base, prev = null;
      for (let k = 0; k < K; k++) {
        const yt = k === K - 1 ? y0 + H : y0 + Math.round((H * (k + 1)) / K / fh) * fh;
        const bw = k === 0 ? w : w * (0.74 + hash01(b.seed, 70 + k) * 0.12), bd = k === 0 ? d : d * (0.74 + hash01(b.seed, 80 + k) * 0.12);
        const ox = k === 0 ? 0 : ((w - bw) / 2) * (hash01(b.seed, 90 + k) < 0.5 ? -1 : 1), oz = k === 0 ? 0 : ((d - bd) / 2) * (hash01(b.seed, 100 + k) < 0.5 ? -1 : 1);
        const loop = rectLoop(x + ox, z + oz, bw, bd);
        if (prev) { gb.setParams({ wall: lightenTrim(b), mat: [b.mats?.[0] ?? 255, 255] }); gb.walls(prev, yb, yb + 1.1, PART.solid, { convex: true }); setFor(gb, b); }
        storey(gb, b, loop, yb, yt);
        if (k === 0) setFor(gb, b, { gfH: 0 });
        prev = loop; yb = yt;
      }
      return;
    }
    case 'faceted': {
      // octagonal plan whose corner facets widen every few floors: a sculpted taper at the corners
      lobbyBase();
      const seg = 6 * fh;
      let yb = lobby, loop;
      for (let k = 0; yb < y0 + H - 0.1; k++) {
        const yt = Math.min(y0 + H, yb + seg), t = (yb - y0) / H;
        loop = chamferLoop(x, z, w, d, mn * (0.12 + 0.2 * t));
        storey(gb, b, loop, yb, yt);
        yb = yt;
      }
      return;
    }
    case 'podium': {
      // stone podium on the whole lot, glass shaft set toward one side, crown fins
      const pH = Math.min(4, Math.max(2, Math.round(H / 30))) * fh + 1.5;
      gb.setParams({ style: FACADE.punched, spacing: 3.2, wall: b.trim || [0.86, 0.84, 0.8] });
      gb.walls(rectLoop(x, z, w, d), base, y0 + pH, PART.facade, { convex: true, vBase: -3 });
      gb.cap(rectLoop(x, z, w, d), y0 + pH, true, PART.roof);
      setFor(gb, b, { gfH: 0 });
      const sw = w * 0.68, sd = d * 0.68, ox = (w - sw) / 2 * (hash01(b.seed, 67) < 0.5 ? -0.6 : 0.6), oz = (d - sd) / 2 * (hash01(b.seed, 68) < 0.5 ? -0.6 : 0.6);
      const shaft = rectLoop(x + ox, z + oz, sw, sd);
      storey(gb, b, shaft, y0 + pH, y0 + H);
      // podium planters along the open edges
      gb.setParams({ wall: [0.3, 0.45, 0.25], mat: [255, 255] });
      gb.obox(x - ox * 0.5, y0 + pH, z - oz * 1.4, w * 0.5, 0.7, 1.2, PART.planter);
      // crown fins on the shaft's long faces
      gb.setParams({ wall: [0.72, 0.74, 0.77], mat: [255, 255] });
      for (const s2 of [-1, 1]) for (const f of [-0.3, 0, 0.3]) {
        if (sw >= sd) gb.obox(x + ox + f * sw, y0 + H - 8, z + oz + s2 * (sd / 2 + 0.25), 0.5, 14, 0.5, PART.metal);
        else gb.obox(x + ox + s2 * (sw / 2 + 0.25), y0 + H - 8, z + oz + f * sd, 0.5, 14, 0.5, PART.metal);
      }
      setFor(gb, b);
      return;
    }
    case 'twin': {
      // two shafts on a shared two-storey base, linked by a glass sky bridge near the top
      const bH = y0 + Math.max(5.4, 2 * fh + 1);
      storey(gb, b, rectLoop(x, z, w, d), base, bH);
      setFor(gb, b, { gfH: 0 });
      const L = alongX ? w : d, Wd = alongX ? d : w, sL = L * 0.4, off = L / 2 - sL / 2;
      const h2 = y0 + H * (0.8 + hash01(b.seed, 69) * 0.12);
      const shaftAt = (o, yt) => { const l = alongX ? rectLoop(x + o, z, sL, Wd * 0.9) : rectLoop(x, z + o, Wd * 0.9, sL); storey(gb, b, l, bH, yt); };
      shaftAt(-off, y0 + H); shaftAt(off, h2);
      const yB = Math.min(h2, y0 + H) - 3 * fh, gap = L - 2 * sL;
      const bridge = alongX ? rectLoop(x, z, gap + 0.4, Wd * 0.4) : rectLoop(x, z, Wd * 0.4, gap + 0.4);
      gb.setParams({ style: FACADE.curtain, spacing: 1.6 });
      storey(gb, b, bridge, yB, yB + 2 * fh);
      gb.cap(bridge, yB, false, PART.solid);
      setFor(gb, b);
      return;
    }
    default: {
      // spire: shaft to 88%, two stepped glass crown tiers, then a mast with a beacon
      const y1 = y0 + H * 0.88, y2 = y0 + H * 0.95;
      storey(gb, b, rectLoop(x, z, w, d), base, y1);
      setFor(gb, b, { gfH: 0 });
      storey(gb, b, chamferLoop(x, z, w * 0.78, d * 0.78, mn * 0.12), y1, y2);
      storey(gb, b, chamferLoop(x, z, w * 0.55, d * 0.55, mn * 0.12), y2, y0 + H);
      gb.setParams({ wall: [0.75, 0.77, 0.8], mat: [255, 255] });
      const mH = Math.min(30, H * 0.16);
      gb.box(x, y0 + H, z, 1.0, mH, 1.0, PART.metal);
      gb.setParams({ emis: [1, 0.15, 0.1] });
      gb.box(x, y0 + H + mH, z, 0.5, 0.6, 0.5, PART.neon);
      setFor(gb, b);
    }
  }
}

// ---------- rounded & oval towers ----------
// Variants: plain; curved condo balconies on every floor; stacked drums stepping in; a glass
// lantern crown; twin towers on a shared base. Returns the top loop and height for the crown.
function roundVariant(gb, b, w, d, yb, rr, podium) {
  const y0 = b.y0, H = b.h, x = b.x, z = b.z, fh = b.floorH, smooth = true;
  const v = hash01(b.seed, 40), mn = Math.min(w, d);
  const shape = (cx, cz, ww, dd) => (b.shape === 'rounded' ? roundedRectLoop(cx, cz, ww, dd, Math.min(ww, dd) * rr, 5) : ellipseLoop(cx, cz, ww / 2, dd / 2, 36));
  const vb = podium ? b.podiumH : -3;
  const shaft = (loop, ya, yt, vBase) => { gb.walls(loop, ya, yt, PART.facade, { convex: true, smooth, vBase }); gb.cap(loop, yt, true, PART.roof); };
  if (v < 0.3 && H > 18 && mn > 14) {
    // Miami condo: core plus continuous curved balconies with white solid parapets on every floor
    const core = shape(x, z, w - 3.2, d - 3.2);
    shaft(core, yb, y0 + H, vb);
    const outer = shape(x, z, w, d), floors = Math.floor((H - 5) / fh);
    for (let f = 1; f <= floors; f++) {
      const y = y0 + 5 + (f - 1) * fh;
      gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] });
      slabRing(gb, outer, y - 0.28, y, PART.slab);
      if (y + 1.05 < y0 + H) gb.walls(outer, y, y + 1.05, PART.solid, { convex: true, smooth });
    }
    setFor(gb, b);
    return { loop: core, y: y0 + H };
  }
  if (v < 0.5 && H > 12) {
    // stacked drums stepping in, with a trim ring at each step
    const fr = H > 60 ? [0.55, 0.8, 1] : [0.65, 1];
    let ya = yb, vB = vb, loop;
    fr.forEach((f, i) => {
      const s = 1 - i * 0.15, yt = y0 + H * f;
      loop = shape(x, z, w * s, d * s);
      shaft(loop, ya, yt, vB);
      if (i < fr.length - 1) { gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] }); slabRing(gb, shape(x, z, w * s + 0.6, d * s + 0.6), yt - 0.1, yt + 0.5, PART.solid); setFor(gb, b); }
      vB += yt - ya; ya = yt;
    });
    return { loop, y: y0 + H };
  }
  if (v < 0.7 && H > 30) {
    // glass lantern crown: the top floors step in as a curtain-wall drum
    const yL = y0 + H - Math.max(2, Math.round(H * 0.12 / fh)) * fh;
    const body = shape(x, z, w, d);
    shaft(body, yb, yL, vb);
    gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] });
    slabRing(gb, shape(x, z, w + 0.5, d + 0.5), yL - 0.1, yL + 0.9, PART.solid);
    setFor(gb, b, { style: FACADE.curtain, spacing: 1.6, gfH: 0 });
    const lan = shape(x, z, w * 0.8, d * 0.8);
    shaft(lan, yL, y0 + H, yL - y0);
    setFor(gb, b);
    return { loop: lan, y: y0 + H };
  }
  if (v < 0.85 && H > 25 && mn > 30 && !podium) {
    // twin towers on a shared two-storey base
    const baseTop = y0 + Math.min(10, H * 0.25);
    shaft(shape(x, z, w, d), yb, baseTop, vb);
    const alongX = w >= d, L = alongX ? w : d, S = alongX ? d : w;
    const tw = Math.min(L * 0.42, S * 0.95);
    let first;
    for (const k of [-1, 1]) {
      const cx = alongX ? x + k * L * 0.25 : x, cz = alongX ? z : z + k * L * 0.25;
      const ht = k < 0 ? H : H * (0.72 + hash01(b.seed, 42) * 0.2);
      const loop = alongX ? shape(cx, cz, tw, S * 0.8) : shape(cx, cz, S * 0.8, tw);
      shaft(loop, baseTop, y0 + ht, baseTop - y0);
      if (k < 0) first = loop;
    }
    return { loop: first, y: y0 + H };
  }
  const loop = shape(x, z, w, d);
  shaft(loop, yb, y0 + H, vb);
  return { loop, y: y0 + H };
}

// ---------- warehouses ----------
// saw-tooth (original), barrel-vault, low gable with a ridge ventilator, or a shed with a
// two-storey office block at one end. Roof vents on the larger sheds.
export function warehouseVariant(b) {
  if (b.shape !== 'warehouse') return null;
  const v = hash01(b.seed, 41);
  return v < 0.3 ? 'saw' : v < 0.55 ? 'barrel' : v < 0.75 ? 'gable' : 'office';
}

function warehouseMassing(gb, b, v) {
  const y0 = b.y0, base = y0 - 3, x = b.x, z = b.z, w = b.w, d = b.d, H = b.h;
  const alongX = w >= d, L = alongX ? w : d, S = alongX ? d : w;   // ridge runs along the long side
  // point in roof space: a = along the ridge (-L/2..L/2), c = across (-S/2..S/2)
  const P = (a, c, y) => (alongX ? [x + a, y, z + c] : [x + c, y, z + a]);
  const metal = [0.62, 0.64, 0.66];
  let shedH = H, shedL = L, shedA = 0;
  if (v === 'office') {
    // office block at one end, taller than the shed, with punched windows
    const ob = Math.min(12, L * 0.3), end = hash01(b.seed, 43) < 0.5 ? -1 : 1;
    const oa = end * (L / 2 - ob / 2), oH = H + 3;
    const oLoop = alongX ? rectLoop(x + oa, z, ob, d) : rectLoop(x, z + oa, w, ob);
    setFor(gb, b, { style: FACADE.punched, spacing: 3.0, floorH: 3.6, gfH: 0, top: oH - 0.8, wall: [0.9, 0.89, 0.86], mat: [M.plaster, M.roofflat] });
    gb.walls(oLoop, base, y0 + oH, PART.facade, { convex: true, vBase: -3 });
    gb.cap(oLoop, y0 + oH, true, PART.roof);
    gb.setParams({ wall: [0.97, 0.97, 0.95] });
    gb.walls(alongX ? rectLoop(x + oa, z, ob + 0.3, d + 0.3) : rectLoop(x, z + oa, w + 0.3, ob + 0.3), y0 + oH, y0 + oH + 0.9, PART.solid, { convex: true });
    setFor(gb, b);
    shedL = L - ob; shedA = -end * ob / 2; shedH = H;
  }
  const sLoop = alongX ? rectLoop(x + shedA, z, shedL, d) : rectLoop(x, z + shedA, w, shedL);
  gb.walls(sLoop, base, y0 + shedH, PART.facade, { convex: true, vBase: -3 });
  const yt = y0 + shedH, a0 = shedA - shedL / 2, a1 = shedA + shedL / 2;
  if (v === 'barrel') {
    // barrel vault: an arc of metal strips along the long side, arched end walls
    const n = 10, rise = S * 0.18;
    const arc = (i) => { const t = i / n, c = -S / 2 + t * S; return [c, yt + rise * Math.sin(Math.PI * t)]; };
    gb.setParams({ wall: metal, mat: [M.corrugated, 255] });
    for (let i = 0; i < n; i++) {
      const [c0, y1] = arc(i), [c1, y2] = arc(i + 1);
      gb.poly([P(a0, c0, y1), P(a1, c0, y1), P(a1, c1, y2), P(a0, c1, y2)], PART.metal);
    }
    setFor(gb, b);
    for (const a of [a0, a1]) for (let i = 0; i < n; i++) {
      const [c0, y1] = arc(i), [c1, y2] = arc(i + 1);
      const nrm = alongX ? [Math.sign(a - shedA), 0, 0] : [0, 0, Math.sign(a - shedA)];
      const i0 = gb.vertex(...P(a, c0, yt), ...nrm, 0, 60, PART.solid), i1 = gb.vertex(...P(a, c1, yt), ...nrm, 1, 60, PART.solid);
      const i2 = gb.vertex(...P(a, c1, y2), ...nrm, 1, 61, PART.solid), i3 = gb.vertex(...P(a, c0, y1), ...nrm, 0, 61, PART.solid);
      gb.tri(i0, i1, i2, ...nrm); gb.tri(i0, i2, i3, ...nrm);
    }
  } else if (v === 'gable' || v === 'office') {
    // low-pitch gable with a ridge ventilator
    const rise = S * 0.12;
    gb.setParams({ wall: metal, mat: [M.corrugated, 255] });
    for (const sgn of [-1, 1]) gb.poly([P(a0, sgn * (S / 2 + 0.4), yt - 0.15), P(a1, sgn * (S / 2 + 0.4), yt - 0.15), P(a1, 0, yt + rise), P(a0, 0, yt + rise)], PART.metal);
    setFor(gb, b);
    for (const a of [a0, a1]) {
      const nrm = alongX ? [Math.sign(a - shedA) || 1, 0, 0] : [0, 0, Math.sign(a - shedA) || 1];
      const i0 = gb.vertex(...P(a, -S / 2, yt), ...nrm, 0, 60, PART.solid), i1 = gb.vertex(...P(a, S / 2, yt), ...nrm, 1, 60, PART.solid), i2 = gb.vertex(...P(a, 0, yt + rise), ...nrm, 0.5, 61, PART.solid);
      gb.tri(i0, i1, i2, ...nrm);
    }
    if (shedL > 16) {
      gb.setParams({ wall: [0.5, 0.52, 0.55], mat: [255, 255] });
      const c = P(shedA, 0, yt + rise - 0.2);
      gb.obox(c[0], c[1], c[2], alongX ? shedL * 0.7 : 1.4, 1.0, alongX ? 1.4 : shedL * 0.7, PART.metal);
    }
  }
  // roof ventilators (turbine vents) on big sheds
  if (shedL * S > 600 && v !== 'barrel') {
    gb.setParams({ wall: [0.75, 0.77, 0.8], mat: [255, 255] });
    const n = Math.min(6, Math.floor(shedL / 10));
    for (let k = 0; k < n; k++) {
      const a = a0 + (k + 0.5) * (shedL / n), c = S * 0.25 * (k % 2 ? 1 : -1);
      const p = P(a, c, 0), ry = v === 'gable' || v === 'office' ? yt + S * 0.12 * (1 - Math.abs(c) / (S / 2)) : yt;
      gb.prism(ellipseLoop(p[0], p[2], 0.45, 0.45, 10), ry - 0.2, ry + 1.1, PART.metal, { convex: true, smooth: true, topPart: PART.metal });
    }
  }
  setFor(gb, b);
}

// ---------- Art Deco hotels ----------
const DECO_PASTEL = [[0.92, 0.66, 0.72], [0.62, 0.88, 0.78], [0.62, 0.78, 0.92], [0.94, 0.86, 0.56], [0.95, 0.74, 0.60], [0.78, 0.68, 0.92], [0.97, 0.95, 0.9], [0.70, 0.90, 0.88]];
const DECO_NEON = [0xff3fa4, 0x3ff0ff, 0xb04fff, 0x4fff9a, 0xff9a3f, 0xff4060, 0x40a0ff];
const DECO_VARIANTS = ['classic', 'tower', 'streamline', 'ziggurat', 'corner'];

// which side faces the street (Ocean Drive hotels face the beach to the east)
export function decoFacing(b) {
  if (b.facing) return b.facing;
  if (b.x > 1932) return 'e';
  if (b.x > 1500) return hash01(b.seed, 20) < 0.5 ? 'e' : 'w';
  return 's';
}

// Split a deco lot into one or more hotels along its street front. Each gets its own seed,
// pastel, neon, height and variant. Pure: the same lot always gives the same hotels.
export function decoHotels(b) {
  if (b._hotels) return b._hotels;
  const facing = decoFacing(b), ew = facing === 'e' || facing === 'w';
  const L = ew ? b.d : b.w;
  const n = L > 80 ? 3 : L > 50 ? 2 : 1;
  const cuts = [0];
  for (let i = 1; i < n; i++) cuts.push(i / n + (hash01(b.seed, 30 + i) - 0.5) * 0.12);
  cuts.push(1);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = cuts[i], c = cuts[i + 1], len = (c - a) * L, mid = (a + c) / 2 - 0.5;
    const seed = (b.seed * 31 + i * 977) % 1000003;
    const dh = n > 1 ? Math.round((hash01(seed, 21) - 0.5) * 2) : 0; // -1, 0 or +1 floor
    // never lower than two floors (or the lot's own height if lower), never more than one floor above
    const h = Math.min(b.h + b.floorH, Math.max(b.h + dh * b.floorH, Math.min(b.h, b.floorH * 2 + 0.5)));
    const gap = n > 1 ? 0.15 : 0; // hairline gap so neighbouring hotels read as separate buildings
    const s = {
      ...b, seed, h, _hotels: null, mats: null,
      x: ew ? b.x : b.x + mid * L, z: ew ? b.z + mid * L : b.z,
      w: ew ? b.w : len - gap, d: ew ? len - gap : b.d,
      wall: n > 1 || hash01(seed, 22) < 0.3 ? DECO_PASTEL[Math.floor(hash01(seed, 23) * DECO_PASTEL.length)] : b.wall,
      trim: hash01(seed, 24) < 0.5 ? [0.97, 0.97, 0.95] : DECO_PASTEL[Math.floor(hash01(seed, 25) * DECO_PASTEL.length)],
      neon: n > 1 ? DECO_NEON[Math.floor(hash01(seed, 26) * DECO_NEON.length)] : b.neon,
      facing,
      variant: DECO_VARIANTS[Math.min(4, Math.floor(hash01(seed, 27) * 5))],
      hotelName: NAMES.hotels[Math.floor(hash01(seed, 28) * NAMES.hotels.length)],
    };
    out.push(s);
  }
  b._hotels = out;
  return out;
}

function decoHotel(gb, b) {
  b._signs = [];
  for (const s of decoHotels(b)) decoOne(gb, s, b);
  setFor(gb, b);
}

function decoOne(gb, s, parent) {
  const y0 = s.y0, H = s.h, base = y0 - 3, fh = s.floorH, v = s.variant, facing = s.facing;
  const mn = Math.min(s.w, s.d);
  const nx = facing === 'e' ? 1 : facing === 'w' ? -1 : 0, nz = facing === 's' ? 1 : facing === 'n' ? -1 : 0;
  const tx = -nz, tz = nx;                       // along the front
  const ew = nx !== 0, L = ew ? s.d : s.w, D = ew ? s.w : s.d;
  const fx = s.x + nx * D / 2, fz = s.z + nz * D / 2;   // middle of the front face
  const r = v === 'streamline' ? mn * 0.3 : mn * 0.14, seg = v === 'streamline' ? 6 : 4;
  const loopAt = (grow) => roundedRectLoop(s.x, s.z, s.w + grow, s.d + grow, r + grow / 2, seg);
  const along = (off, w, h, d, y, part) => gb.obox(fx + tx * off, y, fz + tz * off, ew ? d : w, h, ew ? w : d, part); // box on the front plane
  setFor(gb, s);
  // body
  gb.walls(loopAt(0), base, y0 + H, PART.facade, { convex: true, smooth: false, vBase: -3 });
  gb.cap(loopAt(0), y0 + H, true, PART.roof);
  gb.setParams({ wall: s.trim });
  slabRing(gb, loopAt(0.4), y0 + H - 0.2, y0 + H + 0.9, PART.solid);
  const floors = Math.floor(H / fh);
  if (v !== 'ziggurat') for (let f = 1; f < floors; f++) {
    const y = y0 + f * fh + fh * 0.82;
    slabRing(gb, loopAt(1.0), y - 0.12, y, PART.solid);
  }
  let signTop = y0 + H + 0.9, signX = fx, signZ = fz, blade = true;
  if (v === 'streamline') {
    // racing stripes wrapping the rounded corners: under the parapet and over the shopfronts
    for (const yy of [y0 + H - 1.3, y0 + H - 1.0, y0 + H - 0.7, y0 + 4.2, y0 + 4.5]) slabRing(gb, loopAt(0.25), yy - 0.06, yy + 0.06, PART.solid);
    gb.setParams({ wall: [0.85, 0.86, 0.88] });
    gb.obox(s.x, y0 + H + 0.9, s.z, 0.25, 7, 0.25, PART.metal);
    gb.obox(s.x, y0 + H + 5.5, s.z, ew ? 0.15 : 2.4, 0.12, ew ? 2.4 : 0.15, PART.metal);
    signX = fx + tx * (L / 2 - r * 0.6) + nx * 0.6; signZ = fz + tz * (L / 2 - r * 0.6) + nz * 0.6;
  } else if (v === 'tower') {
    // central frontispiece tower with a stepped top
    const tw = Math.min(8, L * 0.3), td = Math.min(6, D * 0.4), yT = y0 + H + fh * 1.2;
    const cx = fx - nx * (td / 2 - 0.4), cz = fz - nz * (td / 2 - 0.4);
    setFor(gb, s);
    const tl = ew ? rectLoop(cx, cz, td, tw) : rectLoop(cx, cz, tw, td);
    gb.walls(tl, base, yT, PART.facade, { convex: true, vBase: -3 });
    gb.cap(tl, yT, true, PART.roof);
    gb.setParams({ wall: s.trim });
    gb.obox(cx, yT, cz, ew ? td * 0.8 : tw * 0.8, 1.3, ew ? tw * 0.8 : td * 0.8, PART.solid);
    gb.obox(cx, yT + 1.3, cz, ew ? td * 0.5 : tw * 0.5, 1.3, ew ? tw * 0.5 : td * 0.5, PART.solid);
    // stepped parapet blocks on the wings
    for (const k of [-1, 1]) along(k * L * 0.3, 2.6, 1.4, 0.6, y0 + H + 0.9, PART.solid);
    signTop = yT + 2.6; signX = cx + nx * (td / 2 + 0.3); signZ = cz + nz * (td / 2 + 0.3);
  } else if (v === 'ziggurat') {
    // stepped centre parapet and fluted pilasters framing the centre bay
    gb.setParams({ wall: s.trim });
    [[0.5, 1.3], [0.3, 2.6], [0.14, 3.9]].forEach(([fw, hh]) => along(0, L * fw, hh, 0.6, y0 + H + 0.9, PART.solid));
    for (const off of [-2.4, -1.8, 1.8, 2.4]) along(off, 0.2, H - 3.6 + 0.9, 0.35, y0 + 3.6, PART.solid);
    for (let f = 1; f < floors; f++) along(0, L + 0.6, 0.12, 0.5, y0 + f * fh + fh * 0.7, PART.solid); // a single front eyebrow per floor
    signTop = y0 + H + 4.8; blade = false;
  } else if (v === 'corner') {
    // corner turret with stepped rings and a spire
    const k = hash01(s.seed, 29) < 0.5 ? -1 : 1;
    const rt = Math.min(3.4, mn * 0.18);
    const cx = fx + tx * k * (L / 2 - rt * 0.9) - nx * rt * 0.5, cz = fz + tz * k * (L / 2 - rt * 0.9) - nz * rt * 0.5;
    const yT = y0 + H + fh;
    setFor(gb, s);
    const tl = ellipseLoop(cx, cz, rt, rt, 16);
    gb.walls(tl, base, yT, PART.facade, { convex: true, smooth: true, vBase: -3 });
    gb.cap(tl, yT, true, PART.roof);
    gb.setParams({ wall: s.trim });
    slabRing(gb, ellipseLoop(cx, cz, rt + 0.35, rt + 0.35, 16), yT - 0.1, yT + 0.6, PART.solid);
    gb.prism(ellipseLoop(cx, cz, rt * 0.65, rt * 0.65, 12), yT + 0.6, yT + 1.8, PART.solid, { convex: true, smooth: true, topPart: PART.solid });
    gb.prism(ellipseLoop(cx, cz, rt * 0.35, rt * 0.35, 10), yT + 1.8, yT + 2.8, PART.solid, { convex: true, smooth: true, topPart: PART.solid });
    gb.setParams({ wall: [0.85, 0.86, 0.88] });
    gb.obox(cx, yT + 2.8, cz, 0.2, 4.5, 0.2, PART.metal);
    signTop = yT; signX = cx + nx * (rt + 0.4); signZ = cz + nz * (rt + 0.4);
  } else {
    // classic: central fin
    const finH = 4 + hash01(s.seed, 31) * 5, fw = ew ? 1.2 : 3.2, fd = ew ? 3.2 : 1.2;
    gb.obox(fx, y0 + H * 0.35, fz, fw, H * 0.65 + finH, fd, PART.solid);
    signTop = y0 + H + finH; signX = fx + nx * 0.7; signZ = fz + nz * 0.7;
  }
  // neon: roofline ring, ground-floor ring and strips on the sign blade / fin
  gb.setParams({ emis: hex2rgb(s.neon ?? 0xff3fa4) });
  neonRing(gb, loopAt(0.55), y0 + H + 0.55, 0.22);
  neonRing(gb, loopAt(1.1), y0 + fh * 1.05, 0.14);
  // front terrace (Ocean Drive café porch)
  if (parent.district === 'deco') {
    gb.setParams({ wall: [0.86, 0.84, 0.8], mat: [M.terrazzo, 255] });
    const cx = fx + nx * 1.6, cz = fz + nz * 1.6, len = L * 0.85;
    gb.obox(cx, y0 - 0.4, cz, ew ? 3.2 : len, 0.85, ew ? len : 3.2, PART.solid);
    gb.setParams({ wall: s.trim, mat: [s.mats?.[0] ?? 255, 255] });
    gb.obox(fx + nx * 3.1, y0 + 0.45, fz + nz * 3.1, ew ? 0.25 : len, 0.75, ew ? len : 0.25, PART.solid);
  }
  // remember where the neon name sign goes (HotelSigns.js)
  parent._signs.push({ name: s.hotelName, neon: s.neon ?? 0xff3fa4, blade, x: signX, z: signZ, y: blade ? Math.max(y0 + 4.5, signTop - 7.5) : signTop - 3.4, top: signTop, nx, nz, tx, tz, L, variant: v });
  setFor(gb, s);
}

// Houses: classic, main block + lower wing, corner tower, modern stacked cubes or split-level.
function houseMassing(gb, b, ry, base, wallTop, rng) {
  const v = houseVariant(b), x = b.x, z = b.z, w = b.w, d = b.d;
  const yb = b.stilts ? ry : base;
  const walls = (loop, y1, y0w = yb) => gb.walls(loop, y0w, y1, PART.facade, { convex: true, vBase: y0w - b.y0 });
  if (v === 'classic') { walls(rectLoop(x, z, w, d), wallTop); roof(gb, b, wallTop, rng); return; }
  const alongX = w >= d, L = alongX ? w : d, side = hash01(b.seed, 3) < 0.5 ? -1 : 1;
  // split the long axis into a main part (f) and the rest
  const part = (f, end) => {
    const len = L * f, c = (L / 2 - len / 2) * end;
    return alongX ? { x: x + c, z, w: len, d } : { x, z: z + c, w, d: len };
  };
  const type = b.roof === 'flat' ? 'flat' : b.roof;
  if (v === 'wing') {
    const m = part(0.6, side), k = part(0.4, -side);
    walls(rectLoop(m.x, m.z, m.w, m.d), wallTop);
    const wingTop = Math.min(wallTop, ry + 3.0);
    walls(rectLoop(k.x, k.z, k.w, k.d), wingTop);
    roofRect(gb, b, m.x, m.z, m.w, m.d, wallTop, type);
    roofRect(gb, b, k.x, k.z, k.w, k.d, wingTop, type === 'gable' ? 'gable' : 'hip', 0.85);
  } else if (v === 'split') {
    const m = part(0.5, side), k = part(0.5, -side);
    walls(rectLoop(m.x, m.z, m.w, m.d), wallTop);
    walls(rectLoop(k.x, k.z, k.w, k.d), wallTop + 1.4);
    const st = type === 'flat' || type === 'butterfly' ? type : 'hip';
    roofRect(gb, b, m.x, m.z, m.w, m.d, wallTop, st);
    roofRect(gb, b, k.x, k.z, k.w, k.d, wallTop + 1.4, st);
  } else if (v === 'tower') {
    walls(rectLoop(x, z, w, d), wallTop);
    roof(gb, b, wallTop, rng);
    const ts = Math.min(3.6, Math.min(w, d) * 0.4), sx = side, sz = hash01(b.seed, 4) < 0.5 ? -1 : 1;
    const tx = x + sx * (w / 2 - ts / 2), tz = z + sz * (d / 2 - ts / 2), tTop = wallTop + 3.0;
    walls(rectLoop(tx, tz, ts, ts), tTop, wallTop - 0.2);
    roofRect(gb, b, tx, tz, ts, ts, tTop, 'hip', 1.6);
  } else if (v === 'modern') {
    // ground floor fills the lot, the upper floor is a white box cantilevered to one side
    const gTop = ry + 3.2;
    walls(rectLoop(x, z, w, d), gTop);
    roofRect(gb, b, x, z, w, d, gTop, 'flat');
    const m = part(0.7, side);
    const ux = alongX ? m.x + side * 0.8 : x, uz = alongX ? z : m.z + side * 0.8;
    gb.setParams({ wall: [0.95, 0.95, 0.93] });
    walls(rectLoop(ux, uz, m.w, m.d), wallTop, gTop + 0.6);
    gb.cap(rectLoop(ux, uz, m.w, m.d), gTop + 0.6, false, PART.solid);
    roofRect(gb, b, ux, uz, m.w, m.d, wallTop, 'flat');
  }
  setFor(gb, b);
}

// Front of a house: the street-facing wall plane, its frame and how far the lot runs to the street.
// u runs along the front (t*), the outward normal is n*. The porch sits at u = +0.18*along, the
// garage at u = -0.22*along (the 3D kit and the yard both use these).
export function houseFront(b) {
  const face = b.facing || 's';
  const nx = face === 'e' ? 1 : face === 'w' ? -1 : 0, nz = face === 's' ? 1 : face === 'n' ? -1 : 0;
  const half = nx ? b.w / 2 : b.d / 2, along = nx ? b.d : b.w;
  const fx = b.x + nx * half, fz = b.z + nz * half, tx = -nz, tz = nx;
  let setback = 6;
  if (b.lot) {
    const [x0, z0, x1, z1] = b.lot;
    setback = nx > 0 ? x1 - fx : nx < 0 ? fx - x0 : nz > 0 ? z1 - fz : fz - z0;
  }
  return { nx, nz, tx, tz, fx, fz, half, along, setback, ry: b.stilts ? b.y0 + 2.6 : b.y0, doorU: along * 0.18, garageU: -along * 0.22 };
}

// Row of round arches on piers in the vertical plane through A-B (outward normal n), from y0 to
// yTop: piers, arch spandrels with thickness and soffits, and a top band. Arch spandrels are built
// as vertical strips under the semicircle (no triangulation needed).
export function arcadeFace(gb, ax, az, bx, bz, nx, nz, y0, yTop, bays, opts = {}) {
  const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
  const pw = opts.pier ?? 0.45, th = opts.thick ?? 0.35, band = opts.band ?? 0.35, seg = opts.seg ?? 8;
  const rot = Math.atan2(uz, ux);
  const P = (u, y, o) => [ax + ux * u + nx * o, y, az + uz * u + nz * o];
  // piers
  for (let i = 0; i <= bays; i++) {
    const u = (L * i) / bays, c = Math.min(L - pw / 2, Math.max(pw / 2, u));
    const p = P(c, y0, -th / 2);
    gb.obox(p[0], y0, p[2], pw, yTop - y0, th, PART.solid, rot);
  }
  const bw = L / bays;
  for (let i = 0; i < bays; i++) {
    const u0 = i * bw + pw / 2, u1 = (i + 1) * bw - pw / 2, uc = (u0 + u1) / 2, r = (u1 - u0) / 2;
    const yC = yTop - band, ys = Math.max(y0 + 1.6, yC - r);
    const rr = yC - ys; // arch rise (elliptical when the opening is wide)
    for (let k = 0; k < seg; k++) {
      const a0 = Math.PI - (Math.PI * k) / seg, a1 = Math.PI - (Math.PI * (k + 1)) / seg;
      const q0 = uc + Math.cos(a0) * r, q1 = uc + Math.cos(a1) * r, h0 = ys + Math.sin(a0) * rr, h1 = ys + Math.sin(a1) * rr;
      // front and back faces of the spandrel strip
      gb.quad(P(q0, h0, 0), P(q1, h1, 0), P(q1, yTop, 0), P(q0, yTop, 0), [nx, 0, nz], [q0, h0, q1, h1, q1, yTop, q0, yTop], PART.solid);
      gb.quad(P(q0, h0, -th), P(q1, h1, -th), P(q1, yTop, -th), P(q0, yTop, -th), [-nx, 0, -nz], [q0, h0, q1, h1, q1, yTop, q0, yTop], PART.solid);
      // soffit (underside of the arch)
      const mx = (Math.cos(a0) + Math.cos(a1)) / 2, my = (Math.sin(a0) + Math.sin(a1)) / 2, ml = Math.hypot(mx, my) || 1;
      const sn = [-ux * mx / ml, -my / ml, -uz * mx / ml];
      gb.quad(P(q0, h0, 0), P(q1, h1, 0), P(q1, h1, -th), P(q0, h0, -th), sn, [0, 0, 1, 0, 1, 1, 0, 1], PART.solid);
    }
  }
}

function roof(gb, b, y, rng) { roofRect(gb, b, b.x, b.z, b.w, b.d, y, b.roof); }
// pitched / flat roof over a rectangle of walls (w × d) centred at x, z; eaves overhang 0.5 m
function roofRect(gb, b, x, z, W, D, y, type, pitch = 1) {
  pitch *= b.roofPitch ?? 1;
  if (type === 'butterfly') { butterflyRoof(gb, b, x, z, W, D, y); return; }
  const hw = W / 2 + 0.5, hd = D / 2 + 0.5;
  gb.setParams({ wall: b.roofColor || [0.6, 0.32, 0.22] });
  if (type === 'flat' && b.overhang) {
    // mid-century: thin roof slab with a deep overhang and a white fascia
    gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93], mat: [b.mats?.[0] ?? 255, M.roofflat] });
    gb.box(x, y, z, W + 2.2, 0.32, D + 2.2, PART.solid, PART.roof);
  } else if (type === 'flat') {
    gb.setParams({ wall: b.wall, mat: [b.mats?.[0] ?? 255, M.roofflat] });
    gb.box(x, y, z, W + 0.3, 0.6, D + 0.3, PART.solid, PART.roof);
    // parapet coping
    gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] });
    gb.walls(rectLoop(x, z, W + 0.4, D + 0.4), y + 0.6, y + 0.95, PART.solid, { convex: true });
  } else if (type === 'gable') {
    const rh = Math.min(W, D) * 0.35 * pitch, alongX = W >= D;
    const b0 = b; b = { ...b0, w: W, d: D };
    if (alongX) {
      gb.poly([[x - hw, y, z - hd], [x + hw, y, z - hd], [x + hw, y + rh, z], [x - hw, y + rh, z]], PART.roof);
      gb.poly([[x - hw, y, z + hd], [x + hw, y, z + hd], [x + hw, y + rh, z], [x - hw, y + rh, z]], PART.roof);
      gb.setParams({ wall: b.wall });
      triWall(gb, [x - b.w / 2, y, z - b.d / 2], [x - b.w / 2, y, z + b.d / 2], [x - b.w / 2, y + rh, z], [-1, 0, 0]);
      triWall(gb, [x + b.w / 2, y, z - b.d / 2], [x + b.w / 2, y, z + b.d / 2], [x + b.w / 2, y + rh, z], [1, 0, 0]);
    } else {
      gb.poly([[x - hw, y, z - hd], [x - hw, y, z + hd], [x, y + rh, z + hd], [x, y + rh, z - hd]], PART.roof);
      gb.poly([[x + hw, y, z - hd], [x + hw, y, z + hd], [x, y + rh, z + hd], [x, y + rh, z - hd]], PART.roof);
      gb.setParams({ wall: b.wall });
      triWall(gb, [x - b.w / 2, y, z - b.d / 2], [x + b.w / 2, y, z - b.d / 2], [x, y + rh, z - b.d / 2], [0, 0, -1]);
      triWall(gb, [x - b.w / 2, y, z + b.d / 2], [x + b.w / 2, y, z + b.d / 2], [x, y + rh, z + b.d / 2], [0, 0, 1]);
    }
  } else { // hip
    const rh = Math.min(W, D) * 0.3 * pitch, r = Math.min(hw, hd) * 0.95;
    const alongX = W >= D;
    const ra = alongX ? [x - hw + r, y + rh, z] : [x, y + rh, z - hd + r];
    const rb = alongX ? [x + hw - r, y + rh, z] : [x, y + rh, z + hd - r];
    const c00 = [x - hw, y, z - hd], c10 = [x + hw, y, z - hd], c11 = [x + hw, y, z + hd], c01 = [x - hw, y, z + hd];
    if (alongX) {
      gb.poly([c00, c10, rb, ra], PART.roof); gb.poly([c01, c11, rb, ra], PART.roof);
      gb.poly([c00, c01, ra], PART.roof); gb.poly([c10, c11, rb], PART.roof);
    } else {
      gb.poly([c00, c01, rb, ra], PART.roof); gb.poly([c10, c11, rb, ra], PART.roof);
      gb.poly([c00, c10, ra], PART.roof); gb.poly([c01, c11, rb], PART.roof);
    }
    // eave underside
    gb.cap(rectLoop(x, z, hw * 2, hd * 2), y, false, PART.solid);
  }
  setFor(gb, b);
}
// Butterfly roof (MiMo): two planes falling to a valley along the long axis, deep eaves and a
// closed white fascia all round.
function butterflyRoof(gb, b, x, z, W, D, y) {
  const alongX = W >= D, hw = W / 2 + 1.0, hd = D / 2 + 1.0, rh = Math.min(W, D) * 0.16 + 0.4, vy = y + 0.35;
  // local frame: u along the valley, t across it
  const P = (u, yy, t) => (alongX ? [x + u, yy, z + t] : [x + t, yy, z + u]);
  const U = alongX ? hw : hd, T = alongX ? hd : hw;
  gb.setParams({ wall: b.roofColor || [0.86, 0.86, 0.84] });
  for (const s of [-1, 1]) gb.poly([P(-U, vy, 0), P(U, vy, 0), P(U, y + rh, s * T), P(-U, y + rh, s * T)], PART.roof);
  gb.setParams({ wall: b.trim || [0.95, 0.95, 0.93] });
  const n = (nu, nt) => (alongX ? [nu, 0, nt] : [nt, 0, nu]);
  for (const s of [-1, 1]) {
    // long fascia at t = s*T
    gb.quad(P(-U, y, s * T), P(U, y, s * T), P(U, y + rh, s * T), P(-U, y + rh, s * T), n(0, s), [0, 0, 2 * U, 0, 2 * U, rh, 0, rh], PART.solid);
    // end fascia at u = s*U: the V profile as two quads
    for (const t of [-1, 1]) gb.quad(P(s * U, y, 0), P(s * U, y, t * T), P(s * U, y + rh, t * T), P(s * U, vy, 0), n(s, 0), [0, 0, T, 0, T, rh, 0, 0.35], PART.solid);
  }
  gb.cap(rectLoop(x, z, alongX ? hw * 2 : hd * 2, alongX ? hd * 2 : hw * 2), y, false, PART.solid);
  setFor(gb, b);
}

function triWall(gb, a, b2, c, n) {
  const i0 = gb.vertex(a[0], a[1], a[2], n[0], n[1], n[2], 0, 50, PART.solid);
  const i1 = gb.vertex(b2[0], b2[1], b2[2], n[0], n[1], n[2], 1, 50, PART.solid);
  const i2 = gb.vertex(c[0], c[1], c[2], n[0], n[1], n[2], 0.5, 51, PART.solid);
  gb.tri(i0, i1, i2, n[0], n[1], n[2]);
}

// Close-range detail: rooftop equipment, awnings, signs, helipads.
// kit: 0 = none, 1 = light 3D facade kit, 2 = full kit (see FacadeDetail.js)
// kitLevel: level of the separately built facade kit (the full kit replaces the flat awnings)
export function buildDetail(gb, b, kit = 0, kitLevel = kit) {
  if (b.shape === 'model') return;
  const rng = new RNG(b.seed + 99);
  const yTop = b.y0 + b.h;
  if (kit) addFacadeKit(gb, b, kit, buildShell);
  setFor(gb, b);
  const office = b.shape === 'box' && b.h > 14; // offices: rooftop plant in the shell, a lobby canopy here
  if (office) officeCanopy(gb, b);
  if (b.shape !== 'house' && b.shape !== 'wave' && b.shape !== 'stepped' && b.shape !== 'tiered' && b.shape !== 'glass' && !office) {
    const n = b.h > 30 ? rng.int(2, 6) : rng.int(1, 3);
    gb.setParams({ wall: [0.7, 0.71, 0.72] });
    const insetW = (b.shape === 'box' || b.shape === 'deco' || b.shape === 'warehouse' ? b.w : b.w * 0.6) / 2 - 2.5;
    const insetD = (b.shape === 'box' || b.shape === 'deco' || b.shape === 'warehouse' ? b.d : b.d * 0.6) / 2 - 2.5;
    if (insetW > 1 && insetD > 1) {
      for (let i = 0; i < n; i++) {
        const w = rng.float(1.2, 3.5), d = rng.float(1.2, 3), h = rng.float(0.8, 2.2);
        gb.box(b.x + rng.float(-insetW, insetW), yTop, b.z + rng.float(-insetD, insetD), w, h, d, PART.metal);
      }
      if ((b.district === 'callesol' || b.district === 'eastside' || b.district === 'design') && rng.chance(0.35)) {
        gb.setParams({ wall: [0.5, 0.42, 0.35] });
        const tx = b.x + rng.float(-insetW, insetW), tz = b.z + rng.float(-insetD, insetD);
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) gb.box(tx + sx, yTop, tz + sz, 0.2, 3, 0.2, PART.plain);
        gb.prism(ellipseLoop(tx, tz, 1.6, 1.6, 12), yTop + 3, yTop + 6, PART.plain, { convex: true, smooth: true });
      }
      if (b.crown === 'helipad' && b.h > 60 && insetW > 8 && insetD > 8) {
        gb.setParams({ wall: [0.22, 0.24, 0.26] });
        gb.prism(ellipseLoop(b.x, b.z, 8, 8, 20), yTop, yTop + 0.25, PART.plain, { convex: true });
        gb.setParams({ wall: [0.95, 0.8, 0.1] });
        gb.box(b.x - 2, yTop + 0.25, b.z, 0.6, 0.03, 5, PART.plain); gb.box(b.x + 2, yTop + 0.25, b.z, 0.6, 0.03, 5, PART.plain);
        gb.box(b.x, yTop + 0.25, b.z, 4, 0.03, 0.6, PART.plain);
      }
    }
  }
  if (office && officeHelipad(b)) {
    gb.setParams({ wall: [0.22, 0.24, 0.26] });
    gb.prism(ellipseLoop(b.x, b.z, 8, 8, 20), yTop, yTop + 0.25, PART.plain, { convex: true });
    gb.setParams({ wall: [0.95, 0.8, 0.1] });
    gb.box(b.x - 2, yTop + 0.25, b.z, 0.6, 0.03, 5, PART.plain); gb.box(b.x + 2, yTop + 0.25, b.z, 0.6, 0.03, 5, PART.plain);
    gb.box(b.x, yTop + 0.25, b.z, 4, 0.03, 0.6, PART.plain);
    setFor(gb, b);
  }
  // shop strips: a dark board behind each lit shop-name sign
  for (const sg of shopSigns(b)) {
    gb.setParams({ wall: [0.08, 0.08, 0.09], mat: [255, 255] });
    gb.obox(sg.x + sg.nx * 0.08, sg.y - 0.05, sg.z + sg.nz * 0.08, sg.nx ? 0.16 : sg.w + 0.3, sg.h + 0.1, sg.nx ? sg.w + 0.3 : 0.16, PART.solid);
    setFor(gb, b);
  }
  if ((b.awning || (b.shops && b.h < 30)) && kitLevel < 2 && !shopUnits(b)?.arcade) { // the full kit gives every shop its own awning
    const cols = [[0.85, 0.15, 0.2], [0.1, 0.5, 0.45], [0.95, 0.75, 0.2], [0.15, 0.3, 0.6], [0.9, 0.45, 0.6], [0.2, 0.6, 0.3]];
    gb.setParams({ wall: rng.pick(cols) });
    const facing = b.facing || 'all';
    const sides = facing === 'all' ? ['n', 's', 'e', 'w'] : [facing];
    for (const s of sides) {
      const y = b.y0 + 3.4;
      if (s === 'n' || s === 's') {
        const z = b.z + (s === 's' ? b.d / 2 : -b.d / 2), dz = s === 's' ? 1.8 : -1.8;
        gb.poly([[b.x - b.w / 2 + 1, y, z], [b.x + b.w / 2 - 1, y, z], [b.x + b.w / 2 - 1, y - 0.7, z + dz], [b.x - b.w / 2 + 1, y - 0.7, z + dz]], PART.plain);
      } else {
        const x = b.x + (s === 'e' ? b.w / 2 : -b.w / 2), dx = s === 'e' ? 1.8 : -1.8;
        gb.poly([[x, y, b.z - b.d / 2 + 1], [x, y, b.z + b.d / 2 - 1], [x + dx, y - 0.7, b.z + b.d / 2 - 1], [x + dx, y - 0.7, b.z - b.d / 2 + 1]], PART.plain);
      }
    }
  }
  if (b.shape === 'house') {
    // chimney / AC unit & front porch step
    gb.setParams({ wall: [0.75, 0.75, 0.74] });
    gb.box(b.x + b.w / 2 + 0.6, b.y0, b.z + rng.float(-b.d / 4, b.d / 4), 0.9, 0.9, 0.9, PART.metal);
  }
  setFor(gb, b);
}
