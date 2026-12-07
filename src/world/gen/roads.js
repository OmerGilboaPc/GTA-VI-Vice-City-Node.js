// Road network generation: city grid, island grid, highway, expressway, causeways, rural roads.
import { WORLD, GRID, ISLAND_AVENUES, ISLAND_STREET_Z, HIGHWAY_X, VIADUCT, EXPRESSWAY_Z, ZONE_IDS, isMajorAvenue, isMajorStreet } from './layout.js';
import { WATER, GROUND } from './terrain.js';
import { clamp, lerp } from '../../core/math.js';

export const ROAD_TYPES = {
  street: { lanes: 1, width: 10, speed: 14, sidewalk: 3.5 },
  avenue: { lanes: 2, width: 16, speed: 17, sidewalk: 4 },
  highway: { lanes: 3, width: 24, speed: 30, sidewalk: 0 },
  causeway: { lanes: 2, width: 16, speed: 22, sidewalk: 2.5 },
  rural: { lanes: 1, width: 9, speed: 20, sidewalk: 0 },
  service: { lanes: 1, width: 8, speed: 10, sidewalk: 0 },
};

export function makeSampler(arr) {
  const { gw, gh, res, minX, minZ } = WORLD;
  return function (x, z) {
    const fx = clamp((x - minX) / res, 0, gw - 1.001), fz = clamp((z - minZ) / res, 0, gh - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * gw + i;
    const a = arr[k], b = arr[k + 1], c = arr[k + gw], d = arr[k + gw + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
}

export function generateRoads(T) {
  const { gw, res, minX, minZ } = WORLD;
  const hAt = makeSampler(T.height);
  const idx = (x, z) => Math.round((z - minZ) / res) * gw + Math.round((x - minX) / res);
  const zoneAt = (x, z) => T.zone[idx(x, z)];
  const waterAt = (x, z) => T.waterType[idx(x, z)];
  const sdAt = (x, z) => T.sd[idx(x, z)];

  const nodes = [], roads = [];
  const nodeMap = new Map();
  function getNode(x, z, y, tag = 'g') {
    const key = `${Math.round(x * 2)},${Math.round(z * 2)},${tag}`;
    let n = nodeMap.get(key);
    if (!n) {
      n = { id: nodes.length, x, y: y ?? Math.max(hAt(x, z), 0.5), z, edges: [], signal: false, deck: tag !== 'g' };
      nodes.push(n); nodeMap.set(key, n);
    }
    return n;
  }
  const findNode = (x, z, tag = 'g') => nodeMap.get(`${Math.round(x * 2)},${Math.round(z * 2)},${tag}`);

  const gridExcluded = new Set([ZONE_IDS.airport, ZONE_IDS.swamp, ZONE_IDS.rural, ZONE_IDS.none, ZONE_IDS.keys, ZONE_IDS.sandbar]);
  const groundOK = (x, z) => sdAt(x, z) > 6 && !gridExcluded.has(zoneAt(x, z));

  // Builds a 3D profile for a road polyline. Returns pts [x,y,z,...] and deck flags.
  function profile(ctrl, opts = {}) {
    const step = 8;
    const pts2 = [];
    for (let s = 0; s + 1 < ctrl.length; s++) {
      const [ax, az] = ctrl[s], [bx, bz] = ctrl[s + 1];
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / step));
      for (let i = 0; i < n; i++) pts2.push([lerp(ax, bx, i / n), lerp(az, bz, i / n)]);
    }
    pts2.push(ctrl[ctrl.length - 1]);
    const n = pts2.length;
    const ys = new Float32Array(n), hs = new Float32Array(n), dist = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const [x, z] = pts2[i];
      if (i > 0) dist[i] = dist[i - 1] + Math.hypot(x - pts2[i - 1][0], z - pts2[i - 1][1]);
      const h = hAt(x, z); hs[i] = h;
      ys[i] = h < 0.9 ? (opts.deck ?? 4.5) : h;
      if (opts.minY) ys[i] = Math.max(ys[i], opts.minY(x, z, dist[i]));
    }
    // smooth ground noise
    const sm = Float32Array.from(ys);
    for (let i = 1; i < n - 1; i++) sm[i] = (ys[i - 1] + ys[i] * 2 + ys[i + 1]) / 4;
    for (let i = 0; i < n; i++) ys[i] = sm[i];
    if (opts.bumps) for (const b of opts.bumps) {
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(pts2[i][0] - b[0], pts2[i][1] - b[1]);
        if (d < b[2]) ys[i] += b[3] * Math.cos((d / b[2]) * Math.PI / 2) ** 2;
      }
    }
    const grade = opts.grade ?? 0.07;
    if (opts.y0 !== undefined) ys[0] = opts.y0;
    if (opts.y1 !== undefined) ys[n - 1] = opts.y1;
    for (let i = 1; i < n; i++) ys[i] = Math.max(ys[i], ys[i - 1] - grade * (dist[i] - dist[i - 1]));
    for (let i = n - 2; i >= 0; i--) ys[i] = Math.max(ys[i], ys[i + 1] - grade * (dist[i + 1] - dist[i]));
    if (opts.y0 !== undefined) ys[0] = opts.y0;
    if (opts.y1 !== undefined) ys[n - 1] = opts.y1;
    const pts = new Float32Array(n * 3), deck = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      pts[i * 3] = pts2[i][0]; pts[i * 3 + 1] = ys[i]; pts[i * 3 + 2] = pts2[i][1];
      deck[i] = (ys[i] > hs[i] + 0.6 || hs[i] < 0.6) ? 1 : 0;
    }
    return { pts, deck, length: dist[n - 1] };
  }

  function addRoad(a, b, ctrl, type, opts = {}) {
    const spec = ROAD_TYPES[type];
    const pr = profile(ctrl, { ...opts, y0: a.y, y1: b.y });
    const r = {
      id: roads.length, a: a.id, b: b.id, type, lanes: opts.lanes ?? spec.lanes, width: opts.width ?? spec.width,
      speed: spec.speed, sidewalk: opts.sidewalk ?? spec.sidewalk, pts: pr.pts, deck: pr.deck, length: pr.length,
      name: opts.name || '', hasDeck: pr.deck.some((d) => d), zone: zoneAt(ctrl[0][0], ctrl[0][1]),
    };
    roads.push(r); a.edges.push(r.id); b.edges.push(r.id);
    return r;
  }

  // ---------------- mainland grid ----------------
  const avenues = [], streets = [];
  for (let x = GRID.avenueX0; x <= GRID.avenueX1; x += GRID.step) avenues.push(x);
  for (let z = GRID.streetZ0; z <= GRID.streetZ1; z += GRID.step) streets.push(z);
  const inViaduct = (z) => z > VIADUCT.z0 && z < VIADUCT.z1;

  function segValid(ax, az, bx, bz, allowRiver) {
    let crossesRiver = false;
    for (let i = 0; i <= 12; i++) {
      const x = lerp(ax, bx, i / 12), z = lerp(az, bz, i / 12);
      if (groundOK(x, z)) continue;
      if (allowRiver && waterAt(x, z) === WATER.river && i > 0 && i < 12) { crossesRiver = true; continue; }
      if (allowRiver && sdAt(x, z) > -60 && sdAt(x, z) <= 6 && i > 0 && i < 12 && !gridExcluded.has(zoneAt(x, z))) continue; // river banks
      return 0;
    }
    return crossesRiver ? 2 : 1;
  }

  // avenues (N-S)
  for (const x of avenues) {
    if (x === HIGHWAY_X) continue;
    for (let s = 0; s + 1 < streets.length; s++) {
      const z0 = streets[s], z1 = streets[s + 1];
      const v = segValid(x, z0, x, z1, true);
      if (!v) continue;
      const a = getNode(x, z0), b = getNode(x, z1);
      addRoad(a, b, [[x, z0], [x, z1]], isMajorAvenue(x) ? 'avenue' : 'street', { deck: 5, grade: 0.09 });
    }
  }
  // streets (E-W)
  for (const z of streets) {
    for (let s = 0; s + 1 < avenues.length; s++) {
      const x0 = avenues[s], x1 = avenues[s + 1];
      const v = segValid(x0, z, x1, z, false);
      if (!v) continue;
      const a = getNode(x0, z), b = getNode(x1, z);
      addRoad(a, b, [[x0, z], [x1, z]], isMajorStreet(z) ? 'avenue' : 'street');
    }
  }

  // ---------------- highway (Solara Expressway, N-S) ----------------
  const hwNodes = [];
  for (const z of streets) {
    if (inViaduct(z)) continue;
    if (!groundOK(HIGHWAY_X, z) && !(z > -4700 && z < 2800 && sdAt(HIGHWAY_X, z) > 0)) continue;
    hwNodes.push(getNode(HIGHWAY_X, z));
  }
  const junction = getNode(HIGHWAY_X, EXPRESSWAY_Z, VIADUCT.height + hAt(HIGHWAY_X, EXPRESSWAY_Z), 'd');
  let viaductInserted = false;
  for (let i = 0; i + 1 < hwNodes.length; i++) {
    const a = hwNodes[i], b = hwNodes[i + 1];
    if (a.z <= VIADUCT.z0 && b.z >= VIADUCT.z1 && !viaductInserted) {
      viaductInserted = true;
      const minY = (x, z) => (z > VIADUCT.z0 + 140 && z < VIADUCT.z1 - 140 ? VIADUCT.height + 2 : 0);
      addRoad(a, junction, [[a.x, a.z], [HIGHWAY_X, EXPRESSWAY_Z]], 'highway', { minY, grade: 0.065, name: 'Solara Expressway' });
      addRoad(junction, b, [[HIGHWAY_X, EXPRESSWAY_Z], [b.x, b.z]], 'highway', { minY, grade: 0.065, name: 'Solara Expressway' });
      continue;
    }
    if (b.z - a.z > GRID.step + 1) continue;
    addRoad(a, b, [[a.x, a.z], [b.x, b.z]], 'highway', { name: 'Solara Expressway' });
  }

  // ---------------- expressway east over the bay ----------------
  const islandNode = (x, z) => getNode(x, z);
  {
    const end = islandNode(1625, -125);
    const ctrl = [[HIGHWAY_X, EXPRESSWAY_Z], [700, EXPRESSWAY_Z], [1460, EXPRESSWAY_Z], [1565, -160], [1625, -125]];
    addRoad(junction, end, ctrl, 'causeway', {
      minY: (x) => (x < 780 ? VIADUCT.height + 2 : 0), deck: 5, bumps: [[1090, EXPRESSWAY_Z, 170, 11]], grade: 0.06,
      name: 'Sunrise Causeway', lanes: 2, width: 18, sidewalk: 0,
    });
  }

  // ---------------- island grid ----------------
  const islandOK = (x, z) => sdAt(x, z) > 5 && [ZONE_IDS.deco, ZONE_IDS.midbeach, ZONE_IDS.northbeach].includes(zoneAt(x, z));
  const iz = [];
  for (let z = ISLAND_STREET_Z.z0; z <= ISLAND_STREET_Z.z1; z += GRID.step) iz.push(z);
  const segOK = (ax, az, bx, bz, f) => { for (let i = 0; i <= 10; i++) if (!f(lerp(ax, bx, i / 10), lerp(az, bz, i / 10))) return false; return true; };
  for (const x of ISLAND_AVENUES) for (let s = 0; s + 1 < iz.length; s++) {
    if (!segOK(x, iz[s], x, iz[s + 1], islandOK)) continue;
    addRoad(getNode(x, iz[s]), getNode(x, iz[s + 1]), [[x, iz[s]], [x, iz[s + 1]]], x === 1875 ? 'avenue' : 'street', { name: x === 1990 ? 'Ocean Drive' : x === 1875 ? 'Coral Avenue' : '' });
  }
  for (const z of iz) for (let s = 0; s + 1 < ISLAND_AVENUES.length; s++) {
    const x0 = ISLAND_AVENUES[s], x1 = ISLAND_AVENUES[s + 1];
    if (!segOK(x0, z, x1, z, islandOK)) continue;
    addRoad(getNode(x0, z), getNode(x1, z), [[x0, z], [x1, z]], 'street');
  }

  // ---------------- causeways ----------------
  function eastMostNode(z) {
    let best = null;
    for (const n of nodes) if (!n.deck && Math.abs(n.z - z) < 1 && n.x <= 700 && n.x > -400 && n.edges.length && (!best || n.x > best.x)) best = n;
    return best;
  }
  const causeways = [
    { z: -2375, name: 'Northgate Causeway', bumps: [[1080, -2375, 140, 9]] },
    { z: -1375, name: 'Isles Causeway', bumps: [[1050, -1375, 50, 3], [1250, -1375, 50, 3]] },
    { z: 875, name: 'Sunset Causeway', bumps: [[1150, 875, 150, 10]] },
  ];
  for (const c of causeways) {
    const a = eastMostNode(c.z), b = findNode(1625, c.z);
    if (!a || !b) continue;
    addRoad(a, b, [[a.x, c.z], [b.x, c.z]], 'causeway', { deck: 3.5, bumps: c.bumps, grade: 0.06, name: c.name });
  }
  // Port Island
  {
    const a = eastMostNode(500);
    if (a) {
      const p0 = getNode(840, 500), p1 = getNode(1220, 500), pn = getNode(1000, 300), ps = getNode(1000, 640);
      addRoad(a, p0, [[a.x, 500], [840, 500]], 'avenue', { deck: 6, grade: 0.07, name: 'Port Bridge' });
      addRoad(p0, getNode(1000, 500), [[840, 500], [1000, 500]], 'service', { width: 12 });
      addRoad(getNode(1000, 500), p1, [[1000, 500], [1220, 500]], 'service', { width: 12 });
      addRoad(pn, getNode(1000, 500), [[1000, 300], [1000, 500]], 'service', { width: 12 });
      addRoad(getNode(1000, 500), ps, [[1000, 500], [1000, 640]], 'service', { width: 12 });
    }
  }
  // Mansion island bridge
  {
    const a = findNode(1875, 1250);
    if (a) addRoad(a, getNode(1830, 1700), [[1875, 1250], [1860, 1450], [1830, 1700]], 'street', { deck: 4, bumps: [[1855, 1500, 60, 3]], name: 'Hibiscus Bridge' });
  }

  // ---------------- the Keys overseas highway ----------------
  {
    let start = null;
    for (const n of hwNodes) if (!start || n.z > start.z) start = n;
    if (start) {
      const keyPts = [[300, 3150], [760, 3410], [1260, 3710], [1720, 4010], [2280, 4420]];
      let prev = start, prevPt = [start.x, start.z];
      const legs = [
        [[-400, 2700], [-120, 2840], [300, 3150]],
        [[760, 3410]], [[1260, 3710]], [[1720, 4010]], [[2280, 4420]],
      ];
      for (let i = 0; i < legs.length; i++) {
        const target = keyPts[i];
        const n = getNode(target[0], target[1]);
        const ctrl = [prevPt, ...legs[i]];
        const bumps = i === 2 ? [[1010, 3560, 150, 14]] : [];
        addRoad(prev, n, ctrl, 'causeway', { deck: 5.5, bumps, grade: 0.05, lanes: 1, width: 11, sidewalk: 0, name: 'Overseas Highway' });
        prev = n; prevPt = target;
      }
      // short local roads on each key
      for (const [kx, kz] of keyPts) {
        const n = findNode(kx, kz);
        const dir = [Math.cos(0.5 + Math.PI / 2), Math.sin(0.5 + Math.PI / 2)];
        for (const sgn of [-1, 1]) {
          const ex = kx + dir[0] * 95 * sgn, ez = kz + dir[1] * 95 * sgn;
          if (sdAt(ex, ez) > 4) addRoad(n, getNode(ex, ez), [[kx, kz], [ex, ez]], 'service', { name: 'Key Lane' });
        }
      }
    }
  }

  // ---------------- rural roads ----------------
  function ruralRoad(fromNode, ctrl, name, type = 'rural', deck = 1.8) {
    if (!fromNode) return null;
    const last = ctrl[ctrl.length - 1];
    const b = getNode(last[0], last[1]);
    addRoad(fromNode, b, [[fromNode.x, fromNode.z], ...ctrl], type, { deck, grade: 0.08, name });
    return b;
  }
  const westNode = (z) => { let best = null; for (const n of nodes) if (!n.deck && Math.abs(n.z - z) < 1 && n.edges.length && (!best || n.x < best.x)) best = n; return best; };
  const termN = ruralRoad(westNode(-500), [[-2000, -500], [-2160, -500]], 'Airport Road', 'avenue');
  const termS = termN && ruralRoad(termN, [[-2160, -100]], 'Terminal Loop', 'avenue');
  const termNN = termN && ruralRoad(termN, [[-2160, -1100], [-2160, -1900]], 'Terminal Loop', 'avenue');
  const ruralN = termNN && ruralRoad(termNN, [[-2200, -2500], [-2500, -3100], [-2700, -3350]], 'Sawgrass Road');
  if (ruralN) {
    ruralRoad(westNode(-3125) || westNode(-3000), [[-2100, -3125], [-2400, -3330], [-2700, -3350]], 'Speedway Road');
    ruralRoad(ruralN, [[-3000, -3600], [-3300, -3900], [-3400, -4300]], 'Old Gulf Road');
  }
  const sw = ruralRoad(westNode(1125), [[-2100, 1125], [-2400, 1180], [-2700, 1250]], 'Gator Trail', 'rural', 1.4);
  if (sw) ruralRoad(sw, [[-2950, 1500], [-3200, 1900], [-3350, 2400]], 'Gator Trail', 'rural', 1.4);
  if (termS) ruralRoad(termS, [[-2160, 150], [-2300, 450], [-2400, 800], [-2700, 1250]], 'Swamp Connector', 'rural', 1.4);

  // ---------------- signals & cleanup ----------------
  for (const n of nodes) {
    if (n.edges.length >= 3 && !n.deck) {
      const z = zoneAt(n.x, n.z);
      n.signal = ![ZONE_IDS.suburbs, ZONE_IDS.isles, ZONE_IDS.keys, ZONE_IDS.swamp, ZONE_IDS.rural].includes(z);
      n.signalPhase = ((Math.round(n.x / 125) + Math.round(n.z / 125)) & 1) * 0.5;
    }
  }

  // stamp terrain flat under ground roads and mark tarmac
  for (const r of roads) {
    const n = r.pts.length / 3, half = r.width / 2;
    for (let i = 0; i + 1 < n; i++) {
      if (r.deck[i] && r.deck[i + 1]) continue;
      const ax = r.pts[i * 3], ay = r.pts[i * 3 + 1], az = r.pts[i * 3 + 2];
      const bx = r.pts[i * 3 + 3], by = r.pts[i * 3 + 4], bz = r.pts[i * 3 + 5];
      const pad = half + r.sidewalk + 8;
      const i0 = Math.floor((Math.min(ax, bx) - pad - minX) / res), i1 = Math.ceil((Math.max(ax, bx) + pad - minX) / res);
      const j0 = Math.floor((Math.min(az, bz) - pad - minZ) / res), j1 = Math.ceil((Math.max(az, bz) + pad - minZ) / res);
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        if (ii < 0 || j < 0 || ii >= gw || j >= WORLD.gh) continue;
        const x = minX + ii * res, z = minZ + j * res;
        let t = clamp(((x - ax) * vx + (z - az) * vz) / L2, 0, 1);
        const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
        if (d > pad) continue;
        const k = j * gw + ii;
        if (T.height[k] < 0.2 && (r.deck[i] || r.deck[i + 1])) continue;
        const ry = lerp(ay, by, t) - 0.12;
        const w = d < half + r.sidewalk + 1 ? 1 : 1 - (d - half - r.sidewalk - 1) / 7;
        T.height[k] = lerp(T.height[k], ry, w);
        if (d < half + r.sidewalk + 2 && T.ground[k] !== GROUND.sand) T.ground[k] = GROUND.pavement;
      }
    }
  }

  return { nodes, roads };
}
