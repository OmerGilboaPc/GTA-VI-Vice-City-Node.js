// Window layout of a facade wall edge, mirroring the facade shader (src/render/materials/facade.js:
// winRect + the cell grid). The 3D facade kit uses it to put sills, frames, eyebrows, shutters,
// awnings and AC units exactly where the shader draws the windows.
import { FACADE } from '../gen/lots.js';

// opening of a cell in cell-fraction space (same numbers as winRect in the shader)
export function winRect(style, ground, cidX) {
  if (ground) return { a: [0.05, 0.08], b: [0.95, 0.78], valid: true };
  switch (style) {
    case FACADE.curtain: case FACADE.balcony: return { a: [0.05, 0.16], b: [0.95, 0.98], valid: true };
    case FACADE.punched: return { a: [0.22, 0.26], b: [0.78, 0.84], valid: true };
    case FACADE.ribbon: return { a: [0.03, 0.34], b: [1.0, 0.86], valid: true };
    case FACADE.deco: return { a: [0.16, 0.3], b: [0.84, 0.78], valid: ((cidX % 4) + 4) % 4 > 0.5 };
    case FACADE.house: return { a: [0.28, 0.32], b: [0.72, 0.78], valid: ((cidX % 2) + 2) % 2 > 0.5 };
    default: return { a: [0, 0], b: [0, 0], valid: false };
  }
}

// All whole windows on one recorded edge (see GeoBuilder.walls edges). Returns
// [{ u0, u1, v0, v1, ground, row, col, door }] in facade uv metres (v = height above the base).
export function edgeWindows(e) {
  const p = e.p, out = [];
  const sp = Math.max(p.spacing, 0.8), fh = Math.max(p.floorH, 2), gfH = p.gfH, top = p.top;
  const uMin = Math.min(e.uA, e.uB), uMax = Math.max(e.uA, e.uB);
  const vMin = e.vBase, vMax = e.vBase + (e.y1 - e.y0);
  const rows = [];
  if (gfH > 0.1) rows.push({ ground: true, cw: sp * 2, ch: gfH, v0: 0, row: -1 });
  const first = Math.max(0, Math.floor((Math.max(vMin, gfH) - gfH) / fh));
  for (let j = first; gfH + j * fh < Math.min(vMax, top); j++) rows.push({ ground: false, cw: sp, ch: fh, v0: gfH + j * fh, row: j });
  for (const r of rows) {
    const c0 = Math.ceil(uMin / r.cw - 1e-6), c1 = Math.floor(uMax / r.cw + 1e-6) - 1;
    for (let c = c0; c <= c1; c++) {
      if (p.style === FACADE.warehouse) continue; // warehouse bands/doors handled separately
      const w = winRect(p.style, r.ground, c);
      if (!w.valid) continue;
      const u0 = (c + w.a[0]) * r.cw, u1 = (c + w.b[0]) * r.cw;
      const v0 = r.v0 + w.a[1] * r.ch, v1 = r.v0 + w.b[1] * r.ch;
      if (v0 < Math.max(0.35, vMin) || v1 > Math.min(top - 0.7, vMax)) continue;
      const door = p.style === FACADE.house && r.row === 0 && ((c % 5) + 5) % 5 === 2;
      out.push({ u0, u1, v0, v1, ground: r.ground, row: r.row, col: c });
      if (door) out.at(-1).doorCell = true;
    }
  }
  return out;
}

// world position on the edge for facade coordinates (u along, v height, n = offset along the normal)
export function edgePoint(e, u, v, n = 0) {
  const t = (u - e.uA) / (e.uB - e.uA);
  return [e.ax + (e.bx - e.ax) * t + e.nx * n, e.y0 + (v - e.vBase), e.az + (e.bz - e.az) * t + e.nz * n];
}
