// Parametric procedural vehicle models (cars, boats, aircraft) and their specs.
// Local frame: +x right, +y up, +z forward. Units: meters.
import * as THREE from 'three';

// vertex "kind" channel used by the vehicle shader
export const VK = { paint: 0, glass: 1, chrome: 2, tire: 3, headlight: 4, taillight: 5, trim: 6, interior: 7, color: 8, siren: 9, rotor: 10, hull: 11 };

class MB {
  constructor() { this.p = []; this.n = []; this.k = []; this.c = []; this.i = []; this.col = [1, 1, 1]; }
  get vc() { return this.p.length / 3; }
  v(x, y, z, nx, ny, nz, kind) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.k.push(kind); this.c.push(...this.col); return this.vc - 1; }
  tri(a, b, c, kind, flip = false) {
    const P = this.p;
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    const i0 = this.v(ax, ay, az, nx, ny, nz, kind), i1 = this.v(P[b * 3], P[b * 3 + 1], P[b * 3 + 2], nx, ny, nz, kind), i2 = this.v(P[c * 3], P[c * 3 + 1], P[c * 3 + 2], nx, ny, nz, kind);
    if (flip) this.i.push(i0, i2, i1); else this.i.push(i0, i1, i2);
  }
  // flat-shaded triangle from raw points
  ftri(A, B, C, kind) {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    const a = this.v(...A, nx, ny, nz, kind), b = this.v(...B, nx, ny, nz, kind), c = this.v(...C, nx, ny, nz, kind);
    this.i.push(a, b, c);
  }
  fquad(A, B, C, D, kind) { this.ftri(A, B, C, kind); this.ftri(A, C, D, kind); }
  box(cx, cy, cz, w, h, d, kind) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    this.fquad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], kind);
    this.fquad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], kind);
    this.fquad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], kind);
    this.fquad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], kind);
    this.fquad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], kind);
    this.fquad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], kind);
  }
  // Loft between consecutive rings (same vertex count, ordered around). kindFn(faceNormal) -> kind
  loft(rings, kindFn, closeEnds = true, smooth = true) {
    const n = rings[0].length;
    for (let r = 0; r + 1 < rings.length; r++) {
      const A = rings[r], B = rings[r + 1];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = A[i], b = A[j], c = B[j], d = B[i];
        // face normal
        const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
        const k = typeof kindFn === 'function' ? kindFn(nx, ny, nz, i, r) : kindFn;
        this.fquad(a, b, c, d, k);
      }
    }
    if (closeEnds) {
      for (const [ring, rev] of [[rings[0], true], [rings[rings.length - 1], false]]) {
        const k = typeof kindFn === 'function' ? kindFn(0, 0, rev ? -1 : 1, -1, -1) : kindFn;
        const cx = ring.reduce((s, p) => s + p[0], 0) / n, cy = ring.reduce((s, p) => s + p[1], 0) / n, cz = ring.reduce((s, p) => s + p[2], 0) / n;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          if (rev) this.ftri([cx, cy, cz], ring[j], ring[i], k); else this.ftri([cx, cy, cz], ring[i], ring[j], k);
        }
      }
    }
  }
  build() {
    // fix winding so each triangle faces along its stored normal
    const P = this.p, N = this.n, I = this.i;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * N[a * 3] + cy * N[a * 3 + 1] + cz * N[a * 3 + 2] < 0) { I[t + 1] = c; I[t + 2] = b; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('vk', new THREE.Float32BufferAttribute(this.k, 1));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(I);
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}

// Rounded cross-section ring at station z: half width w, bottom y0, top y1, bevel b, tumblehome t (top narrower)
// Catmull-Rom resample of profile stations [z, w, y0, y1] to n stations
function smoothStations(p, n) {
  if (p.length < 3 || n <= p.length) return p;
  const out = [], z0 = p[0][0], z1 = p[p.length - 1][0];
  const at = (i) => p[Math.max(0, Math.min(p.length - 1, i))];
  for (let k = 0; k < n; k++) {
    const z = z0 + (z1 - z0) * (k / (n - 1));
    let i = 0; while (i < p.length - 2 && p[i + 1][0] < z) i++;
    const P0 = at(i - 1), P1 = at(i), P2 = at(i + 1), P3 = at(i + 2);
    const t = Math.max(0, Math.min(1, (z - P1[0]) / ((P2[0] - P1[0]) || 1)));
    const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    const row = [z];
    for (let c = 1; c < 4; c++) row.push(Math.min(Math.max(P1[c], P2[c]) + 0.03, Math.max(Math.min(P1[c], P2[c]) - 0.03, cr(P0[c], P1[c], P2[c], P3[c]))));
    out.push(row);
  }
  return out;
}

