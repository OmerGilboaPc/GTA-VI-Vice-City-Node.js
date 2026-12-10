// Geometry accumulator for building/prop meshes that use the facade shader.
import * as THREE from 'three';
import { pointInPoly } from '../../core/math.js';

export const PART = { facade: 0, roof: 1, solid: 2, neon: 3, glass: 4, slab: 5, storefront: 6, planter: 7, metal: 8, plain: 9, lamp: 10, signal: 11, billboard: 12 };

export class GeoBuilder {
  constructor() {
    this.pos = []; this.nor = []; this.fuv = []; this.fparam = []; this.fmisc = [];
    this.wall = []; this.glass = []; this.emis = []; this.mat = []; this.span = []; this.idx = [];
    this.edges = null; // set to [] to record facade wall edges (used by the 3D facade kit)
    this._span = [-1e5, 1e5];
    // mat: [wall material layer, roof material layer] in the PBR material arrays (255 = none)
    this.cur = { floorH: 3.5, spacing: 3, style: 0, seed: 0, gfH: 0, top: 50, extra: 0, wall: [1, 1, 1], glass: [0.3, 0.4, 0.5], emis: [1, 0.3, 0.6], mat: [255, 255] };
  }
  get vcount() { return this.pos.length / 3; }
  setParams(p) { Object.assign(this.cur, p); this._pk = null; }

  // per-vertex attribute bytes only change with setParams: pack them once
  packed() {
    const c = this.cur;
    return (this._pk = {
      fp: [Math.min(255, Math.round(c.floorH * 40)), Math.min(255, Math.round(c.spacing * 40)), c.style, c.seed & 255],
      gf: Math.min(255, Math.round(c.gfH * 20)), top: Math.min(255, Math.round(c.top)),
      w: c.wall.map((v) => v * 255), g: c.glass.map((v) => v * 255), e: c.emis.map((v) => v * 255),
    });
  }

