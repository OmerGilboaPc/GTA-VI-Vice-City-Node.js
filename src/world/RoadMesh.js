// Road ribbons with procedural markings, intersections, sidewalks, bridge decks, barriers and pillars.
import { GLSL_GROUND, GROUND_LAYERS, attachGroundUniforms } from '../render/materials/groundDetail.js';
import * as THREE from 'three';
import { G } from '../render/globals.js';
import { GLSL_NOISE } from '../render/shaderLib.js';
import { GLSL_OCC } from '../render/occlusionMap.js';

export const RK = { road: 0, junction: 1, sidewalk: 2, concrete: 3, curb: 4 };

export function createRoadMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, envMapIntensity: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (shader) => {
    attachGroundUniforms(shader);
    shader.uniforms.uWet = G.uWet; shader.uniforms.uRainNow = G.uRain; shader.uniforms.uTime = G.uTime; shader.uniforms.uOccMap = G.uOccMap; shader.uniforms.uOccRect = G.uOccRect;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 ruv; attribute vec4 rinfo; attribute float rk; varying vec2 vRuv; varying vec4 vRinfo; varying float vRk; varying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRuv = ruv; vRinfo = rinfo; vRk = rk; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vRuv; varying vec4 vRinfo; varying float vRk; varying vec3 vWPos; uniform float uWet; uniform float uTime; uniform float uRainNow;\n${GLSL_NOISE}\n${GLSL_OCC}\n${GLSL_GROUND}`)
      .replace('#include <map_fragment>', `
        float kind = floor(vRk + 0.5);
        vec2 p = vWPos.xz;
        float camD = length(vWPos - cameraPosition);
        float fine = 1.0 - smoothstep(60.0, 350.0, camD);
        float n1 = fbm2(p * 0.15), n2 = vnoise(p * 2.5), n3 = vnoise(p * 12.0);
        vec3 col; float rough = 0.9; float paint = 0.0;
        float puddle = smoothstep(0.55, 0.7, fbm2(p * 0.07)) * uWet;
        if (kind < 1.5) {
          vec3 asphalt = mix(vec3(0.085, 0.083, 0.08), vec3(0.15, 0.146, 0.14), n1);
          // aggregate: fine speckle of lighter stones, fading out with distance
          float agg = step(0.82, hash12(floor(p * 22.0))) * 0.35 * (1.0 - smoothstep(8.0, 30.0, camD)) + (vnoise(p * 9.0) - 0.5) * 0.12; // stones fade before they alias into squares
          asphalt *= 0.9 + (n2 * 0.12 + n3 * 0.08 + agg) * fine;
          float patchy = smoothstep(0.62, 0.66, vnoise(p * 0.11 + 7.0));
          asphalt = mix(asphalt, asphalt * 0.72, patchy * 0.5);
          // tyre tracks: slightly darker, smoother bands in each lane
          float lanePos = fract(abs(vRuv.x) / 3.4);
          float tracks = smoothstep(0.12, 0.0, abs(lanePos - 0.3)) + smoothstep(0.12, 0.0, abs(lanePos - 0.75));
          asphalt *= 1.0 - tracks * 0.12 * step(kind, 0.5);
          float crack = smoothstep(0.012, 0.0, abs(vnoise(p * 1.6 + 3.0) - 0.5)) * fine * 0.35 * patchy;
          asphalt *= 1.0 - crack;
          col = asphalt;
          if (kind < 0.5) {
            float a = vRuv.x, s = vRuv.y, lanes = floor(vRinfo.x), L = vRinfo.y, sig = vRinfo.z, trim = vRinfo.w;
            float mid = step(trim, s) * step(s, L - trim);
            float aa = abs(a);
            // center double yellow
            float yellow = (step(0.08, aa) * step(aa, 0.22)) * mid;
            // edge lines
            float roadHalf = fract(vRinfo.x) * 100.0;
            float edge = smoothstep(roadHalf - 0.55, roadHalf - 0.45, aa) * (1.0 - smoothstep(roadHalf - 0.3, roadHalf - 0.2, aa)) * mid;
            // lane dashes
            float dash = 0.0;
            for (int k = 1; k < 3; k++) {
              if (float(k) >= lanes) break;
              float off = 0.3 + float(k) * ((roadHalf - 0.6) / lanes);
              dash += (1.0 - smoothstep(0.06, 0.12, abs(aa - off))) * step(fract(s / 9.0), 0.45) * mid;
            }
            // crosswalks + stop lines at signalized ends
            float sigA = mod(sig, 2.0), sigB = step(1.5, sig);
            float cwA = sigA * step(trim, s) * step(s, trim + 3.6);
            float cwB = sigB * step(L - trim - 3.6, s) * step(s, L - trim);
            float zebra = (cwA + cwB) * step(0.5, fract(a / 1.1)) * step(aa, roadHalf - 0.3);
            float stopA = sigA * step(trim + 4.2, s) * step(s, trim + 4.7) * step(0.0, -a);
            float stopB = sigB * step(L - trim - 4.7, s) * step(s, L - trim - 4.2) * step(0.0, a);
            float white = clamp(edge + dash + zebra + stopA + stopB, 0.0, 1.0);
            float wear = 0.75 + 0.25 * n2;
            // ---- wear and street furniture in the asphalt ----
            float rw = uRoadWear;
            // oil drip line down the middle of each lane
            float lp = fract(aa / max(0.1, (roadHalf - 0.6) / max(lanes, 1.0)));
            col *= 1.0 - smoothstep(0.1, 0.0, abs(lp - 0.52)) * 0.18 * rw * (0.5 + n2);
            // patch repairs: fresher, darker asphalt with a sealed black seam
            vec2 pc = vec2(floor((a + 40.0) / 2.6), floor(s / 19.0));
            float ph = hash12(pc + L * 0.01);
            if (ph < 0.22 * rw) {
              vec2 pf = vec2(fract((a + 40.0) / 2.6), fract(s / 19.0));
              vec2 pa = vec2(0.08 + ph * 0.6, 0.1 + hash12(pc + 3.0) * 0.4), pb = pa + vec2(0.55, 0.2 + hash12(pc + 5.0) * 0.3);
              float inP = step(pa.x, pf.x) * step(pf.x, pb.x) * step(pa.y, pf.y) * step(pf.y, pb.y);
              vec2 dm = min(pf - pa, pb - pf) * vec2(2.6, 19.0);
              float seam = inP * (1.0 - smoothstep(0.04, 0.09, min(dm.x, dm.y)));
              col = mix(col, col * 0.72 + vec3(0.004), inP * 0.8);
              col = mix(col, vec3(0.03), seam * 0.85 * fine);
              rough = mix(rough, 0.78, inP);
            }
            // manhole covers and storm drains
            float mc = floor(s / 31.0), mh = hash12(vec2(mc, L));
            if (mh < 0.55 * rw && lanes >= 1.0) {
              float laneW = (roadHalf - 0.6) / max(lanes, 1.0);
              float mu = (0.3 + (floor(mh * 9.0) - floor(mh * 9.0 / lanes) * lanes + 0.5) * laneW) * (hash12(vec2(mc, 7.0)) < 0.5 ? -1.0 : 1.0);
              vec2 md = vec2(a - mu, s - (mc + 0.5) * 31.0);
              float r = length(md);
              float cover = 1.0 - smoothstep(0.32, 0.34, r);
              float ring = smoothstep(0.28, 0.3, r) * cover;
              float grid = step(0.5, fract(md.x * 7.0)) * step(0.5, fract(md.y * 7.0));
              col = mix(col, mix(vec3(0.16, 0.15, 0.14), vec3(0.24, 0.23, 0.21), grid) * (1.0 - ring * 0.5), cover);
              rough = mix(rough, 0.45, cover);
              // drain grate at the kerb
              vec2 dd = vec2(aa - (roadHalf - 0.35), md.y + 6.0);
              float drain = step(abs(dd.x), 0.25) * step(abs(dd.y), 0.45);
              col = mix(col, vec3(0.05) + step(0.5, fract(dd.y * 9.0)) * 0.1, drain);
            }
            // gutter grime along the kerb
            float gut = smoothstep(roadHalf - 0.9, roadHalf - 0.15, aa) * mid;
            col = mix(col, col * vec3(1.15, 1.08, 0.95) * 0.85 + vec3(0.03, 0.025, 0.015), gut * 0.55 * rw);
            // chipped, sun-faded paint
            wear *= mix(1.0, step(0.28, vnoise(p * 5.0)) * 0.8 + 0.2 * n3, 0.6 * rw * fine);
            col = mix(col, vec3(0.85, 0.62, 0.12) * wear, yellow * wear);
            col = mix(col, vec3(0.82) * wear, white * wear);
            paint = max(yellow, white);
          } else {
            col *= 0.95;
          }
          rough = mix(0.88, 0.5, paint);
          col = mix(col, col * 0.55, uWet * (1.0 - paint * 0.5));
          rough = mix(rough, 0.18, uWet);
          rough = mix(rough, 0.03, puddle);
        } else if (kind < 2.5 || kind > 3.5) {
          vec2 tl = vec2(vRuv.x, vRuv.y) / vec2(1.5, 1.5);
          vec2 tf = abs(fract(tl) - 0.5);
          float joint = smoothstep(0.46, 0.5, max(tf.x, tf.y)) * fine;
          float tileH = hash12(floor(tl));
          col = mix(vec3(0.52, 0.49, 0.45), vec3(0.62, 0.59, 0.54), n1) * (0.94 + tileH * 0.1);
          col *= (1.0 - joint * 0.35) * (0.93 + n2 * 0.08 + n3 * 0.04 * fine);
          if (kind > 3.5) col = vec3(0.7, 0.69, 0.66) * (0.9 + n2 * 0.1);
          col = mix(col, col * 0.62, uWet);
          rough = mix(0.85, 0.3, uWet);
        } else {
          col = mix(vec3(0.45, 0.44, 0.42), vec3(0.55, 0.54, 0.52), n1) * (0.9 + n2 * 0.12);
          float stain = smoothstep(0.4, 0.9, vnoise(vec2(p.x + p.y, vWPos.y * 0.4) * 0.6));
          col *= 1.0 - stain * 0.2;
          rough = 0.85;
        }
        // photo-scanned asphalt / pavement detail near the camera (not on painted markings)
        vec2 rN = vec2(0.0);
        float rfade = uMatOn * (1.0 - smoothstep(100.0, 450.0, camD));
        if (rfade > 0.001 && kind < 4.5 && kind != 3.0) {
          vec2 nn; vec3 r = groundDetail(kind < 1.5 ? ${GROUND_LAYERS.asphalt}.0 : ${GROUND_LAYERS.pavement}.0, p, nn);
          col *= mix(vec3(1.0), vec3(dot(r, vec3(0.333))), (kind < 1.5 ? 0.85 : 0.6) * rfade * (1.0 - paint));
          rN = nn * rfade * (1.0 - paint) * (1.0 - uWet * 0.5);
        }
        col *= 1.0 - worldOcc(vWPos) * 0.45 * (1.0 - smoothstep(6.0, 14.0, vWPos.y));
        diffuseColor.rgb = col;
        float rRough = rough;
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rRough;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + (viewMatrix * vec4(rN.x, 0.0, rN.y, 0.0)).xyz * uNormalStr * 0.7);
        // rain ripples: expanding rings on wet asphalt and paving
        if (uRainNow > 0.01 && kind < 3.5 && fine > 0.0) {
          vec2 rp = vWPos.xz * 1.7;
          vec2 rid = floor(rp); vec2 rf = fract(rp) - 0.5;
          float rr = hash12(rid);
          float rt = fract(uTime * 0.9 + rr);
          vec2 rc = rf - (vec2(hash12(rid + 1.3), hash12(rid + 2.7)) - 0.5) * 0.5;
          float rd = length(rc);
          float wave = sin((rd - rt * 0.45) * 46.0) * smoothstep(rt * 0.45 + 0.1, rt * 0.45, rd) * (1.0 - rt);
          vec2 g2 = rc / max(rd, 1e-3) * wave * 0.45 * uRainNow * fine * (0.4 + puddle * 1.5);
          normal = normalize(normal + (viewMatrix * vec4(g2.x, 0.0, g2.y, 0.0)).xyz);
        }`);
  };
  m.customProgramCacheKey = () => 'road-v6';
  return m;
}

class RoadBuilder {
  constructor() { this.pos = []; this.nor = []; this.ruv = []; this.rinfo = []; this.rk = []; this.idx = []; }
  v(x, y, z, nx, ny, nz, u, s, info, kind) {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.ruv.push(u, s); this.rinfo.push(...info); this.rk.push(kind);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c, nx, ny, nz) {
    const P = this.pos;
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  quad(a, b, c, d, n, info, kind, uvs) {
    const i0 = this.v(...a, ...n, uvs[0], uvs[1], info, kind), i1 = this.v(...b, ...n, uvs[2], uvs[3], info, kind);
    const i2 = this.v(...c, ...n, uvs[4], uvs[5], info, kind), i3 = this.v(...d, ...n, uvs[6], uvs[7], info, kind);
    this.tri(i0, i1, i2, ...n); this.tri(i0, i2, i3, ...n);
  }
  box(cx, y0, cz, w, h, d, kind, rot = 0) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (x, z) => [cx + x * c - z * s, cz + x * s + z * c];
    const hw = w / 2, hd = d / 2, y1 = y0 + h, info = [0, 0, 0, 0];
    const corners = [P(-hw, -hd), P(hw, -hd), P(hw, hd), P(-hw, hd)];
    for (let i = 0; i < 4; i++) {
      const A = corners[i], B = corners[(i + 1) % 4];
      const nx = (B[1] - A[1]), nz = -(B[0] - A[0]); const L = Math.hypot(nx, nz);
      const mx = (A[0] + B[0]) / 2 - cx, mz = (A[1] + B[1]) / 2 - cz;
      const sg = mx * nx + mz * nz >= 0 ? 1 : -1;
      const n = [sg * nx / L, 0, sg * nz / L];
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
      this.quad([A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]], n, info, kind, [0, y0, len, y0, len, y1, 0, y1]);
    }
    this.quad([corners[0][0], y1, corners[0][1]], [corners[1][0], y1, corners[1][1]], [corners[2][0], y1, corners[2][1]], [corners[3][0], y1, corners[3][1]], [0, 1, 0], info, kind, [0, 0, w, 0, w, d, 0, d]);
  }
  build() {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('ruv', new THREE.Float32BufferAttribute(this.ruv, 2));
    g.setAttribute('rinfo', new THREE.Float32BufferAttribute(this.rinfo, 4));
    g.setAttribute('rk', new THREE.Float32BufferAttribute(this.rk, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

function nodeHalf(world, nodeId) {
  const n = world.R.nodes[nodeId];
  let w = 0; for (const e of n.edges) w = Math.max(w, world.R.roads[e].width);
  return w / 2;
}

// Build road geometry for one chunk: roads whose middle point lies in the chunk, nodes in the chunk.
export function buildRoadGeometry(world, ci, cj) {
  const rb = new RoadBuilder();
  const { x0, z0, x1, z1 } = world.chunkBounds(ci, cj);
  const inChunk = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
  const roads = world.chunkRoads[world.chunkKey((x0 + x1) / 2, (z0 + z1) / 2)] || [];
  for (const r of roads) {
    const n = r.pts.length / 3, m = n >> 1;
    if (!inChunk(r.pts[m * 3], r.pts[m * 3 + 2])) continue;
    buildRoad(rb, world, r);
  }
  for (const node of world.R.nodes) {
    if (!node.edges.length || !inChunk(node.x, node.z)) continue;
    buildJunction(rb, world, node);
  }
  return rb.build();
}

function buildRoad(rb, world, r) {
  const n = r.pts.length / 3, P = r.pts, hw = r.width / 2;
  const trimA = nodeHalf(world, r.a), trimB = nodeHalf(world, r.b);
  const sig = (world.R.nodes[r.a].signal ? 1 : 0) + (world.R.nodes[r.b].signal ? 2 : 0);
  const info = [r.lanes, r.length, sig, Math.max(trimA, trimB)];
  // per-point frame
  const L = [], S = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) acc += Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 2] - P[i * 3 - 1]);
    S.push(acc);
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let dx = P[b * 3] - P[a * 3], dz = P[b * 3 + 2] - P[a * 3 + 2];
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    L.push([-dz, dx]);
  }
  const info2 = [r.lanes + hw / 100, acc, sig, 0];
  info2[3] = info[3];
  const lift = 0.0;
  for (let i = 0; i + 1 < n; i++) {
    const A = [P[i * 3], P[i * 3 + 1] + lift, P[i * 3 + 2]], B = [P[i * 3 + 3], P[i * 3 + 4] + lift, P[i * 3 + 5]];
    const la = L[i], lb = L[i + 1];
    const nrm = [0, 1, 0];
    rb.quad(
      [A[0] - la[0] * hw, A[1], A[2] - la[1] * hw], [A[0] + la[0] * hw, A[1], A[2] + la[1] * hw],
      [B[0] + lb[0] * hw, B[1], B[2] + lb[1] * hw], [B[0] - lb[0] * hw, B[1], B[2] - lb[1] * hw],
      nrm, info2, RK.road, [-hw, S[i], hw, S[i], hw, S[i + 1], -hw, S[i + 1]]);
    const deck = r.deck[i] || r.deck[i + 1];
    if (deck) {
      // deck box sides, underside and jersey barriers
      const th = 1.3;
      for (const sgn of [-1, 1]) {
        const ax = A[0] + la[0] * hw * sgn, az = A[2] + la[1] * hw * sgn, bx = B[0] + lb[0] * hw * sgn, bz = B[2] + lb[1] * hw * sgn;
        const nn = [la[0] * sgn, 0, la[1] * sgn];
        const ow = 0.55;
        const oax = ax + la[0] * ow * sgn, oaz = az + la[1] * ow * sgn, obx = bx + lb[0] * ow * sgn, obz = bz + lb[1] * ow * sgn;
        rb.quad([oax, A[1] - th, oaz], [obx, B[1] - th, obz], [obx, B[1] + 0.95, obz], [oax, A[1] + 0.95, oaz], nn, info, RK.concrete, [S[i], -th, S[i + 1], -th, S[i + 1], 1, S[i], 1]);
        // barrier inner face & top
        rb.quad([ax, A[1], az], [bx, B[1], bz], [bx, B[1] + 0.95, bz], [ax, A[1] + 0.95, az], [-nn[0], 0, -nn[2]], info, RK.concrete, [S[i], 0, S[i + 1], 0, S[i + 1], 1, S[i], 1]);
        rb.quad([ax, A[1] + 0.95, az], [bx, B[1] + 0.95, bz], [obx, B[1] + 0.95, obz], [oax, A[1] + 0.95, oaz], [0, 1, 0], info, RK.curb, [S[i], 0, S[i + 1], 0, S[i + 1], 1, S[i], 1]);
      }
      const ext = hw + 0.55;
      rb.quad([A[0] - la[0] * ext, A[1] - th, A[2] - la[1] * ext], [A[0] + la[0] * ext, A[1] - th, A[2] + la[1] * ext],
        [B[0] + lb[0] * ext, B[1] - th, B[2] + lb[1] * ext], [B[0] - lb[0] * ext, B[1] - th, B[2] - lb[1] * ext], [0, -1, 0], info, RK.concrete, [0, 0, 1, 0, 1, 1, 0, 1]);
      // pillars
      if (Math.floor(S[i + 1] / 34) !== Math.floor(S[i] / 34) && r.deck[i] && r.deck[i + 1]) {
        const px = B[0], pz = B[2];
        const ground = world.heightAt(px, pz);
        const top = B[1] - th;
        const clear = top - Math.max(ground, -8);
        const nr = world.P.nearestRoadPoint(px, pz, 30, true);
        const blocked = nr && nr.d < nr.road.width / 2 + 2 && nr.y < top - 2;
        if (clear > 1.5 && !blocked) {
          const rot = Math.atan2(lb[1], lb[0]);
          const base = ground < 0 ? ground - 2 : ground - 0.5;
          if (r.width > 14) {
            rb.box(px - lb[0] * hw * 0.55, base, pz - lb[1] * hw * 0.55, 1.6, top - base, 1.6, RK.concrete, rot);
            rb.box(px + lb[0] * hw * 0.55, base, pz + lb[1] * hw * 0.55, 1.6, top - base, 1.6, RK.concrete, rot);
          } else rb.box(px, base, pz, 2.2, top - base, 2.0, RK.concrete, rot);
          rb.box(px, top - 1.0, pz, r.width + 0.6, 1.0, 1.8, RK.concrete, rot);
        }
      }
    } else if (r.sidewalk > 0) {
      // raised sidewalks with curbs, trimmed at the junctions
      const sw = r.sidewalk;
      const sA = S[i], sB = S[i + 1];
      if (sB < trimA + 0.1 || sA > acc - trimB - 0.1) continue;
      const tA = Math.max(0, (trimA - sA) / (sB - sA)), tB = Math.min(1, (acc - trimB - sA) / (sB - sA));
      const lerp3 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      const AA = lerp3(A, B, tA), BB = lerp3(A, B, tB);
      const s0 = sA + (sB - sA) * tA, s1 = sA + (sB - sA) * tB;
      const h = 0.16;
      for (const sgn of [-1, 1]) {
        const ia = [AA[0] + la[0] * hw * sgn, AA[1], AA[2] + la[1] * hw * sgn], ib = [BB[0] + lb[0] * hw * sgn, BB[1], BB[2] + lb[1] * hw * sgn];
        const oa = [AA[0] + la[0] * (hw + sw) * sgn, AA[1], AA[2] + la[1] * (hw + sw) * sgn], ob = [BB[0] + lb[0] * (hw + sw) * sgn, BB[1], BB[2] + lb[1] * (hw + sw) * sgn];
        rb.quad([ia[0], ia[1] + h, ia[2]], [ib[0], ib[1] + h, ib[2]], [ob[0], ob[1] + h, ob[2]], [oa[0], oa[1] + h, oa[2]], [0, 1, 0], info, RK.sidewalk, [0, s0, 0, s1, sw, s1, sw, s0]);
        rb.quad([ia[0], ia[1] - 0.1, ia[2]], [ib[0], ib[1] - 0.1, ib[2]], [ib[0], ib[1] + h, ib[2]], [ia[0], ia[1] + h, ia[2]], [-la[0] * sgn, 0, -la[1] * sgn], info, RK.curb, [0, s0, 0, s1, 0.2, s1, 0.2, s0]);
      }
    }
  }
}

function buildJunction(rb, world, node) {
  const hw = nodeHalf(world, node.id);
  if (hw <= 0) return;
  const first = world.R.roads[node.edges[0]];
  const fp = first.a === node.id ? 0 : first.pts.length / 3 - 2;
  let dx = first.pts[(fp + 1) * 3] - first.pts[fp * 3], dz = first.pts[(fp + 1) * 3 + 2] - first.pts[fp * 3 + 2];
  const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  const px = -dz, pz = dx;
  const y = node.y + 0.015;
  const info = [0, 0, 0, 0];
  const c = (a, b) => [node.x + dx * a + px * b, y, node.z + dz * a + pz * b];
  rb.quad(c(-hw, -hw), c(hw, -hw), c(hw, hw), c(-hw, hw), [0, 1, 0], info, RK.junction, [0, 0, 1, 0, 1, 1, 0, 1]);
  // corner sidewalk pads
  let sw = 0; for (const e of node.edges) sw = Math.max(sw, world.R.roads[e].sidewalk);
  if (sw > 0 && !node.deck) {
    for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const ca = (hw + sw / 2) * sa, cb = (hw + sw / 2) * sb;
      const h = 0.16, s2 = sw / 2;
      const q = (a, b) => [node.x + dx * (ca + a) + px * (cb + b), node.y + h, node.z + dz * (ca + a) + pz * (cb + b)];
      rb.quad(q(-s2, -s2), q(s2, -s2), q(s2, s2), q(-s2, s2), [0, 1, 0], info, RK.sidewalk, [0, 0, sw, 0, sw, sw, 0, sw]);
    }
  }
}