function ring(z, w, y0, y1, b = 0.12, t = 0) {
  const wt = w - t;
  b = Math.min(b, (y1 - y0) * 0.45, w * 0.45);
  return [
    [-w + b * 0.6, y0, z], [w - b * 0.6, y0, z], [w, y0 + b, z], [w, (y0 + y1) / 2, z], [wt, y1 - b, z], [wt - b, y1, z],
    [-wt + b, y1, z], [-wt, y1 - b, z], [-w, (y0 + y1) / 2, z], [-w, y0 + b, z],
  ];
}

// ---------- car specs ----------
// p: profile stations [z, halfWidth, bottomY, topY]; cab: [z, halfWidth, baseY, roofY]
export const CAR_TYPES = {
  sports: { name: 'Velocé GT', class: 'sports', L: 4.4, W: 1.95, wheelR: 0.34, wb: 2.55, track: 1.62, mass: 1350, power: 330, maxSpeed: 74, grip: 1.25, seats: 2,
    p: [[-2.2, 0.92, 0.28, 0.82], [-1.9, 0.96, 0.26, 0.9], [-0.6, 0.98, 0.25, 0.88], [1.0, 0.97, 0.25, 0.8], [1.9, 0.9, 0.27, 0.66], [2.2, 0.8, 0.3, 0.55]],
    cab: [[-1.45, 0.78, 0.86, 0.9], [-0.9, 0.74, 0.88, 1.18], [0.1, 0.72, 0.88, 1.2], [0.85, 0.8, 0.84, 0.86]], paints: [0xd8202a, 0xffd21a, 0x1a1a1e, 0xf2f2f2, 0x2a7cff, 0xff6a1a, 0x18b0a0] },
  super: { name: 'Stratos X', class: 'super', L: 4.6, W: 2.02, wheelR: 0.35, wb: 2.7, track: 1.7, mass: 1400, power: 480, maxSpeed: 86, grip: 1.35, seats: 2,
    p: [[-2.3, 0.95, 0.26, 0.85], [-1.8, 1.01, 0.22, 0.92], [-0.4, 1.01, 0.22, 0.84], [1.2, 0.98, 0.22, 0.66], [2.0, 0.9, 0.24, 0.52], [2.3, 0.82, 0.26, 0.42]],
    cab: [[-1.3, 0.74, 0.84, 0.88], [-0.6, 0.66, 0.84, 1.1], [0.3, 0.64, 0.82, 1.12], [1.3, 0.78, 0.64, 0.67]], paints: [0x9aff2a, 0xff2a8a, 0xffffff, 0x101014, 0xff8a00, 0x7a3aff, 0x2ac8ff] },
  sedan: { name: 'Meridian', class: 'sedan', L: 4.8, W: 1.85, wheelR: 0.33, wb: 2.8, track: 1.56, mass: 1500, power: 190, maxSpeed: 56, grip: 1.0, seats: 4,
    p: [[-2.4, 0.86, 0.32, 0.9], [-2.0, 0.92, 0.3, 0.98], [-0.9, 0.93, 0.29, 0.98], [1.0, 0.92, 0.29, 0.94], [1.9, 0.88, 0.3, 0.84], [2.4, 0.8, 0.34, 0.7]],
    cab: [[-1.6, 0.8, 0.96, 0.98], [-1.05, 0.74, 0.97, 1.42], [0.45, 0.74, 0.96, 1.44], [1.25, 0.82, 0.92, 0.94]], paints: [0xc8c8cc, 0x2a2a30, 0x8a1a1a, 0x1a3a6a, 0xe8e6e0, 0x4a5a4a, 0x7a6a5a] },
  suv: { name: 'Bayside SUV', class: 'suv', L: 4.9, W: 1.98, wheelR: 0.4, wb: 2.9, track: 1.68, mass: 2100, power: 260, maxSpeed: 55, grip: 0.95, seats: 4,
    p: [[-2.45, 0.92, 0.45, 1.12], [-2.2, 0.97, 0.42, 1.18], [1.4, 0.98, 0.42, 1.16], [2.1, 0.95, 0.45, 1.08], [2.45, 0.88, 0.5, 0.98]],
    cab: [[-2.3, 0.86, 1.14, 1.16], [-2.15, 0.84, 1.15, 1.86], [0.7, 0.84, 1.15, 1.88], [1.55, 0.9, 1.12, 1.14]], paints: [0x101012, 0xf0f0f0, 0x6a6a70, 0x2a4a3a, 0x8a1a2a, 0x3a5a8a] },
  pickup: { name: 'Sawgrass 1500', class: 'pickup', L: 5.4, W: 2.0, wheelR: 0.42, wb: 3.3, track: 1.7, mass: 2300, power: 280, maxSpeed: 52, grip: 0.9, seats: 2, bed: true,
    p: [[-2.7, 0.98, 0.5, 1.12], [-2.5, 1.0, 0.48, 1.14], [1.4, 1.0, 0.48, 1.18], [2.2, 0.97, 0.5, 1.12], [2.7, 0.9, 0.55, 1.0]],
    cab: [[-0.6, 0.88, 1.16, 1.18], [-0.5, 0.86, 1.17, 1.9], [0.75, 0.86, 1.17, 1.9], [1.5, 0.92, 1.14, 1.16]], paints: [0xb02020, 0x1a2a4a, 0xe0dcd0, 0x202022, 0x8a6a3a, 0x3a6a3a] },
  muscle: { name: 'Sabre 69', class: 'muscle', L: 5.0, W: 1.95, wheelR: 0.35, wb: 2.85, track: 1.6, mass: 1650, power: 350, maxSpeed: 66, grip: 0.95, seats: 2,
    p: [[-2.5, 0.94, 0.3, 0.92], [-2.2, 0.97, 0.28, 0.96], [-0.5, 0.97, 0.28, 0.94], [1.5, 0.96, 0.28, 0.94], [2.5, 0.9, 0.3, 0.88]],
    cab: [[-1.4, 0.84, 0.94, 0.96], [-0.85, 0.76, 0.95, 1.32], [0.35, 0.76, 0.94, 1.34], [1.0, 0.84, 0.92, 0.94]], paints: [0xff7a00, 0x10a0ff, 0x101010, 0xc81a1a, 0x1a8a3a, 0xf0d020, 0x8a2aff] },
  taxi: { name: 'Cab', class: 'taxi', base: 'sedan', fixedPaint: 0xffc21a, sign: true },
  police: { name: 'Interceptor', class: 'police', base: 'sedan', fixedPaint: 0x101216, police: true, power: 300, maxSpeed: 68, grip: 1.15 },
  van: { name: 'Coastline Van', class: 'van', L: 5.6, W: 2.05, wheelR: 0.38, wb: 3.4, track: 1.74, mass: 2600, power: 200, maxSpeed: 45, grip: 0.85, seats: 2,
    p: [[-2.8, 1.0, 0.42, 2.45], [2.0, 1.0, 0.42, 2.45], [2.55, 0.98, 0.45, 1.25], [2.8, 0.92, 0.5, 1.1]],
    cab: [[1.95, 0.95, 1.25, 1.27], [2.0, 0.95, 1.25, 2.3], [2.02, 0.95, 1.25, 2.3], [2.55, 0.95, 1.22, 1.24]], paints: [0xf2f2f2, 0xe8e0c0, 0x6a8aa0, 0x404448] },
  ambulance: { name: 'Ambulance', class: 'ambulance', base: 'van', fixedPaint: 0xf4f4f4, police: true, siren: 'amb' },
  bus: { name: 'Metro Bus', class: 'bus', L: 12, W: 2.55, wheelR: 0.5, wb: 6.5, track: 2.1, mass: 11000, power: 300, maxSpeed: 32, grip: 0.8, seats: 1,
    p: [[-6, 1.27, 0.45, 3.1], [6, 1.27, 0.45, 3.1]], cab: null, paints: [0x2a8ad0, 0xf0f0f0, 0x20b090] },
  cart: { name: 'Golf Cart', class: 'cart', L: 2.4, W: 1.2, wheelR: 0.22, wb: 1.6, track: 1.0, mass: 400, power: 20, maxSpeed: 12, grip: 0.9, seats: 2,
    p: [[-1.2, 0.58, 0.22, 0.62], [1.2, 0.58, 0.22, 0.55]], cab: null, roofCanopy: true, paints: [0xf4f4f4, 0x60c0a0, 0xe0c080] },
};
// resolve derived types
for (const [k, t] of Object.entries(CAR_TYPES)) {
  if (t.base) {
    const b = CAR_TYPES[t.base];
    CAR_TYPES[k] = { ...b, ...t, paints: t.fixedPaint != null ? [t.fixedPaint] : b.paints };
  }
}