  vertex(x, y, z, nx, ny, nz, u, v, part) {
    const c = this.cur, k = this._pk || this.packed();
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.fuv.push(u, v);
    this.fparam.push(k.fp[0], k.fp[1], k.fp[2], k.fp[3]);
    this.fmisc.push(part, k.gf, k.top, c.extra);
    this.wall.push(k.w[0], k.w[1], k.w[2], 255);
    this.glass.push(k.g[0], k.g[1], k.g[2], 255);
    this.emis.push(k.e[0], k.e[1], k.e[2], 255);
    this.mat.push(c.mat[0], c.mat[1]);
    this.span.push(this._span[0], this._span[1]);
    return this.vcount - 1;
  }
  // triangle with winding fixed so its face points along n
  tri(a, b, c, nx, ny, nz) {
    const P = this.pos;
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az;
    const vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  // quad: corners in order (a,b,c,d) around the face
  quad(a, b, c, d, n, uvs, part) {
    const i0 = this.vertex(a[0], a[1], a[2], n[0], n[1], n[2], uvs[0], uvs[1], part);
    const i1 = this.vertex(b[0], b[1], b[2], n[0], n[1], n[2], uvs[2], uvs[3], part);
    const i2 = this.vertex(c[0], c[1], c[2], n[0], n[1], n[2], uvs[4], uvs[5], part);
    const i3 = this.vertex(d[0], d[1], d[2], n[0], n[1], n[2], uvs[6], uvs[7], part);
    this.tri(i0, i1, i2, n[0], n[1], n[2]); this.tri(i0, i2, i3, n[0], n[1], n[2]);
  }

  // Vertical walls around a closed 2D loop [[x,z],...]. smooth: share normals (curved shapes).
  walls(loop, y0, y1, part, opts = {}) {
    const n = loop.length;
    const cx = loop.reduce((s, p) => s + p[0], 0) / n, cz = loop.reduce((s, p) => s + p[1], 0) / n;
    const vBase = opts.vBase ?? 0;
    // outward normals per edge
    const en = [];
    for (let i = 0; i < n; i++) {
      const A = loop[i], B = loop[(i + 1) % n];
      let nx = B[1] - A[1], nz = -(B[0] - A[0]);
      const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
      const mx = (A[0] + B[0]) / 2 + nx * 0.05, mz = (A[1] + B[1]) / 2 + nz * 0.05;
      if (opts.convex ? (mx - cx) * nx + (mz - cz) * nz < 0 : pointInPoly(mx, mz, loop)) { nx = -nx; nz = -nz; }
      en.push([nx, nz]);
    }
    let acc = opts.u0 ?? 0;
    // u direction sign (consistent around the loop)
    const T0 = [en[0][1], -en[0][0]];
    const d0 = [loop[1 % n][0] - loop[0][0], loop[1 % n][1] - loop[0][1]];
    const sgn = T0[0] * d0[0] + T0[1] * d0[1] >= 0 ? 1 : -1;
    // window alignment: on faceted loops every face gets a whole number of window cells centred on
    // it (the shader draws no window in a cell that would wrap a corner); curved loops stay continuous
    const facade = part === 0 || part === 6;
    const align = facade && (opts.align ?? !opts.smooth);
    const sp = this.cur.spacing;
    for (let i = 0; i < n; i++) {
      const A = loop[i], B = loop[(i + 1) % n];
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (L < 1e-4) continue;
      let nA = en[i], nB = en[i];
      if (opts.smooth) {
        const p = en[(i - 1 + n) % n], q = en[(i + 1) % n];
        nA = norm2(p[0] + en[i][0], p[1] + en[i][1]); nB = norm2(q[0] + en[i][0], q[1] + en[i][1]);
      }
      let uA = acc * sgn, uB = (acc + L) * sgn;
      if (align) { const pad = (L - Math.floor(L / sp) * sp) / 2; uA = -pad; uB = L - pad; this._span = [uA, uB]; }
      else this._span = [-1e5, 1e5];
      acc += L;
      if (this.edges && facade) this.edges.push({ ax: A[0], az: A[1], bx: B[0], bz: B[1], nx: en[i][0], nz: en[i][1], uA, uB, y0, y1, vBase, L, aligned: align, p: { ...this.cur } });
      const i0 = this.vertex(A[0], y0, A[1], nA[0], 0, nA[1], uA, vBase, part);
      const i1 = this.vertex(B[0], y0, B[1], nB[0], 0, nB[1], uB, vBase, part);
      const i2 = this.vertex(B[0], y1, B[1], nB[0], 0, nB[1], uB, vBase + y1 - y0, part);
      const i3 = this.vertex(A[0], y1, A[1], nA[0], 0, nA[1], uA, vBase + y1 - y0, part);
      const fx = en[i][0], fz = en[i][1];
      this.tri(i0, i1, i2, fx, 0, fz); this.tri(i0, i2, i3, fx, 0, fz);
    }
    this._span = [-1e5, 1e5];
    return acc;
  }

  // Horizontal cap (up or down) for a loop, triangulated with earcut.
  cap(loop, y, up, part) {
    const contour = loop.map((p) => new THREE.Vector2(p[0], p[1]));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { return; }
    const base = this.vcount, ny = up ? 1 : -1;
    for (const p of loop) this.vertex(p[0], y, p[1], 0, ny, 0, p[0], p[1], part);
    for (const t of tris) this.tri(base + t[0], base + t[1], base + t[2], 0, ny, 0);
  }

  // Extruded prism: walls + top (+ optional bottom)
  prism(loop, y0, y1, part, opts = {}) {
    this.walls(loop, y0, y1, part, opts);
    this.cap(loop, y1, true, opts.topPart ?? PART.roof);
    if (opts.bottom) this.cap(loop, y0, false, opts.bottomPart ?? part);
  }

  box(cx, y0, cz, w, h, d, part, topPart = part, rot = 0) {
    const loop = rectLoop(cx, cz, w, d, rot);
    this.walls(loop, y0, y0 + h, part, { convex: true });
    this.cap(loop, y0 + h, true, topPart);
    this.cap(loop, y0, false, part);
  }

  // Fast oriented box (no triangulation): centre (cx, y0 = bottom, cz), size w (local x) × h × d
  // (local z), rotated by rot about y. noBack skips the -z face (pieces mounted on a wall),
  // noBottom the underside. UVs are metres along each face.
  obox(cx, y0, cz, w, h, d, part, rot = 0, noBack = false, noBottom = false) {
    const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2, y1 = y0 + h;
    const P = (lx, lz, y) => [cx + lx * c - lz * s, y, cz + lx * s + lz * c];
    const N = (lx, lz) => [lx * c - lz * s, 0, lx * s + lz * c];
    const face = (a, b, cc, dd, n, uw, uh) => this.quad(a, b, cc, dd, n, [0, 0, uw, 0, uw, uh, 0, uh], part);
    face(P(-hw, hd, y0), P(hw, hd, y0), P(hw, hd, y1), P(-hw, hd, y1), N(0, 1), w, h);           // front (+z)
    if (!noBack) face(P(hw, -hd, y0), P(-hw, -hd, y0), P(-hw, -hd, y1), P(hw, -hd, y1), N(0, -1), w, h);
    face(P(hw, hd, y0), P(hw, -hd, y0), P(hw, -hd, y1), P(hw, hd, y1), N(1, 0), d, h);
    face(P(-hw, -hd, y0), P(-hw, hd, y0), P(-hw, hd, y1), P(-hw, -hd, y1), N(-1, 0), d, h);
    face(P(-hw, hd, y1), P(hw, hd, y1), P(hw, -hd, y1), P(-hw, -hd, y1), [0, 1, 0], w, d);
    if (!noBottom) face(P(-hw, -hd, y0), P(hw, -hd, y0), P(hw, hd, y0), P(-hw, hd, y0), [0, -1, 0], w, d);
  }

  // Sloped quad roof etc: arbitrary polygon face with given normal
  poly(points3, part) {
    const a = points3[0], b = points3[1], c = points3[2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const base = this.vcount;
    for (const p of points3) this.vertex(p[0], p[1], p[2], nx, ny, nz, p[0] + p[2] * 0.3, p[1], part);
    for (let i = 1; i + 1 < points3.length; i++) this.tri(base, base + i, base + i + 1, nx, ny, nz);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('fuv', new THREE.Float32BufferAttribute(this.fuv, 2));
    g.setAttribute('fparam', new THREE.BufferAttribute(new Uint8Array(this.fparam), 4, false));
    g.setAttribute('fmisc', new THREE.BufferAttribute(new Uint8Array(this.fmisc), 4, false));
    g.setAttribute('fwall', new THREE.BufferAttribute(new Uint8Array(this.wall), 4, true));
    g.setAttribute('fglass', new THREE.BufferAttribute(new Uint8Array(this.glass), 4, true));
    g.setAttribute('femis', new THREE.BufferAttribute(new Uint8Array(this.emis), 4, true));
    g.setAttribute('fmat', new THREE.BufferAttribute(new Uint8Array(this.mat), 2, false));
    g.setAttribute('fspan', new THREE.Float32BufferAttribute(this.span, 2));
    const vc = this.vcount;
    g.setIndex(vc > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
  get empty() { return this.idx.length === 0; }
}

function norm2(x, z) { const L = Math.hypot(x, z) || 1; return [x / L, z / L]; }

export function rectLoop(cx, cz, w, d, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c]);
}
export function roundedRectLoop(cx, cz, w, d, r, seg = 5) {
  r = Math.min(r, w / 2 - 0.1, d / 2 - 0.1);
  const out = [], hw = w / 2 - r, hd = d / 2 - r;
  const corners = [[hw, -hd, -Math.PI / 2], [hw, hd, 0], [-hw, hd, Math.PI / 2], [-hw, -hd, Math.PI]];
  for (const [x, z, a0] of corners) for (let i = 0; i <= seg; i++) {
    const a = a0 + (i / seg) * (Math.PI / 2);
    out.push([cx + x + Math.cos(a) * r, cz + z + Math.sin(a) * r]);
  }
  return out;
}
export function ellipseLoop(cx, cz, rx, rz, seg = 32, rot = 0) {
  const out = [], c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, x = Math.cos(a) * rx, z = Math.sin(a) * rz;
    out.push([cx + x * c - z * s, cz + x * s + z * c]);
  }
  return out;
}
