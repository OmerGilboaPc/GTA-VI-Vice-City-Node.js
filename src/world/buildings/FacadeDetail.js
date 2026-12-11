// 3D facade kit: real geometry that sticks out of the building shells near the camera, so
// procedural buildings stop reading as painted boxes. It replays the shell into a scratch
// builder to get every facade face (GeoBuilder edge recording), asks facadeLayout where the
// shader draws each window, and adds pieces exactly there:
//   sills, lintels, Art Deco eyebrows, MiMo ribbon ledges, shutters, window AC units,
//   curtain-wall fins and floor bands, glass balcony railings, storefront awnings and signs,
//   parapet coping, a base plinth, warehouse door frames and loading docks, house porches,
//   garage doors and fascia boards.
// Level 1 = light kit (sills, coping, plinth, ledges, railings); level 2 = everything.
import { GeoBuilder, PART, rectLoop, ellipseLoop } from './GeoBuilder.js';
import { edgeWindows, edgePoint } from './facadeLayout.js';
import { FACADE } from '../gen/lots.js';
import { RNG } from '../../core/rng.js';
import { MATERIAL_INDEX as MI } from '../materials/manifest.js';
import { houseVariant, condoVariant, officeSunshade, houseFront, arcadeFace, shopUnits } from './BuildingFactory.js';

const AWNING = [[0.82, 0.16, 0.2], [0.1, 0.5, 0.45], [0.95, 0.75, 0.25], [0.16, 0.3, 0.6], [0.92, 0.5, 0.62], [0.2, 0.58, 0.32], [0.95, 0.95, 0.92]];
const SHUTTER = [[0.15, 0.35, 0.3], [0.95, 0.95, 0.93], [0.2, 0.3, 0.5], [0.55, 0.75, 0.75], [0.45, 0.3, 0.22]];
const NOMAT = [255, 255];

export const kitStats = { buildings: 0, tris: 0 };

// box aligned with a facade edge: w along the edge, d along the outward normal, centred at p
// (the box's -z side faces the wall, so it is skipped)
function edgeBox(gb, e, p, w, h, d, part, noBottom = false) {
  const ex = (e.bx - e.ax) / e.L, ez = (e.bz - e.az) / e.L;
  // local +z must point along the outward normal: rotate so local x = edge direction, then
  // flip if the normal ends up on local -z
  let rot = Math.atan2(ez, ex);
  const lzx = -Math.sin(rot), lzz = Math.cos(rot);
  if (lzx * e.nx + lzz * e.nz < 0) rot += Math.PI;
  gb.obox(p[0], p[1], p[2], w, h, d, part, rot, true, noBottom);
}
const lighten = (c, k) => c.map((v) => Math.min(1, v + (1 - v) * k));
const darken = (c, k) => c.map((v) => v * k);