function buildCar(spec) {
  const m = new MB();
  const isBox = spec.class === 'van' || spec.class === 'ambulance' || spec.class === 'bus';
  // lower body: dense, smoothly interpolated stations with wheel-arch cut-outs
  const st = smoothStations(spec.p, spec.class === 'bus' ? 2 : 30);
  const archR = spec.wheelR * 1.16, axles = [spec.wb / 2, -spec.wb / 2];
  const rings = st.map(([z, w, y0, y1]) => {
    let lift = y0;
    for (const az of axles) { const d = Math.abs(z - az); if (d < archR) lift = Math.max(lift, spec.wheelR + Math.sqrt(archR * archR - d * d) * 0.98); }
    lift = Math.min(lift, y1 - 0.14);
    return ring(z, w, lift, y1, 0.14, 0.04);
  });
  m.loft(rings, (nx, ny, nz) => (ny < -0.6 ? VK.trim : VK.paint));
  // dark wheel wells
  if (spec.class !== 'bus') for (const az of axles) m.box(0, spec.wheelR + archR * 0.55, az, spec.W * 0.86, archR * 0.9, archR * 1.9, VK.trim);
  // cabin / greenhouse
  if (spec.cab) {
    const cr = spec.cab.map(([z, w, y0, y1]) => ring(z, w, y0, y1, 0.1, 0.14));
    m.loft(cr, (nx, ny, nz, i) => (ny > 0.75 ? VK.paint : VK.glass));
    // pillars
    const c0 = spec.cab[1], c1 = spec.cab[2];
    for (const sx of [-1, 1]) {
      const zMid = (c0[0] + c1[0]) / 2;
      m.box(sx * (c0[1] - 0.1), (c0[2] + c0[3]) / 2, zMid, 0.06, c0[3] - c0[2] - 0.05, 0.12, VK.paint);
    }
  }
  const zR = spec.p[0][0], zF = spec.p[spec.p.length - 1][0];
  const front = spec.p[spec.p.length - 1], rear = spec.p[0];
  // lights
  const fy = (front[2] + front[3]) / 2 + 0.06, ry = rear[3] - 0.16;
  for (const sx of [-1, 1]) {
    m.box(sx * (front[1] - 0.22), fy, zF + 0.005, 0.38, 0.12, 0.04, VK.headlight);
    m.box(sx * (rear[1] - 0.2), ry, zR - 0.005, 0.34, 0.12, 0.04, VK.taillight);
  }
  // grille & bumpers
  m.box(0, front[2] + 0.12, zF + 0.01, front[1] * 1.6, 0.16, 0.05, VK.trim);
  m.box(0, rear[2] + 0.1, zR - 0.01, rear[1] * 1.8, 0.14, 0.05, VK.trim);
  // side mirrors
  if (spec.cab) for (const sx of [-1, 1]) m.box(sx * (spec.cab[3][1] + 0.12), spec.cab[3][2] + 0.08, spec.cab[3][0] - 0.25, 0.14, 0.1, 0.16, VK.paint);
  if (isBox) {
    // windows strip on box vehicles
    const y = spec.p[0][3];
    for (const sx of [-1, 1]) m.fquad([sx * (spec.W / 2 + 0.002), y - 0.95, zR + 0.8], [sx * (spec.W / 2 + 0.002), y - 0.95, zF - 1.0], [sx * (spec.W / 2 + 0.002), y - 0.35, zF - 1.0], [sx * (spec.W / 2 + 0.002), y - 0.35, zR + 0.8], spec.class === 'bus' ? VK.glass : VK.paint);
    m.fquad([-spec.W / 2 + 0.15, y - 1.0, zF + 0.003], [spec.W / 2 - 0.15, y - 1.0, zF + 0.003], [spec.W / 2 - 0.15, y - 0.25, zF + 0.003], [-spec.W / 2 + 0.15, y - 0.25, zF + 0.003], VK.glass);
    if (spec.class === 'ambulance') {
      m.col = [0.9, 0.12, 0.12];
      for (const sx of [-1, 1]) m.fquad([sx * (spec.W / 2 + 0.004), 1.1, zR + 0.5], [sx * (spec.W / 2 + 0.004), 1.1, zF - 0.6], [sx * (spec.W / 2 + 0.004), 1.3, zF - 0.6], [sx * (spec.W / 2 + 0.004), 1.3, zR + 0.5], VK.color);
      m.col = [1, 1, 1];
    }
  }
  if (spec.bed) { // pickup bed
    m.box(0, 1.15, -1.6, 1.7, 0.06, 2.0, VK.trim);
  }
  if (spec.sign) { m.col = [1, 0.85, 0.2]; m.box(0, spec.cab[1][3] + 0.1, -0.3, 0.6, 0.18, 0.25, VK.color); m.col = [1, 1, 1]; }
  if (spec.police) {
    const roofY = spec.cab ? spec.cab[1][3] : spec.p[0][3];
    m.box(0, roofY + 0.06, spec.class === 'police' ? -0.3 : zF - 0.6, 1.2, 0.1, 0.28, VK.trim);
    m.box(-0.35, roofY + 0.14, spec.class === 'police' ? -0.3 : zF - 0.6, 0.5, 0.1, 0.24, VK.siren);
    m.box(0.35, roofY + 0.14, spec.class === 'police' ? -0.3 : zF - 0.6, 0.5, 0.1, 0.24, VK.siren);
    if (spec.class === 'police') { // white doors
      m.col = [0.95, 0.95, 0.95];
      for (const sx of [-1, 1]) m.fquad([sx * (spec.W / 2 - 0.01), 0.42, -0.9], [sx * (spec.W / 2 - 0.01), 0.42, 0.9], [sx * (spec.W / 2 - 0.01), 0.86, 0.9], [sx * (spec.W / 2 - 0.01), 0.86, -0.9], VK.color);
      m.col = [1, 1, 1];
    }
  }
  if (spec.roofCanopy) {
    m.col = [0.95, 0.95, 0.95];
    m.box(0, 1.85, 0, 1.25, 0.06, 1.8, VK.color);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.box(sx * 0.55, 1.25, sz * 0.8, 0.05, 1.2, 0.05, VK.chrome);
    m.col = [0.2, 0.2, 0.22];
    m.box(0, 0.75, -0.2, 1.0, 0.15, 0.6, VK.color); m.box(0, 1.0, -0.5, 1.0, 0.5, 0.1, VK.color);
    m.col = [1, 1, 1];
  }
  // details: plates, exhausts, door seams, spoilers, side skirts
  const W2 = spec.W / 2;
  m.col = [0.92, 0.92, 0.88];
  m.box(0, rear[2] + 0.3, zR - 0.02, 0.5, 0.12, 0.02, VK.color); m.box(0, front[2] + 0.14, zF + 0.035, 0.46, 0.1, 0.02, VK.color);
  m.col = [1, 1, 1];
  if (!isBox) {
    for (const sx of [-1, 1]) m.box(sx * 0.42, rear[2] + 0.08, zR - 0.04, 0.09, 0.07, 0.12, VK.chrome);
    if (spec.cab) {
      const mid = spec.p[Math.floor(spec.p.length / 2)];
      const ys = mid[2] + 0.14, ye = mid[3] - 0.06, xs = mid[1] + 0.004;
      for (const zz of [spec.cab[1][0] + 0.1, spec.cab[2][0] + 0.15]) for (const sx of [-1, 1]) m.fquad([sx * xs, ys, zz], [sx * xs, ys, zz + 0.025], [sx * xs, ye, zz + 0.025], [sx * xs, ye, zz], VK.trim);
      // door handles
      for (const sx of [-1, 1]) m.box(sx * (xs + 0.005), ye - 0.1, spec.cab[2][0] - 0.05, 0.02, 0.03, 0.16, VK.chrome);
    }
  }
  if (spec.class === 'sports' || spec.class === 'super') {
    const sy = rear[3] + (spec.class === 'super' ? 0.22 : 0.08);
    m.box(0, sy, zR + 0.18, W2 * 1.7, 0.04, 0.3, VK.trim);
    for (const sx of [-1, 1]) m.box(sx * W2 * 0.6, (rear[3] + sy) / 2, zR + 0.2, 0.05, sy - rear[3], 0.12, VK.trim);
  }
  if (spec.class === 'muscle') { m.box(0, spec.p[spec.p.length - 2][3] + 0.06, 1.1, 0.5, 0.12, 0.8, VK.trim); }
  // dark interior volume so open/transparent glass reads correctly
  if (spec.cab) m.box(0, (spec.cab[1][2] + spec.cab[1][3]) / 2, (spec.cab[1][0] + spec.cab[2][0]) / 2, spec.cab[1][1] * 1.7, (spec.cab[1][3] - spec.cab[1][2]) * 0.8, (spec.cab[2][0] - spec.cab[1][0]) * 0.9, VK.interior);
  return m.build();
}

