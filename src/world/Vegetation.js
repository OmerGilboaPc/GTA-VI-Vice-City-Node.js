// Procedural palms, trees, mangroves and bushes (two LODs each), instanced per chunk, with wind sway.
import * as THREE from 'three';
import { G } from '../render/globals.js';
import { VEG } from './gen/pois.js';
import { RNG } from '../core/rng.js';

function makeAtlas() {
  const S = 512;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  const rng = new RNG(5);
  // 1) palm frond leaflets: u = across (0 rib -> 1 tip of leaflet), v = along frond
  g.save(); g.beginPath(); g.rect(0, 0, 256, 256); g.clip();
  for (let i = 0; i < 70; i++) {
    const v = i / 70, len = 230 * Math.sin(Math.min(1, v * 1.1) * Math.PI * 0.95 + 0.1) * (0.85 + rng.next() * 0.15);
    const y0 = 256 - v * 256;
    const shade = 60 + rng.next() * 55;
    const dry = rng.next() < 0.08; // a few sun-bleached leaflets
    g.strokeStyle = dry ? `rgb(${shade + 70 | 0},${shade + 55 | 0},${shade * 0.5 | 0})` : `rgb(${shade * 0.66 + 12 | 0},${shade * 0.92 + 38 | 0},${shade * 0.34 + 6 | 0})`;
    g.lineWidth = 3 + rng.next() * 2;
    g.beginPath(); g.moveTo(0, y0); g.quadraticCurveTo(len * 0.5, y0 - 8, len, y0 - 22 - rng.next() * 10); g.stroke();
  }
  g.strokeStyle = '#8a8a4a'; g.lineWidth = 5; g.beginPath(); g.moveTo(1, 0); g.lineTo(1, 256); g.stroke();
  g.restore();
  // 2) broadleaf cluster
  g.save(); g.beginPath(); g.rect(256, 0, 256, 256); g.clip();
  for (let i = 0; i < 260; i++) {
    const a = rng.next() * Math.PI * 2, r = Math.sqrt(rng.next()) * 110;
    const x = 384 + Math.cos(a) * r, y = 128 + Math.sin(a) * r;
    const sh = 40 + rng.next() * 75;
    g.fillStyle = `rgb(${sh * 0.62 + 8 | 0},${sh * 0.95 + 30 | 0},${sh * 0.36 + 6 | 0})`;
    g.beginPath(); g.ellipse(x, y, 9 + rng.next() * 6, 4 + rng.next() * 3, rng.next() * Math.PI, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  // 3) palm bark rings
  for (let y = 256; y < 512; y += 4) {
    const s = 105 + rng.next() * 40;
    g.fillStyle = `rgb(${s | 0},${s * 0.86 | 0},${s * 0.68 | 0})`; g.fillRect(0, y, 256, 4);
    g.fillStyle = 'rgba(40,30,20,0.35)'; g.fillRect(0, y + 3, 256, 1);
  }
  // 4) smooth gray bark (royal palm) + green crownshaft at top quarter
  for (let y = 256; y < 512; y += 2) {
    const s = 170 + rng.next() * 25;
    g.fillStyle = y < 320 ? `rgb(${70 + rng.next() * 20 | 0},${120 + rng.next() * 20 | 0},${60})` : `rgb(${s | 0},${s * 0.97 | 0},${s * 0.92 | 0})`;
    g.fillRect(256, y, 256, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  return tex;
}

// geometry helpers
class VB {
  constructor() { this.p = []; this.n = []; this.uv = []; this.w = []; this.i = []; }
  v(x, y, z, nx, ny, nz, u, v, w) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v); this.w.push(w); return this.p.length / 3 - 1; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.w, 1));
    g.setIndex(this.i); g.computeBoundingSphere();
    return g;
  }
}
// uv rects in atlas (u0,v0,u1,v1) with v measured bottom-up as three expects (flipY)
const UV_FROND = [0, 0.5, 0.5, 1.0], UV_LEAF = [0.5, 0.5, 1.0, 1.0], UV_BARK = [0, 0, 0.5, 0.5], UV_SMOOTH = [0.5, 0, 1.0, 0.5];

function trunk(vb, pts, r0, r1, seg, uvr, swayTop) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), r = r0 + (r1 - r0) * t;
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a);
      vb.v(pts[i][0] + cx * r, pts[i][1], pts[i][2] + cz * r, cx, 0, cz, uvr[0] + (uvr[2] - uvr[0]) * (s / seg), uvr[1] + (uvr[3] - uvr[1]) * t, t * t * swayTop);
    }
  }
  const base = vb.p.length / 3 - n * (seg + 1);
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < seg; s++) {
    const a = base + i * (seg + 1) + s, b = a + seg + 1;
    vb.i.push(a, b, a + 1, a + 1, b, b + 1);
  }
}

