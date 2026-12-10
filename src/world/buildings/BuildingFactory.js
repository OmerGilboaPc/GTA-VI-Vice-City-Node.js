// Turns building specs into geometry (shell = always-loaded mass, detail = close-range extras).
import { PART, rectLoop, roundedRectLoop, ellipseLoop } from './GeoBuilder.js';
import { FACADE } from '../gen/lots.js';
import { RNG } from '../../core/rng.js';
import { MATERIAL_INDEX as M } from '../materials/manifest.js';
import { addFacadeKit } from './FacadeDetail.js';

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
      if (b.roof !== 'flat') roof = h2 < 0.8 ? M.rooftile : M.rooftile2;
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

function setFor(gb, b, overrides = {}) {
  const rng = new RNG(b.seed);
  gb.setParams({
    mat: b.mats || (b.mats = buildingMaterials(b)),
    floorH: b.floorH, spacing: (SPACING[b.facade] ?? 3) * rng.float(0.9, 1.15), style: b.facade, seed: b.seed % 256,
    gfH: b.shops || b.podiumH ? (b.shape === 'house' ? 0 : 5) : 0, top: Math.min(255, b.h - 0.8),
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
      if (b.shape === 'box') loop = rectLoop(b.x, b.z, tw, td);
      else if (b.shape === 'rounded') loop = roundedRectLoop(b.x, b.z, tw, td, Math.min(tw, td) * rng.float(0.18, 0.4), 5);
      else loop = ellipseLoop(b.x, b.z, tw / 2, td / 2, 36);
      gb.walls(loop, ty0, y0 + H, PART.facade, { convex: true, smooth: b.shape !== 'box', vBase: podium ? b.podiumH : -3 });
      gb.cap(loop, y0 + H, true, PART.roof);
      crown(gb, b, loop, y0 + H, rng);
      break;
    }
    case 'tiered': {
      const tiers = rng.int(2, 4);
      let w = b.w, d = b.d, yb = base, vb = -3;
      for (let t = 0; t < tiers; t++) {
        const yt = y0 + H * [0.5, 0.75, 0.9, 1][t + (4 - tiers)] ;
        const top = t === tiers - 1 ? y0 + H : yt;
        const loop = rectLoop(b.x, b.z, w, d);
        gb.setParams({ top: top - y0 - 0.8, gfH: t === 0 ? 5 : 0 });
        gb.walls(loop, yb, top, PART.facade, { convex: true, vBase: vb });
        gb.cap(loop, top, true, PART.roof);
        vb += top - yb; yb = top; w *= rng.float(0.72, 0.85); d *= rng.float(0.72, 0.85);
        if (t === tiers - 1) crown(gb, b, loop, top, rng);
      }
      break;
    }
    case 'slab': {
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
      const steps = Math.max(4, Math.floor(H / (b.floorH * 3)));
      const dir = rng.chance(0.5) ? 1 : -1;
      const along = b.w > b.d ? 'x' : 'z';
      const full = along === 'x' ? b.w : b.d;
      let yb = base, vb = -3;
      for (let s = 0; s < steps; s++) {
        const top = y0 + (H * (s + 1)) / steps;
        const len = full * (1 - (s / steps) * 0.65);
        const off = (full - len) / 2 * dir;
        const loop = along === 'x' ? rectLoop(b.x + off, b.z, len, b.d) : rectLoop(b.x, b.z + off, b.w, len);
        gb.setParams({ top: top - y0 - 0.6 });
        gb.walls(loop, yb, top, PART.facade, { convex: true, vBase: vb });
        gb.cap(loop, top, true, s === steps - 1 ? PART.roof : PART.planter);
        vb += top - yb; yb = top;
      }
      break;
    }
    case 'deco': {
      // Art Deco: body with rounded corner(s), central fin/tower and neon trims
      const loop = roundedRectLoop(b.x, b.z, b.w, b.d, Math.min(b.w, b.d) * 0.16, 4);
      gb.walls(loop, base, y0 + H, PART.facade, { convex: true, smooth: false, vBase: -3 });
      gb.cap(loop, y0 + H, true, PART.roof);
      // parapet band in trim color
      gb.setParams({ wall: b.trim });
      slabRing(gb, roundedRectLoop(b.x, b.z, b.w + 0.4, b.d + 0.4, Math.min(b.w, b.d) * 0.16, 4), y0 + H - 0.2, y0 + H + 0.9, PART.solid);
      // eyebrow ledges each floor
      const floors = Math.floor(H / b.floorH);
      for (let f = 1; f < floors; f++) {
        const y = y0 + f * b.floorH + b.floorH * 0.82;
        slabRing(gb, roundedRectLoop(b.x, b.z, b.w + 1.0, b.d + 1.0, Math.min(b.w, b.d) * 0.16, 4), y - 0.12, y, PART.solid);
      }
      // central fin with neon sign
      const facing = b.facing || (b.x > 1932 ? 'e' : b.x > 1500 ? (rng.chance(0.5) ? 'e' : 'w') : 's');
      const fx = facing === 'e' ? b.x + b.w / 2 : facing === 'w' ? b.x - b.w / 2 : b.x;
      const fz = facing === 's' ? b.z + b.d / 2 : facing === 'n' ? b.z - b.d / 2 : b.z;
      const finH = rng.float(4, 9);
      const fw = facing === 'e' || facing === 'w' ? 1.2 : 3.2, fd = facing === 'e' || facing === 'w' ? 3.2 : 1.2;
      gb.box(fx, y0 + H * 0.35, fz, fw, H * 0.65 + finH, fd, PART.solid);
      gb.setParams({ wall: [0.1, 0.1, 0.12] });
      // neon outline strip on fin & roofline
      const nH = H * 0.65 + finH;
      if (facing === 'e' || facing === 'w') {
        const sx = fx + (facing === 'e' ? 0.62 : -0.62);
        gb.box(sx, y0 + H * 0.35, fz - 1.7, 0.15, nH, 0.15, PART.neon);
        gb.box(sx, y0 + H * 0.35, fz + 1.7, 0.15, nH, 0.15, PART.neon);
      } else {
        const sz = fz + (facing === 's' ? 0.62 : -0.62);
        gb.box(fx - 1.7, y0 + H * 0.35, sz, 0.15, nH, 0.15, PART.neon);
        gb.box(fx + 1.7, y0 + H * 0.35, sz, 0.15, nH, 0.15, PART.neon);
      }
      neonRing(gb, roundedRectLoop(b.x, b.z, b.w + 0.55, b.d + 0.55, Math.min(b.w, b.d) * 0.16, 4), y0 + H + 0.55, 0.22);
      neonRing(gb, roundedRectLoop(b.x, b.z, b.w + 1.1, b.d + 1.1, Math.min(b.w, b.d) * 0.16, 4), y0 + b.floorH * 1.05, 0.14);
      setFor(gb, b);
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
      const loop = rectLoop(b.x, b.z, b.w, b.d);
      const wallTop = ry + b.h - 0.6;
      gb.setParams({ top: 255 });
      gb.walls(loop, b.stilts ? ry : base, wallTop, PART.facade, { convex: true, vBase: b.stilts ? 0 : -3 });
      roof(gb, b, wallTop, rng);
      break;
    }
    case 'warehouse': {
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

function roof(gb, b, y, rng) {
  const hw = b.w / 2 + 0.5, hd = b.d / 2 + 0.5, x = b.x, z = b.z;
  gb.setParams({ wall: b.roofColor || [0.6, 0.32, 0.22] });
  if (b.roof === 'flat') {
    gb.setParams({ wall: b.wall });
    gb.box(x, y, z, b.w + 0.3, 0.6, b.d + 0.3, PART.solid, PART.roof);
  } else if (b.roof === 'gable') {
    const rh = Math.min(b.w, b.d) * 0.35, alongX = b.w >= b.d;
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
    const rh = Math.min(b.w, b.d) * 0.3, r = Math.min(hw, hd) * 0.95;
    const alongX = b.w >= b.d;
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
  if (b.shape !== 'house' && b.shape !== 'wave' && b.shape !== 'stepped' && b.shape !== 'tiered') {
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
  if ((b.awning || (b.shops && b.h < 30)) && kitLevel < 2) { // the full kit gives every shop its own awning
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