function buildWheel() {
  const m = new MB();
  const seg = 14, R = 1, Wd = 0.6, rimR = 0.62;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (a, r, x) => [x, Math.sin(a) * r, Math.cos(a) * r];
    m.fquad(p(a0, R, -Wd / 2), p(a1, R, -Wd / 2), p(a1, R, Wd / 2), p(a0, R, Wd / 2), VK.tire);
    for (const s of [-1, 1]) {
      m.fquad(p(a0, R, (s * Wd) / 2), p(a1, R, (s * Wd) / 2), p(a1, rimR, (s * Wd) / 2.2), p(a0, rimR, (s * Wd) / 2.2), VK.tire);
      m.ftri([(s * Wd) / 2.6, 0, 0], p(a0, rimR, (s * Wd) / 2.2), p(a1, rimR, (s * Wd) / 2.2), i % 2 ? VK.chrome : VK.trim);
    }
  }
  return m.build();
}

// ---------- boats ----------
export const BOAT_TYPES = {
  speedboat: { name: 'Riva Sprint', L: 8, W: 2.6, draft: 0.5, mass: 1800, power: 420, maxSpeed: 32, turn: 1.0, seats: 4, paints: [0xf4f4f4, 0xe02040, 0x1a5ab0, 0xffcc20, 0x10a0a0] },
  cruiser: { name: 'Marlin 42', L: 13, W: 4.0, draft: 0.9, mass: 9000, power: 900, maxSpeed: 22, turn: 0.6, seats: 6, cabin: true, paints: [0xf4f4f4, 0xe8e4dc] },
  yacht: { name: 'Solara 90', L: 26, W: 6.4, draft: 1.6, mass: 60000, power: 2600, maxSpeed: 16, turn: 0.35, seats: 8, cabin: true, decks: 2, paints: [0xf6f6f6, 0x1a2230] },
  jetski: { name: 'WaveRunner', L: 3.2, W: 1.2, draft: 0.25, mass: 350, power: 160, maxSpeed: 26, turn: 1.9, seats: 1, jetski: true, paints: [0xff3080, 0x30d0ff, 0xffe020, 0x30ff80] },
  kayak: { name: 'Kayak', L: 3.8, W: 0.75, draft: 0.12, mass: 25, power: 0, maxSpeed: 4.5, turn: 1.5, seats: 1, kayak: true, paints: [0xff7a00, 0xffd000, 0x20c0ff, 0xff3060, 0x40e060] },
  airboat: { name: 'Gator Airboat', L: 5, W: 2.4, draft: 0.15, mass: 900, power: 260, maxSpeed: 22, turn: 1.1, seats: 2, airboat: true, paints: [0x4a5a3a, 0x8a6a3a, 0xd0d0c8] },
  policeboat: { name: 'Marine Patrol', L: 9, W: 2.9, draft: 0.6, mass: 3000, power: 600, maxSpeed: 30, turn: 0.95, seats: 4, police: true, cabin: true, paints: [0x101418] },
  fishing: { name: 'Center Console', L: 7.5, W: 2.5, draft: 0.45, mass: 2000, power: 300, maxSpeed: 24, turn: 0.95, seats: 3, tower: true, paints: [0xf0f0f0, 0x8ac8e0, 0xe8e0c8] },
};