export function addFacadeKit(gb, b, level, buildShell) {
  if (!level) return;
  const tri0 = gb.idx.length;
  const rng = new RNG(b.seed + 77);
  // replay the shell to learn its faces
  const scratch = new GeoBuilder(); scratch.edges = [];
  buildShell(scratch, b);
  const edges = scratch.edges.filter((e) => e.L > 1.2);
  const wallMat = b.mats || [255, 255];
  const trim = b.trim || lighten(b.wall, 0.6);
  const yTop = b.y0 + b.h;
  const full = level >= 2;
  const set = (wall, mat = [wallMat[0], 255]) => gb.setParams({ wall, mat });
  let awnings = 0;
  const sunshade = officeSunshade(b), strip = shopUnits(b);

  for (const e of edges) {
    const st = e.p.style;
    const isTop = e.y1 >= yTop - 0.6;           // the face reaches the roof line
    const isBase = e.y0 <= b.y0 - 1;            // the face starts at the ground
    const curved = !e.aligned;                  // continuous (curved) facade: no per-window pieces
    const wins = curved ? [] : edgeWindows(e);

    // ---- plinth: a darker, slightly proud base course ----
    if (isBase && b.shape !== 'house') {
      set(darken(b.wall, 0.7), [st === FACADE.deco ? MI.terrazzo : MI.concrete, 255]);
      edgeBox(gb, e, edgePoint(e, (e.uA + e.uB) / 2, 0, 0.06), e.L + 0.12, 0.55, 0.14, PART.solid, true);
    }
    // ---- parapet coping along the roof line (flat roofs) ----
    if (isTop && b.roof !== 'hip' && b.roof !== 'gable' && b.shape !== 'deco' && !curved) {
      set(trim);
      const p = edgePoint(e, (e.uA + e.uB) / 2, e.vBase + (e.y1 - e.y0), 0.12);
      edgeBox(gb, e, [p[0], p[1] - 0.05, p[2]], e.L + 0.3, 0.38, 0.42, PART.solid);
    }

    // ---- curtain walls: vertical aluminium fins and floor bands ----
    if ((st === FACADE.curtain) && !curved && b.shape !== 'house') {
      set([0.62, 0.64, 0.66], NOMAT);
      const sp = e.p.spacing, uMin = Math.min(e.uA, e.uB), uMax = Math.max(e.uA, e.uB);
      const v0 = Math.max(e.p.gfH, e.vBase + 0.2), v1 = Math.min(e.p.top - 0.4, e.vBase + (e.y1 - e.y0));
      if (v1 - v0 > 2) {
        const every = (full ? 1 : 2) * (b.h > 60 ? 2 : 1); // tall towers: every other mullion (reads the same at height)
        let k = 0;
        for (let u = Math.ceil(uMin / sp) * sp; u <= uMax + 1e-3; u += sp, k++) {
          if (k % every) continue;
          const p = edgePoint(e, u, (v0 + v1) / 2, 0.1);
          edgeBox(gb, e, [p[0], e.y0 + (v0 - e.vBase), p[2]], 0.08, v1 - v0, 0.2, PART.metal);
        }
        if (full) for (let v = e.p.gfH + e.p.floorH; v < v1 - 0.5; v += e.p.floorH) {
          const p = edgePoint(e, (e.uA + e.uB) / 2, v, 0.06);
          edgeBox(gb, e, [p[0], p[1] - 0.06, p[2]], e.L, 0.14, 0.12, PART.metal);
        }
      }
    }

    // ---- office brise-soleil: horizontal louvres over every window row ----
    if (sunshade && !curved && (st === FACADE.punched || st === FACADE.ribbon)) {
      set([0.8, 0.81, 0.82], NOMAT);
      const rows = new Map();
      for (const w of wins) if (!w.ground) rows.set(w.row, w);
      for (const w of rows.values()) {
        edgeBox(gb, e, edgePoint(e, (e.uA + e.uB) / 2, w.v1 + 0.12, 0.5), e.L + 0.2, 0.07, 1.0, PART.metal, !full);
        if (full) edgeBox(gb, e, edgePoint(e, (e.uA + e.uB) / 2, w.v1 + 0.5, 0.35), e.L + 0.2, 0.07, 0.7, PART.metal);
      }
    }

    // ---- MiMo ribbon windows: continuous eyebrow ledge over every row ----
    if (st === FACADE.ribbon && !curved && !sunshade) {
      set(trim);
      const rows = new Map();
      for (const w of wins) if (!w.ground) rows.set(w.row, w);
      for (const w of rows.values()) {
        const p = edgePoint(e, (e.uA + e.uB) / 2, w.v1 + 0.12, full ? 0.38 : 0.3);
        edgeBox(gb, e, p, e.L + 0.5, 0.12, full ? 0.76 : 0.6, PART.solid);
      }
    }

    // ---- per window ----
    for (const w of wins) {
      const uc = (w.u0 + w.u1) / 2, ww = Math.abs(w.u1 - w.u0), wh = w.v1 - w.v0;
      if (w.ground) {
        // storefront: awning or sign above the display window
        if (!full || !(b.shops || b.awning || b.podiumH) || strip?.arcade) continue; // arcades shade their own shops
        const h = rng.next();
        if (h < 0.55 || b.awning) {
          awnings++;
          set(rng.pick(AWNING), NOMAT);
          const y = w.v1 + 0.35, out = 1.5;
          const a = edgePoint(e, w.u0 - 0.1, y, 0.02), bb = edgePoint(e, w.u1 + 0.1, y, 0.02);
          const c = edgePoint(e, w.u1 + 0.1, y - 0.55, out), d = edgePoint(e, w.u0 - 0.1, y - 0.55, out);
          gb.poly([a, bb, c, d], PART.plain);
          const vp = edgePoint(e, uc, y - 0.55 - 0.13, out);
          edgeBox(gb, e, vp, ww + 0.2, 0.26, 0.04, PART.plain); // valance
        } else if (h < 0.85 && !strip) { // shop strips carry lit name signs instead
          gb.setParams({ wall: [0.1, 0.1, 0.12], mat: NOMAT });
          const p = edgePoint(e, uc, w.v1 + 0.25, 0.08);
          edgeBox(gb, e, p, ww * 0.8, 0.7, 0.14, PART.billboard);
        }
        continue;
      }
      if (w.doorCell) continue;
      // Juliet balconies with wrought-iron railings on the first upper floor of some strip units
      if (strip && full && w.row === 0 && e.nx * strip.nx + e.nz * strip.nz > 0.9) {
        const m = edgePoint(e, uc, w.v0, 0);
        const lu = strip.ns ? m[0] - b.x : m[2] - b.z;
        const un = strip.units.find((q) => lu >= q.u0 && lu < q.u1);
        if (un?.balcony) {
          gb.setParams({ wall: lighten(un.wall, 0.4), mat: NOMAT });
          edgeBox(gb, e, edgePoint(e, uc, w.v0 - 0.12, 0.3), ww + 0.4, 0.12, 0.6, PART.solid);
          gb.setParams({ wall: [0.1, 0.1, 0.11] });
          edgeBox(gb, e, edgePoint(e, uc, w.v0 + 0.9, 0.56), ww + 0.4, 0.05, 0.05, PART.metal);
          for (const s2 of [-1, 1]) edgeBox(gb, e, edgePoint(e, uc + s2 * (ww / 2 + 0.17), w.v0 + 0.9, 0.3), 0.05, 0.05, 0.56, PART.metal);
          for (let k = 0, n = Math.max(3, Math.round((ww + 0.4) / 0.16)); k <= n; k++) {
            edgeBox(gb, e, edgePoint(e, uc - (ww + 0.4) / 2 + ((ww + 0.4) * k) / n, w.v0, 0.56), 0.025, 0.92, 0.025, PART.metal);
          }
          continue;
        }
      }
      if (st === FACADE.curtain || st === FACADE.balcony) continue; // glass walls: fins/bands instead of sills
      // sill
      set(trim);
      edgeBox(gb, e, edgePoint(e, uc, w.v0 - 0.08, 0.09), ww + 0.18, 0.08, 0.18, PART.solid);
      if (!full) continue;
      if (st === FACADE.punched || st === FACADE.house) {
        // lintel / head trim
        edgeBox(gb, e, edgePoint(e, uc, w.v1, 0.05), ww + 0.26, 0.14, 0.1, PART.solid);
      }
      if (st === FACADE.deco) {
        // Art Deco eyebrow hood over the window
        edgeBox(gb, e, edgePoint(e, uc, w.v1 + 0.14, 0.3), ww + 0.5, 0.08, 0.6, PART.solid);
      }
      if (st === FACADE.house || (st === FACADE.punched && rng.chance(0.25))) {
        // louvred shutters
        set(SHUTTER[(b.seed >> 3) % SHUTTER.length], NOMAT);
        const sw = Math.min(0.55, ww * 0.48);
        for (const s of [-1, 1]) {
          const u = s < 0 ? Math.min(w.u0, w.u1) - sw / 2 - 0.04 : Math.max(w.u0, w.u1) + sw / 2 + 0.04;
          edgeBox(gb, e, edgePoint(e, u, w.v0, 0.03), sw, wh, 0.05, PART.plain);
        }
      }
      if ((st === FACADE.punched || st === FACADE.ribbon) && b.h < 45 && rng.chance(0.14)) {
        // window AC unit
        gb.setParams({ wall: [0.82, 0.82, 0.8], mat: NOMAT });
        edgeBox(gb, e, edgePoint(e, uc, w.v0 - 0.02, 0.22), 0.66, 0.42, 0.5, PART.metal);
      }
    }

    // ---- warehouse: framed roll-up doors and a loading dock ----
    if (st === FACADE.warehouse && isBase && !curved && full) {
      const sp = e.p.spacing, uMin = Math.min(e.uA, e.uB), uMax = Math.max(e.uA, e.uB);
      let doors = 0;
      for (let c = Math.ceil(uMin / sp); (c + 1) * sp <= uMax; c++) {
        if (((c % 3) + 3) % 3 < 1.5) continue; // same rule as the shader's door cells
        const u0 = (c + 0.08) * sp, u1 = (c + 0.92) * sp;
        set([0.32, 0.34, 0.36], NOMAT);
        for (const u of [u0, u1]) edgeBox(gb, e, edgePoint(e, u, 0, 0.12), 0.25, 4.6, 0.24, PART.metal);
        edgeBox(gb, e, edgePoint(e, (u0 + u1) / 2, 4.4, 0.12), u1 - u0 + 0.25, 0.3, 0.24, PART.metal);
        doors++;
      }
      if (doors && e.L > 12) {
        set([0.55, 0.55, 0.53], [MI.concrete, 255]);
        edgeBox(gb, e, edgePoint(e, (e.uA + e.uB) / 2, 0, 1.25), e.L * 0.8, 1.1, 2.5, PART.solid);
      }
    }
  }

  // ---- balconies: glass railings on slab and wave condos ----
  if ((b.shape === 'slab' || b.shape === 'wave') && condoVariant(b) === 'classic') { // other variants draw their own parapets
    const floors = Math.floor((b.h - 5) / b.floorH);
    const stepF = full ? 1 : 2;
    for (let f = 1; f <= floors; f += stepF) {
      const y = b.y0 + 5 + (f - 1) * b.floorH + (b.shape === 'wave' ? b.floorH : 0);
      let ring;
      if (b.shape === 'slab') ring = rectLoop(b.x, b.z, b.w - 0.1, b.d - 0.1);
      else {
        // follow the wave slab of this floor (same maths as BuildingFactory 'wave')
        const r2 = new RNG(b.seed + 11); const ph = r2.float(0, 6), amp = r2.float(1.4, 2.6), freq = r2.float(0.09, 0.16);
        const rx = b.w / 2 - 2.5, rz = b.d / 2 - 2.5, ff = f;
        const ox = Math.sin(ff * freq + ph) * amp, oz = Math.cos(ff * freq * 0.7 + ph) * amp * 0.5, s = 1 + 0.04 * Math.sin(ff * freq * 1.7 + ph);
        ring = ellipseLoop(b.x + ox * 0.5, b.z + oz * 0.5, (rx + 2.2 + Math.abs(ox) * 0.5) * s - 0.1, (rz + 2.2 + Math.abs(oz) * 0.5) * s - 0.1, 24);
      }
      // solid white balcony parapet (the classic Miami condo look), textured like the walls
      gb.setParams({ wall: lighten(b.trim || [0.95, 0.95, 0.93], 0.5), mat: [wallMat[0], 255] });
      gb.walls(ring, y, y + 1.0, PART.solid, { convex: true, smooth: b.shape === 'wave' });
      if (full) {
        gb.setParams({ wall: [0.8, 0.82, 0.84], mat: NOMAT });
        gb.walls(ring, y + 1.0, y + 1.08, PART.metal, { convex: true, smooth: b.shape === 'wave' });
      }
    }
  }

  // ---- houses: fascia boards, a front porch and a garage door ----
  if (b.shape === 'house' && full) {
    set([0.95, 0.95, 0.93], NOMAT);
    const roofY = b.y0 + b.h - 0.6 + (b.stilts ? 2.6 : 0);
    if ((b.roof === 'hip' || b.roof === 'gable') && houseVariant(b) === 'classic') {
      for (const [x, z, w, d] of [[b.x, b.z - b.d / 2 - 0.5, b.w + 1.0, 0.06], [b.x, b.z + b.d / 2 + 0.5, b.w + 1.0, 0.06], [b.x - b.w / 2 - 0.5, b.z, 0.06, b.d + 1.0], [b.x + b.w / 2 + 0.5, b.z, 0.06, b.d + 1.0]]) gb.obox(x, roofY - 0.22, z, w, 0.24, d, PART.plain);
    }
    housePorch(gb, b, wallMat);
  }

  // shops whose faces got no per-window awning (curved facades): one awning along each front
  if (full && !awnings && !strip?.arcade && (b.awning || (b.shops && b.h < 30))) {
    set(rng.pick(AWNING), NOMAT);
    const sides = b.facing ? [b.facing] : ['n', 's', 'e', 'w'];
    for (const sd of sides) {
      const y = b.y0 + 3.4;
      if (sd === 'n' || sd === 's') {
        const z = b.z + (sd === 's' ? b.d / 2 : -b.d / 2), dz = sd === 's' ? 1.8 : -1.8;
        gb.poly([[b.x - b.w / 2 + 1, y, z], [b.x + b.w / 2 - 1, y, z], [b.x + b.w / 2 - 1, y - 0.7, z + dz], [b.x - b.w / 2 + 1, y - 0.7, z + dz]], PART.plain);
      } else {
        const x = b.x + (sd === 'e' ? b.w / 2 : -b.w / 2), dx = sd === 'e' ? 1.8 : -1.8;
        gb.poly([[x, y, b.z - b.d / 2 + 1], [x, y, b.z + b.d / 2 - 1], [x + dx, y - 0.7, b.z + b.d / 2 - 1], [x + dx, y - 0.7, b.z - b.d / 2 + 1]], PART.plain);
      }
    }
  }

  gb.setParams({ mat: NOMAT });
  kitStats.buildings++; kitStats.tris += (gb.idx.length - tri0) / 3;
}

