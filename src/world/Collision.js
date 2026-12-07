// Static collision world: building boxes, circles (trunks, poles), wall segments (bridge rails),
// drivable deck surfaces (bridges, viaducts) and raycasts.
import { WORLD } from './gen/layout.js';

const CELL = 32;

export class CollisionWorld {
  constructor(heightSampler) {
    this.heightAt = heightSampler;
    this.boxes = [];   // {x,z,hx,hz,c,s,y0,y1,tag}
    this.circles = []; // {x,z,r,y0,y1}
    this.walls = [];   // {ax,az,bx,bz,y0,y1}
    this.decks = [];   // {ax,ay,az,bx,by,bz,hw}
    this.grid = new Map();
    this.deckGrid = new Map();
  }
  _key(i, j) { return i * 73856093 ^ j * 19349663; }
  _insert(map, x0, z0, x1, z1, item) {
    const i0 = Math.floor(x0 / CELL), i1 = Math.floor(x1 / CELL), j0 = Math.floor(z0 / CELL), j1 = Math.floor(z1 / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = this._key(i, j); let a = map.get(k); if (!a) map.set(k, (a = [])); a.push(item);
    }
  }
  addBox(x, z, w, d, rot, y0, y1, tag = null) {
    const c = Math.cos(rot), s = Math.sin(rot), hx = w / 2, hz = d / 2;
    const ex = Math.abs(c) * hx + Math.abs(s) * hz, ez = Math.abs(s) * hx + Math.abs(c) * hz;
    const b = { k: 0, x, z, hx, hz, c, s, y0, y1, tag };
    this.boxes.push(b);
    this._insert(this.grid, x - ex, z - ez, x + ex, z + ez, b);
    return b;
  }
  addCircle(x, z, r, y0, y1) {
    const o = { k: 1, x, z, r, y0, y1 };
    this.circles.push(o);
    this._insert(this.grid, x - r, z - r, x + r, z + r, o);
  }
  addWall(ax, az, bx, bz, y0, y1) {
    const o = { k: 2, ax, az, bx, bz, y0, y1 };
    this.walls.push(o);
    this._insert(this.grid, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), o);
  }
  addDeck(ax, ay, az, bx, by, bz, hw) {
    const o = { ax, ay, az, bx, by, bz, hw };
    this.decks.push(o);
    this._insert(this.deckGrid, Math.min(ax, bx) - hw, Math.min(az, bz) - hw, Math.max(ax, bx) + hw, Math.max(az, bz) + hw, o);
  }
  query(x, z) { return this.grid.get(this._key(Math.floor(x / CELL), Math.floor(z / CELL))); }

  // Highest drivable surface at (x,z) not more than `step` above yRef.
  // Returns {y, deck:boolean, water:boolean}
  surface(x, z, yRef = 1e9, step = 1.6, out = { y: 0, deck: false, water: false, terrain: 0 }) {
    const th = this.heightAt(x, z);
    out.terrain = th;
    let best = th, deck = false;
    const list = this.deckGrid.get(this._key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (list) {
      for (const d of list) {
        const vx = d.bx - d.ax, vz = d.bz - d.az, L2 = vx * vx + vz * vz || 1;
        let t = ((x - d.ax) * vx + (z - d.az) * vz) / L2;
        if (t < -0.02 || t > 1.02) continue;
        t = Math.min(1, Math.max(0, t));
        const px = d.ax + vx * t - x, pz = d.az + vz * t - z;
        if (px * px + pz * pz > d.hw * d.hw) continue;
        const y = d.ay + (d.by - d.ay) * t;
        if (y <= yRef + step && y > best) { best = y; deck = true; }
      }
    }
    out.y = best; out.deck = deck; out.water = !deck && th < 0;
    return out;
  }

  // Resolve a circle against static geometry. Returns total push (px,pz) and contact normal.
  collideCircle(x, z, y, r, height = 1.8, out = { px: 0, pz: 0, nx: 0, nz: 0, hit: false }) {
    out.px = 0; out.pz = 0; out.nx = 0; out.nz = 0; out.hit = false;
    const seen = this._seen || (this._seen = new Set());
    seen.clear();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = this.grid.get(this._key(Math.floor((x + a * r) / CELL), Math.floor((z + b * r) / CELL)));
      if (!list) continue;
      for (const o of list) {
        if (seen.has(o)) continue; seen.add(o);
        if (y + height < o.y0 || y > o.y1) continue;
        let nx = 0, nz = 0, pen = 0;
        if (o.k === 0) {
          const dx = x + out.px - o.x, dz = z + out.pz - o.z;
          const lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
          const cx = Math.max(-o.hx, Math.min(o.hx, lx)), cz = Math.max(-o.hz, Math.min(o.hz, lz));
          let ddx = lx - cx, ddz = lz - cz;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 > r * r) continue;
          if (d2 < 1e-8) { // center inside box: push out along smallest axis
            const px = o.hx - Math.abs(lx), pz = o.hz - Math.abs(lz);
            if (px < pz) { ddx = Math.sign(lx) || 1; ddz = 0; pen = px + r; } else { ddx = 0; ddz = Math.sign(lz) || 1; pen = pz + r; }
          } else { const d = Math.sqrt(d2); ddx /= d; ddz /= d; pen = r - d; }
          nx = ddx * o.c - ddz * o.s; nz = ddx * o.s + ddz * o.c;
        } else if (o.k === 1) {
          const dx = x + out.px - o.x, dz = z + out.pz - o.z, d = Math.hypot(dx, dz), rr = r + o.r;
          if (d > rr || d < 1e-6) continue;
          nx = dx / d; nz = dz / d; pen = rr - d;
        } else {
          const vx = o.bx - o.ax, vz = o.bz - o.az, L2 = vx * vx + vz * vz || 1;
          const px = x + out.px, pz = z + out.pz;
          let t = ((px - o.ax) * vx + (pz - o.az) * vz) / L2; t = Math.max(0, Math.min(1, t));
          const dx = px - (o.ax + vx * t), dz = pz - (o.az + vz * t), d = Math.hypot(dx, dz);
          if (d > r || d < 1e-6) continue;
          nx = dx / d; nz = dz / d; pen = r - d;
        }
        out.px += nx * pen; out.pz += nz * pen; out.nx += nx; out.nz += nz; out.hit = true;
      }
    }
    if (out.hit) { const L = Math.hypot(out.nx, out.nz) || 1; out.nx /= L; out.nz /= L; }
    return out;
  }

  // Ray vs boxes (as 3D AABB/OBB prisms) and terrain. Returns distance or Infinity.
  raycast(ox, oy, oz, dx, dy, dz, maxDist, out = { t: Infinity, nx: 0, ny: 0, nz: 0, obj: null }) {
    out.t = Infinity; out.obj = null;
    const step = CELL * 0.5;
    const seen = this._rseen || (this._rseen = new Set()); seen.clear();
    for (let s = 0; s <= maxDist + step; s += step) {
      const px = ox + dx * s, pz = oz + dz * s;
      for (let a = -1; a <= 1; a += 2) {
        const list = this.grid.get(this._key(Math.floor((px + a * 4) / CELL), Math.floor((pz + a * 4) / CELL)));
        if (!list) continue;
        for (const o of list) {
          if (o.k !== 0 || seen.has(o)) continue; seen.add(o);
          // transform to box space
          const rx = ox - o.x, rz = oz - o.z;
          const lox = rx * o.c + rz * o.s, loz = -rx * o.s + rz * o.c;
          const ldx = dx * o.c + dz * o.s, ldz = -dx * o.s + dz * o.c;
          let tmin = 0, tmax = maxDist, n = 0;
          const slab = (o0, d0, mn, mx, axis) => {
            if (Math.abs(d0) < 1e-9) return o0 >= mn && o0 <= mx;
            let t1 = (mn - o0) / d0, t2 = (mx - o0) / d0, ax = axis;
            if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; ax = -axis; }
            if (t1 > tmin) { tmin = t1; n = ax; }
            if (t2 < tmax) tmax = t2;
            return tmin <= tmax;
          };
          if (!slab(lox, ldx, -o.hx, o.hx, -1)) continue;
          if (!slab(oy, dy, o.y0, o.y1, -2)) continue;
          if (!slab(loz, ldz, -o.hz, o.hz, -3)) continue;
          if (tmin < out.t && tmin > 0) {
            out.t = tmin; out.obj = o;
            const ax = Math.abs(n);
            const sg = -Math.sign(ax === 1 ? ldx : ax === 2 ? dy : ldz);
            const lnx = ax === 1 ? sg : 0, lnz = ax === 3 ? sg : 0;
            out.nx = lnx * o.c - lnz * o.s; out.nz = lnx * o.s + lnz * o.c; out.ny = ax === 2 ? sg : 0;
          }
        }
      }
      if (out.t < s) break;
    }
    // terrain march (coarse)
    const tEnd = Math.min(out.t, maxDist);
    for (let s = 0.5; s < tEnd; s += 2) {
      const px = ox + dx * s, py = oy + dy * s, pz = oz + dz * s;
      const h = Math.max(this.heightAt(px, pz), WORLD.seaLevel - 0.5);
      if (py < h) { out.t = s; out.obj = 'terrain'; out.nx = 0; out.ny = 1; out.nz = 0; break; }
    }
    return out;
  }
}
