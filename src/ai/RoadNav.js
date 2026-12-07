// Road-graph navigation helpers shared by traffic, pedestrians, police and GPS.
import { clamp } from '../core/math.js';

export const SIGNAL_CYCLE = 30;
export function signalState(node, axis, time) {
  const t = ((time / SIGNAL_CYCLE + node.signalPhase + axis * 0.5) % 1 + 1) % 1;
  return t < 0.4 ? 0 : t < 0.5 ? 1 : 2; // 0 green, 1 yellow, 2 red
}

export class RoadNav {
  constructor(world) {
    this.world = world;
    const R = world.R;
    this.roads = R.roads; this.nodes = R.nodes;
    for (const r of R.roads) {
      const n = r.pts.length / 3, cum = new Float32Array(n);
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(r.pts[i * 3] - r.pts[i * 3 - 3], r.pts[i * 3 + 2] - r.pts[i * 3 - 1]);
      r.cum = cum; r.len = cum[n - 1];
      r.laneW = (r.width / 2) / Math.max(1, r.lanes);
    }
    for (const nd of R.nodes) {
      let hw = 0; for (const e of nd.edges) hw = Math.max(hw, R.roads[e].width / 2);
      nd.half = hw;
    }
    for (const r of R.roads) { r.trimA = this.nodes[r.a].edges.length > 1 ? this.nodes[r.a].half + 1.5 : 0; r.trimB = this.nodes[r.b].edges.length > 1 ? this.nodes[r.b].half + 1.5 : 0; }
  }

  // Point on a road at arc length s (measured from node a), with tangent (a->b)
  at(r, s, out = {}) {
    const cum = r.cum, n = cum.length, P = r.pts;
    s = clamp(s, 0, r.len);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const seg = cum[hi] - cum[lo] || 1, t = (s - cum[lo]) / seg;
    const ax = P[lo * 3], ay = P[lo * 3 + 1], az = P[lo * 3 + 2], bx = P[hi * 3], by = P[hi * 3 + 1], bz = P[hi * 3 + 2];
    out.x = ax + (bx - ax) * t; out.y = ay + (by - ay) * t; out.z = az + (bz - az) * t;
    const L = Math.hypot(bx - ax, bz - az) || 1;
    out.tx = (bx - ax) / L; out.tz = (bz - az) / L; out.slope = (by - ay) / L;
    return out;
  }

  // Lane position for travel direction dir (+1 a->b, -1 b->a), distance d travelled from the start node
  lanePos(r, dir, d, lane, out = {}, extra = 0) {
    const s = dir > 0 ? d : r.len - d;
    this.at(r, s, out);
    const tx = out.tx * dir, tz = out.tz * dir;
    const off = (lane + 0.5) * r.laneW + extra;
    out.x += -tz * off; out.z += tx * off; // right-hand traffic
    out.tx = tx; out.tz = tz; out.slope *= dir;
    return out;
  }

  // nearest road point (any road) within radius
  nearest(x, z, maxR = 60, filter = null) {
    const w = this.world;
    let best = null, bd = maxR * maxR;
    const keys = new Set();
    for (const [ox, oz] of [[0, 0], [maxR, 0], [-maxR, 0], [0, maxR], [0, -maxR]]) keys.add(w.chunkKey(x + ox, z + oz));
    for (const k of keys) for (const r of w.chunkRoads[k]) {
      if (filter && !filter(r)) continue;
      const P = r.pts, n = P.length / 3;
      for (let i = 0; i + 1 < n; i++) {
        const ax = P[i * 3], az = P[i * 3 + 2], bx = P[i * 3 + 3], bz = P[i * 3 + 5];
        const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
        let t = ((x - ax) * vx + (z - az) * vz) / L2; t = clamp(t, 0, 1);
        const px = ax + vx * t, pz = az + vz * t, d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < bd) { bd = d; best = { r, s: r.cum[i] + Math.sqrt(L2) * t, x: px, z: pz, d: Math.sqrt(d) }; }
      }
    }
    return best;
  }

  // Pick a continuation road at node (avoid U-turns unless dead end)
  nextRoad(nodeId, fromRoad, rng, opts = {}) {
    const n = this.nodes[nodeId];
    const opts2 = n.edges.filter((e) => e !== fromRoad.id && (!opts.filter || opts.filter(this.roads[e])));
    if (!opts2.length) return fromRoad;
    // prefer going roughly straight
    const fromDir = this.exitDir(fromRoad, nodeId);
    let total = 0;
    const ws = opts2.map((e) => {
      const r = this.roads[e], d = this.entryDir(r, nodeId);
      const dot = fromDir[0] * d[0] + fromDir[1] * d[1];
      const w = (dot > 0.7 ? 2.2 : dot > -0.3 ? 1 : 0.15) * (r.type === 'service' ? 0.3 : 1);
      total += w; return w;
    });
    let x = rng() * total;
    for (let i = 0; i < opts2.length; i++) { x -= ws[i]; if (x <= 0) return this.roads[opts2[i]]; }
    return this.roads[opts2[0]];
  }
  // direction of travel when arriving at nodeId along road r
  exitDir(r, nodeId) {
    const P = r.pts, n = P.length / 3;
    if (r.b === nodeId) { const i = n - 2; const dx = P[i * 3 + 3] - P[i * 3], dz = P[i * 3 + 5] - P[i * 3 + 2], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L]; }
    const dx = P[0] - P[3], dz = P[2] - P[5], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L];
  }
  // direction of travel when leaving nodeId along road r
  entryDir(r, nodeId) { const d = this.exitDir(r, nodeId); return [-d[0], -d[1]]; }
  axisOf(dx, dz) { return Math.abs(dx) > Math.abs(dz) ? 0 : 1; }

  // A* shortest path over the graph (for GPS & police routing). Returns list of node ids.
  path(fromNode, toNode, maxIter = 20000) {
    const N = this.nodes, open = new Map([[fromNode, 0]]), g = new Map([[fromNode, 0]]), came = new Map();
    const h = (a) => Math.hypot(N[a].x - N[toNode].x, N[a].z - N[toNode].z);
    const f = new Map([[fromNode, h(fromNode)]]);
    let it = 0;
    while (open.size && it++ < maxIter) {
      let cur = null, cf = Infinity;
      for (const [k] of open) { const v = f.get(k); if (v < cf) { cf = v; cur = k; } }
      if (cur === toNode) { const out = [cur]; while (came.has(cur)) { cur = came.get(cur); out.push(cur); } return out.reverse(); }
      open.delete(cur);
      for (const e of N[cur].edges) {
        const r = this.roads[e], nb = r.a === cur ? r.b : r.a;
        const cost = g.get(cur) + r.len / (r.speed || 14);
        if (cost < (g.get(nb) ?? Infinity)) { came.set(nb, cur); g.set(nb, cost); f.set(nb, cost + h(nb) / 30); open.set(nb, 1); }
      }
    }
    return null;
  }
  nearestNode(x, z) {
    const nr = this.nearest(x, z, 300);
    if (!nr) { let best = 0, bd = Infinity; this.nodes.forEach((n, i) => { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (n.edges.length && d < bd) { bd = d; best = i; } }); return best; }
    const r = nr.r; return nr.s < r.len / 2 ? r.a : r.b;
  }
}