function frond(vb, top, ang, len, droop, width, segs, swayBase) {
  const dx = Math.cos(ang), dz = Math.sin(ang), px = -dz, pz = dx;
  const rows = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = top[0] + dx * len * t, z = top[2] + dz * len * t;
    const y = top[1] + Math.sin(t * Math.PI * 0.6) * len * 0.25 - droop * t * t * len;
    const w = width * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.9 + 0.12);
    rows.push([x, y, z, w, t]);
  }
  for (const side of [-1, 1]) {
    const base = vb.p.length / 3;
    for (const [x, y, z, w, t] of rows) {
      const fold = 0.25 * w;
      vb.v(x, y, z, 0, 1, 0, UV_FROND[0], UV_FROND[1] + (UV_FROND[3] - UV_FROND[1]) * t, swayBase + t);
      vb.v(x + px * w * side, y - fold, z + pz * w * side, 0, 1, 0, UV_FROND[2], UV_FROND[1] + (UV_FROND[3] - UV_FROND[1]) * t, swayBase + t);
    }
    for (let i = 0; i < segs; i++) { const a = base + i * 2; vb.i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
}

function blob(vb, cx, cy, cz, rx, ry, rz, cards, rng, sway) {
  for (let c = 0; c < cards; c++) {
    const a = rng.float(0, Math.PI * 2), e = rng.float(-0.6, 0.9);
    const ox = cx + Math.cos(a) * rx * rng.float(0.2, 0.85), oy = cy + e * ry * 0.7, oz = cz + Math.sin(a) * rz * rng.float(0.2, 0.85);
    const s = rng.float(1.6, 2.6) * Math.max(rx, rz) * 0.55;
    const ra = rng.float(0, Math.PI), tilt = rng.float(-0.5, 0.5);
    const ux = Math.cos(ra) * s, uz = Math.sin(ra) * s, vy = s * Math.cos(tilt), vxz = s * Math.sin(tilt);
    const nx = ox - cx, ny = oy - cy + ry * 0.4, nz = oz - cz, L = Math.hypot(nx, ny, nz) || 1;
    const b = vb.p.length / 3;
    vb.v(ox - ux, oy - vy, oz - uz, nx / L, ny / L, nz / L, UV_LEAF[0], UV_LEAF[1], sway);
    vb.v(ox + ux, oy - vy, oz + uz, nx / L, ny / L, nz / L, UV_LEAF[2], UV_LEAF[1], sway);
    vb.v(ox + ux + vxz, oy + vy, oz + uz, nx / L, ny / L, nz / L, UV_LEAF[2], UV_LEAF[3], sway);
    vb.v(ox - ux + vxz, oy + vy, oz - uz, nx / L, ny / L, nz / L, UV_LEAF[0], UV_LEAF[3], sway);
    vb.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
}

function buildType(type, hi) {
  const vb = new VB();
  const rng = new RNG(type * 31 + (hi ? 1 : 0));
  if (type === VEG.royalPalm || type === VEG.coconutPalm) {
    const royal = type === VEG.royalPalm;
    const H = royal ? 14 : 10;
    const lean = royal ? 0 : 1.6;
    const n = hi ? 8 : 3;
    const pts = [];
    for (let i = 0; i < n; i++) { const t = i / (n - 1); pts.push([Math.sin(t * 1.2) * lean, t * H, 0]); }
    trunk(vb, pts, royal ? 0.32 : 0.26, royal ? 0.24 : 0.17, hi ? 7 : 4, royal ? UV_SMOOTH : UV_BARK, 0.5);
    const top = pts[n - 1];
    const fronds = hi ? (royal ? 12 : 14) : 6;
    for (let f = 0; f < fronds; f++) {
      const ang = (f / fronds) * Math.PI * 2 + rng.float(-0.2, 0.2);
      frond(vb, top, ang, rng.float(3.6, 4.8), rng.float(0.5, 0.9) * (royal ? 0.8 : 1.1), 1.0, hi ? 6 : 2, 0.4);
    }
    if (!royal && hi) blob(vb, top[0], top[1] - 0.4, top[2], 0.4, 0.3, 0.4, 0, rng, 0.4);
  } else if (type === VEG.broadleaf || type === VEG.cypress) {
    const H = type === VEG.cypress ? 9 : 5;
    trunk(vb, [[0, 0, 0], [0.2, H * 0.6, 0], [0, H, 0]], 0.3, 0.15, hi ? 6 : 3, UV_BARK, 0.2);
    if (type === VEG.cypress) {
      for (let k = 0; k < 4; k++) blob(vb, 0, H * 0.45 + k * 2.2, 0, 1.8 - k * 0.3, 1.6, 1.8 - k * 0.3, hi ? 9 : 4, rng, 0.3);
    } else {
      blob(vb, 0, H + 1.2, 0, 3.5, 2.4, 3.5, hi ? 26 : 9, rng, 0.35);
      if (hi) { blob(vb, 1.8, H + 0.5, 1, 2, 1.6, 2, 8, rng, 0.35); blob(vb, -1.6, H + 0.6, -1.2, 2, 1.6, 2, 8, rng, 0.35); }
    }
  } else if (type === VEG.mangrove) {
    for (let r = 0; r < (hi ? 6 : 2); r++) {
      const a = (r / 6) * Math.PI * 2;
      trunk(vb, [[Math.cos(a) * 1.6, -0.5, Math.sin(a) * 1.6], [Math.cos(a) * 0.8, 1.0, Math.sin(a) * 0.8], [0, 1.6, 0]], 0.07, 0.06, 3, UV_BARK, 0);
    }
    blob(vb, 0, 3.0, 0, 3, 1.6, 3, hi ? 22 : 8, rng, 0.25);
  } else {
    blob(vb, 0, 0.9, 0, 1.3, 0.9, 1.3, hi ? 10 : 4, rng, 0.15);
  }
  return vb.build();
}

export class Vegetation {
  constructor() {
    this.atlas = makeAtlas();
    const m = new THREE.MeshStandardMaterial({ map: this.atlas, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = G.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float sway; uniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 ip = instanceMatrix[3].xyz;
          #else
            vec3 ip = vec3(0.0);
          #endif
          float ph = ip.x * 0.11 + ip.z * 0.07;
          float gust = 0.6 + 0.4 * sin(uTime * 0.4 + ip.x * 0.002);
          transformed.x += sway * (sin(uTime * 1.6 + ph) * 0.22 + sin(uTime * 3.7 + ph * 2.0) * 0.06) * gust;
          transformed.z += sway * (cos(uTime * 1.3 + ph) * 0.16) * gust;
          transformed.y -= sway * 0.03 * sin(uTime * 2.0 + ph);`);
      shader.uniforms.uSunDir = G.uSunDir; shader.uniforms.uSunColor = G.uSunColor; shader.uniforms.uNight = G.uNight;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uNight;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // leaves glow a little when the sun shines through them (view looking towards the sun)
          vec3 vdir = normalize(vViewPosition);
          vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          float through = pow(max(dot(-vdir, sunV), 0.0), 3.0);
          float leafy = step(diffuseColor.g, diffuseColor.r * 1.05) < 0.5 ? 1.0 : 0.0;
          totalEmissiveRadiance += diffuseColor.rgb * uSunColor * through * leafy * 0.55 * (1.0 - uNight);`);
    };
    m.customProgramCacheKey = () => 'veg-v2';
    this.material = m;
    // depth material with alpha test so shadows have leaf holes
    this.depthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.atlas, alphaTest: 0.45 });
    this.geoHi = {}; this.geoLo = {};
    for (const t of Object.values(VEG)) { this.geoHi[t] = buildType(t, true); this.geoLo[t] = buildType(t, false); }
  }

  // Build instanced meshes for a list of veg indices (into world.P.veg)
  buildChunk(world, indices, hi) {
    const v = world.P.veg;
    const byType = new Map();
    for (const i of indices) { const t = v[i + 5]; if (!byType.has(t)) byType.set(t, []); byType.get(t).push(i); }
    const group = new THREE.Group();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    for (const [t, list] of byType) {
      const mesh = new THREE.InstancedMesh(hi ? this.geoHi[t] : this.geoLo[t], this.material, list.length);
      list.forEach((i, k) => {
        p.set(v[i], v[i + 1] - 0.1, v[i + 2]);
        q.setFromAxisAngle(up, v[i + 4]);
        const sc = v[i + 3];
        s.set(sc, sc * (0.9 + ((i * 7) % 10) / 40), sc);
        m4.compose(p, q, s);
        mesh.setMatrixAt(k, m4);
        const h = ((i * 13) % 17) / 17;
        col.setRGB(0.85 + h * 0.25, 0.9 + h * 0.15, 0.8 + h * 0.2);
        mesh.setColorAt(k, col);
      });
      mesh.castShadow = hi; mesh.receiveShadow = false;
      mesh.customDepthMaterial = this.depthMaterial;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    return group;
  }
}