function buildBoat(spec) {
  const m = new MB();
  const L = spec.L, W = spec.W / 2;
  // hull: V-shaped sections from stern to bow
  const N = 9, rings = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1), z = -L / 2 + t * L;
    const taper = t < 0.65 ? 1 : Math.cos(((t - 0.65) / 0.35) * Math.PI / 2);
    const w = Math.max(0.03, W * (spec.kayak ? Math.sin(Math.max(0.05, t) * Math.PI) ** 0.6 : taper));
    const deck = (spec.kayak ? 0.32 : spec.jetski ? 0.5 : 0.9 + L * 0.035) + t * t * (spec.kayak ? 0.1 : 0.35);
    const keel = -spec.draft - (spec.kayak ? 0 : 0.15 * Math.sin(t * Math.PI)) + (t > 0.85 ? (t - 0.85) * 3 * (deck * 0.4) : 0);
    rings.push([[0, keel, z], [w * 0.55, keel + (deck - keel) * 0.18, z], [w * 0.92, keel + (deck - keel) * 0.45, z], [w, deck, z], [-w, deck, z], [-w * 0.92, keel + (deck - keel) * 0.45, z], [-w * 0.55, keel + (deck - keel) * 0.18, z]]);
  }
  m.loft(rings, (nx, ny, nz, i) => (i === 3 ? VK.color : (i === 2 || i === 4) ? VK.paint : VK.hull));
  m.col = [0.75, 0.6, 0.42];
  // wooden / teak deck top for bigger boats is drawn by ring face 3 (VK.color)
  m.col = [1, 1, 1];
  if (spec.kayak) {
    m.box(0, 0.36, -0.1, 0.42, 0.06, 0.9, VK.trim); // cockpit
    return m.build();
  }
  if (spec.jetski) {
    m.box(0, 0.75, -0.2, 0.42, 0.25, 0.9, VK.trim); // seat
    m.box(0, 0.88, 0.45, 0.7, 0.12, 0.1, VK.chrome); // handlebar
    m.box(0, 0.7, 0.8, 0.7, 0.25, 0.5, VK.paint);
    return m.build();
  }
  const deckY = 0.9 + L * 0.035;
  if (spec.airboat) {
    m.box(0, deckY + 0.6, -0.4, 0.6, 1.2, 0.5, VK.trim); // seat tower
    m.box(0, deckY + 1.4, -1.6, 0.3, 2.4, 0.3, VK.trim); // fan mount
    m.col = [0.25, 0.25, 0.25];
    m.box(0, deckY + 1.8, -1.9, 2.6, 2.6, 0.06, VK.color); // cage
    m.col = [1, 1, 1];
    return m.build();
  }
  // console / windshield
  const cz = spec.cabin ? -L * 0.05 : L * 0.05;
  if (spec.cabin) {
    const cw = W * 0.82, cl = L * (spec.decks ? 0.5 : 0.42);
    const cr = [ring(cz - cl / 2, cw, deckY, deckY + 1.9, 0.25, 0.25), ring(cz + cl / 2 - 1, cw, deckY, deckY + 1.9, 0.25, 0.25), ring(cz + cl / 2, cw * 0.85, deckY, deckY + 1.1, 0.25, 0.3)];
    m.loft(cr, (nx, ny) => (ny > 0.7 ? VK.paint : VK.glass));
    if (spec.decks) {
      const cr2 = [ring(cz - cl * 0.4, cw * 0.85, deckY + 1.9, deckY + 3.6, 0.25, 0.3), ring(cz + cl * 0.2, cw * 0.85, deckY + 1.9, deckY + 3.6, 0.25, 0.3), ring(cz + cl * 0.32, cw * 0.7, deckY + 1.9, deckY + 2.6, 0.25, 0.3)];
      m.loft(cr2, (nx, ny) => (ny > 0.7 ? VK.paint : VK.glass));
      m.box(0, deckY + 3.65, cz - cl * 0.1, cw * 1.4, 0.08, cl * 0.5, VK.trim);
    }
  } else {
    m.box(0, deckY + 0.55, cz, 1.0, 1.1, 0.8, VK.paint);
    m.fquad([-0.6, deckY + 1.1, cz + 0.45], [0.6, deckY + 1.1, cz + 0.45], [0.55, deckY + 1.55, cz + 0.2], [-0.55, deckY + 1.55, cz + 0.2], VK.glass);
    m.box(0, deckY + 0.45, cz - 1.4, W * 1.3, 0.5, 0.8, VK.trim); // bench
  }
  if (spec.tower) { // fishing T-top
    for (const sx of [-1, 1]) m.box(sx * 0.6, deckY + 1.3, cz, 0.06, 2.6, 0.06, VK.chrome);
    m.col = [0.2, 0.3, 0.45]; m.box(0, deckY + 2.6, cz - 0.2, 1.8, 0.08, 2.2, VK.color); m.col = [1, 1, 1];
  }
  if (spec.police) { m.box(-0.3, deckY + 2.0, cz, 0.45, 0.12, 0.22, VK.siren); m.box(0.3, deckY + 2.0, cz, 0.45, 0.12, 0.22, VK.siren); }
  // outboard engines
  if (!spec.decks) for (const sx of spec.L > 7 ? [-0.5, 0.5] : [0]) m.box(sx, deckY - 0.4, -L / 2 - 0.25, 0.45, 1.3, 0.5, VK.trim);
  // nav lights
  m.box(W * 0.9, deckY + 0.05, L * 0.2, 0.08, 0.08, 0.08, VK.headlight);
  m.box(-W * 0.9, deckY + 0.05, L * 0.2, 0.08, 0.08, 0.08, VK.taillight);
  return m.build();
}