// Street-front porch by house style: classic slab porch, Mediterranean arched loggia, Keys conch
// full-width porch, MiMo canopy with a breeze-block screen, ranch carport. Plus the garage door.
function housePorch(gb, b, wallMat) {
  const F = houseFront(b), st = b.houseStyle || 'classic';
  const { nx, nz, tx, tz, fx, fz, along } = F;
  const y0 = b.y0;
  // point at u along the front, o out from the wall; axis-aligned box with width wu along the
  // front and depth dn outward
  const at = (u, o) => [fx + tx * u + nx * o, fz + tz * u + nz * o];
  const box = (u, o, y, wu, h, dn, part) => { const [x, z] = at(u, o); gb.obox(x, y, z, nx ? dn : wu, h, nx ? wu : dn, part); };
  const roofMat = [wallMat[0], b.mats?.[1] ?? 255];
  if (st === 'conch') {
    // full-width porch: deck, posts, metal lean-to roof and a railing with a gap at the door
    const W = along - 0.4, D = 2.4, deckTop = b.stilts ? F.ry : y0 + 0.45, yT = deckTop + 2.6;
    gb.setParams({ wall: [0.62, 0.5, 0.38], mat: [MI.wood, 255] });
    box(0, D / 2, deckTop - 0.3, W, 0.3, D, PART.plain);
    gb.setParams({ wall: [0.96, 0.96, 0.94], mat: NOMAT });
    const n = Math.max(2, Math.round(W / 2.4));
    for (let i = 0; i <= n; i++) box(-W / 2 + (W * i) / n, D - 0.12, deckTop, 0.16, 2.6, 0.16, PART.plain);
    const gap = [F.doorU - 0.8, F.doorU + 0.8];
    for (const [u0, u1] of [[-W / 2, gap[0]], [gap[1], W / 2]]) {
      if (u1 - u0 < 0.5) continue;
      box((u0 + u1) / 2, D - 0.12, deckTop + 0.9, u1 - u0, 0.08, 0.1, PART.plain);
      for (let u = u0 + 0.35; u < u1 - 0.1; u += 0.35) box(u, D - 0.12, deckTop, 0.05, 0.9, 0.05, PART.plain);
    }
    gb.setParams({ wall: b.roofColor || [0.78, 0.8, 0.82], mat: roofMat });
    const [ax, az] = at(-W / 2 - 0.2, 0), [bx, bz] = at(W / 2 + 0.2, 0), [cx, cz] = at(W / 2 + 0.2, D + 0.3), [dx, dz] = at(-W / 2 - 0.2, D + 0.3);
    gb.poly([[ax, yT + 0.55, az], [bx, yT + 0.55, bz], [cx, yT, cz], [dx, yT, dz]], PART.roof);
    gb.setParams({ wall: [0.95, 0.95, 0.93], mat: NOMAT });
    box(0, D / 2 + 0.15, yT - 0.08, W + 0.4, 0.08, D + 0.3, PART.plain); // porch ceiling
    return;
  }
  if (b.stilts) return;
  if (st === 'mediterranean') {
    // arched loggia: three (or two) arches in front, one on each side, tiled lean-to roof
    const Lw = Math.min(along * 0.45, 7.5), D = 2.4, yT = y0 + 3.0, u0 = F.doorU - Lw / 2, u1 = F.doorU + Lw / 2;
    gb.setParams({ wall: b.wall, mat: [wallMat[0], 255] });
    const A = at(u0, D), B = at(u1, D);
    arcadeFace(gb, A[0], A[1], B[0], B[1], nx, nz, y0, yT, Lw > 5 ? 3 : 2, { pier: 0.5, thick: 0.4 });
    for (const [u, s] of [[u0, -1], [u1, 1]]) {
      const P0 = at(u, 0.05), P1 = at(u, D);
      arcadeFace(gb, P0[0], P0[1], P1[0], P1[1], tx * s, tz * s, y0, yT, 1, { pier: 0.4, thick: 0.4 });
    }
    gb.setParams({ wall: [0.93, 0.9, 0.84], mat: NOMAT });
    box(F.doorU, D / 2, yT - 0.12, Lw, 0.12, D, PART.plain); // ceiling
    gb.setParams({ wall: b.roofColor || [0.72, 0.36, 0.22], mat: roofMat });
    const [ax, az] = at(u0 - 0.3, 0), [bx, bz] = at(u1 + 0.3, 0), [cx, cz] = at(u1 + 0.3, D + 0.4), [dx, dz] = at(u0 - 0.3, D + 0.4);
    gb.poly([[ax, yT + 0.7, az], [bx, yT + 0.7, bz], [cx, yT, cz], [dx, yT, dz]], PART.roof);
  } else if (st === 'mimo') {
    // flat canopy on slim steel posts, and a breeze-block screen beside the door
    gb.setParams({ wall: [0.96, 0.96, 0.94], mat: NOMAT });
    box(F.doorU, 1.3, y0 + 2.7, 3.4, 0.18, 2.6, PART.plain);
    gb.setParams({ wall: [0.2, 0.2, 0.22] });
    for (const s of [-1, 1]) box(F.doorU + s * 1.5, 2.45, y0, 0.1, 2.7, 0.1, PART.metal);
    gb.setParams({ wall: [0.95, 0.95, 0.92], mat: [wallMat[0], 255] });
    const su = F.doorU - 2.6, so = 0.9;
    box(su, so, y0, 1.8, 0.12, 0.22, PART.solid); box(su, so, y0 + 2.4, 1.8, 0.12, 0.22, PART.solid);
    for (let k = 0; k <= 4; k++) box(su - 0.9 + k * 0.45, so, y0, 0.08, 2.5, 0.22, PART.solid);
    for (let k = 1; k <= 5; k++) box(su, so, y0 + k * 0.42, 1.8, 0.06, 0.22, PART.solid);
  } else if (st === 'ranch') {
    // carport over the drive in front of the garage
    const cd = Math.min(5.5, F.setback - 1.2);
    if (cd >= 3) {
      gb.setParams({ wall: [0.95, 0.95, 0.93], mat: NOMAT });
      box(F.garageU, cd / 2, y0 + 2.6, 3.8, 0.2, cd, PART.plain);
      gb.setParams({ wall: [0.45, 0.46, 0.48] });
      for (const s of [-1, 1]) box(F.garageU + s * 1.75, cd - 0.2, y0, 0.14, 2.6, 0.14, PART.metal);
    }
  } else {
    // classic: porch slab roof on two columns
    gb.setParams({ wall: [0.95, 0.95, 0.93], mat: NOMAT });
    box(F.doorU, 1.0, y0 + 2.7, 2.6, 0.16, 2.0, PART.plain);
    for (const s of [-1, 1]) box(F.doorU + s * 1.1, 1.8, y0, 0.18, 2.7, 0.18, PART.plain);
  }
  // garage door on the other half of the front
  gb.setParams({ wall: [0.88, 0.88, 0.86], mat: NOMAT });
  box(F.garageU, 0.04, y0, Math.min(3, along * 0.32), 2.3, 0.08, PART.metal);
}