// ---------- aircraft ----------
export const AIR_TYPES = {
  heli: { name: 'Sea Sparrow', kind: 'heli', L: 11, mass: 1800, power: 1, maxSpeed: 62, seats: 4, paints: [0xf0f0f0, 0x1a1a1e, 0xd02040, 0x2060c0] },
  policeheli: { name: 'Air Unit', kind: 'heli', L: 12, mass: 2200, power: 1, maxSpeed: 66, seats: 4, police: true, paints: [0x101418] },
  seaplane: { name: 'Pelican Floatplane', kind: 'plane', L: 10, mass: 1400, power: 1, maxSpeed: 70, minSpeed: 22, seats: 4, floats: true, paints: [0xf4f0e0, 0xd84a2a, 0x2a6ad8] },
  stunt: { name: 'Hummingbird', kind: 'plane', L: 7, mass: 700, power: 1, maxSpeed: 82, minSpeed: 20, seats: 1, paints: [0xff2a2a, 0x2a2aff, 0xffd020] },
};

function buildHeli(spec) {
  const m = new MB();
  const s = spec.L / 11;
  const rings = [];
  const st = [[-1.8, 0.5, 0.3, 1.4], [-0.8, 0.85, 0.05, 2.0], [0.8, 0.85, 0.05, 2.0], [1.8, 0.62, 0.25, 1.7], [2.4, 0.3, 0.6, 1.3]];
  for (const [z, w, y0, y1] of st) rings.push(ring(z * s, w * s, y0 * s, y1 * s, 0.25 * s, 0.1 * s));
  m.loft(rings, (nx, ny, nz, i, r) => ((r >= 2 && ny > -0.3 && nz > -0.2) || (r === 1 && (i === 3 || i === 8) && ny > -0.2) ? VK.glass : VK.paint));
  // tail boom
  m.loft([ring(-1.8 * s, 0.32 * s, 0.9 * s, 1.5 * s, 0.1, 0), ring(-6.2 * s, 0.12 * s, 1.25 * s, 1.5 * s, 0.05, 0)], VK.paint);
  m.fquad([0, 1.4 * s, -5.6 * s], [0, 1.4 * s, -6.4 * s], [0, 2.6 * s, -6.6 * s], [0, 2.4 * s, -6.0 * s], VK.paint);
  m.box(0, 2.1 * s, -0.4 * s, 0.6 * s, 0.4 * s, 1.4 * s, VK.trim); // mast
  for (const sx of [-1, 1]) { // skids
    m.box(sx * 0.9 * s, 0.0, 0, 0.08 * s, 0.08 * s, 3.4 * s, VK.chrome);
    m.box(sx * 0.9 * s, 0.15 * s, -0.7 * s, 0.06, 0.3 * s, 0.06, VK.chrome); m.box(sx * 0.9 * s, 0.15 * s, 0.8 * s, 0.06, 0.3 * s, 0.06, VK.chrome);
  }
  if (spec.police) { m.box(0, 0.05, 1.6 * s, 0.3, 0.3, 0.3, VK.headlight); m.box(0, 0.2 * s, 0.2 * s, 1.0 * s, 0.1, 0.3, VK.siren); }
  m.box(0, 1.6 * s, -6.3 * s, 0.05, 0.05, 0.05, VK.taillight);
  return m.build();
}
function buildRotor(len, blades = 4) {
  const m = new MB();
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const P = (x, z) => [x * c - z * s, 0, x * s + z * c];
    m.fquad(P(0.1, -0.14), P(len, -0.12), P(len, 0.12), P(0.1, 0.14), VK.rotor);
  }
  m.box(0, 0, 0, 0.35, 0.2, 0.35, VK.trim);
  return m.build();
}
function buildPlane(spec) {
  const m = new MB();
  const s = spec.L / 10;
  const st = [[-5, 0.12, 1.3, 1.6], [-3, 0.5, 0.9, 1.8], [0, 0.62, 0.6, 2.0], [1.6, 0.62, 0.62, 2.0], [3.2, 0.55, 0.8, 1.6], [3.9, 0.3, 1.0, 1.4]];
  const rings = st.map(([z, w, y0, y1]) => ring(z * s, w * s, y0 * s, y1 * s, 0.2 * s, 0.1 * s));
  m.loft(rings, (nx, ny, nz, i, r) => (r === 2 && ny > 0.2 ? VK.glass : r === 1 && ny > 0.3 && nz > 0 ? VK.glass : VK.paint));
  const wy = 2.05 * s;
  m.box(0, wy, 1.2 * s, 11 * s, 0.14 * s, 1.5 * s, VK.color); // high wing
  m.box(0, 1.6 * s, -4.6 * s, 3.6 * s, 0.08, 0.9 * s, VK.color);
  m.fquad([0, 1.6 * s, -4.2 * s], [0, 1.6 * s, -5.2 * s], [0, 3.0 * s, -5.3 * s], [0, 2.9 * s, -4.7 * s], VK.color);
  for (const sx of [-1, 1]) m.box(sx * 1.6 * s, wy - 0.6 * s, 0.9 * s, 0.06, 1.2 * s, 0.1, VK.chrome);
  if (spec.floats) for (const sx of [-1, 1]) {
    m.loft([ring(-2.4 * s, 0.05, -0.2 * s, 0.0, 0.03, 0), ring(-1.6 * s, 0.25 * s, -0.25 * s, 0.25 * s, 0.1, 0), ring(2.0 * s, 0.25 * s, -0.25 * s, 0.25 * s, 0.1, 0), ring(3.0 * s, 0.08 * s, 0.0, 0.2 * s, 0.03, 0)].map((r) => r.map((p) => [p[0] + sx * 1.3 * s, p[1], p[2]])), VK.trim);
    m.box(sx * 1.3 * s, 0.45 * s, 0.2 * s, 0.08, 0.6 * s, 0.08, VK.chrome); m.box(sx * 1.3 * s, 0.45 * s, 1.6 * s, 0.08, 0.6 * s, 0.08, VK.chrome);
  } else {
    for (const sx of [-1, 1]) m.box(sx * 0.9 * s, 0.3 * s, 1.0 * s, 0.1, 0.6 * s, 0.1, VK.chrome);
  }
  m.box(5.5 * s, wy, 1.2 * s, 0.1, 0.1, 0.1, VK.headlight); m.box(-5.5 * s, wy, 1.2 * s, 0.1, 0.1, 0.1, VK.taillight);
  return m.build();
}

// ---------- registry ----------
let _cache = null;
export function getModels() {
  if (_cache) return _cache;
  const models = {};
  for (const [k, spec] of Object.entries(CAR_TYPES)) models[k] = { type: 'car', spec, geo: buildCar(spec) };
  for (const [k, spec] of Object.entries(BOAT_TYPES)) models[k] = { type: 'boat', spec, geo: buildBoat(spec) };
  for (const [k, spec] of Object.entries(AIR_TYPES)) models[k] = { type: spec.kind, spec, geo: spec.kind === 'heli' ? buildHeli(spec) : buildPlane(spec) };
  _cache = { models, wheel: buildWheel(), rotor: buildRotor(5.6), tailRotor: buildRotor(1.0, 2), prop: buildRotor(1.1, 2) };
  return _cache;
}
