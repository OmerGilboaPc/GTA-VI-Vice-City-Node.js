// Neon name signs on the Art Deco hotels. Every hotel name (NAMES.hotels) is drawn once into a
// canvas atlas, horizontally and as stacked letters for vertical blade signs. Each near chunk
// gets one merged mesh of sign quads; the shader makes them glow faintly by day and blaze at
// night (bloom picks them up). Sign positions come from the deco massing (b._signs).
import * as THREE from 'three';
import { NAMES } from '../../config/names.js';
import { G } from '../../render/globals.js';
import { GeoBuilder } from './GeoBuilder.js';
import { shopSigns } from './BuildingFactory.js';

const N = NAMES.hotels.length, AW = 2048, AH = 1024;
const ROW = Math.floor(AH / N);                // horizontal names: left half, one row each
const COL = Math.floor((AW / 2) / N);          // vertical names: right half, one column each
let atlas = null, material = null;
// blade signs spell one big word, like the real ones ("The Marlin Arms" -> "MARLIN")
export const bladeText = (name) => name.replace(/^The /, '').split(' ')[0].toUpperCase().replace(/[^A-Z]/g, '');

function buildAtlas() {
  const cv = document.createElement('canvas'); cv.width = AW; cv.height = AH;
  const x = cv.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, AW, AH);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = '#fff'; x.shadowBlur = 6;
  NAMES.hotels.forEach((name, i) => {
    // horizontal: script-like italic, fitted to the row
    let size = ROW * 0.78;
    x.font = `italic bold ${size}px "Brush Script MT", "Segoe Script", cursive, sans-serif`;
    const w = x.measureText(name).width;
    if (w > AW / 2 - 20) { size *= (AW / 2 - 20) / w; x.font = `italic bold ${size}px "Brush Script MT", "Segoe Script", cursive, sans-serif`; }
    x.fillText(name, AW / 4, i * ROW + ROW / 2);
    // vertical: stacked capitals
    const letters = bladeText(name).split('');
    const step = Math.min(COL * 1.15, (AH - 20) / letters.length);
    x.font = `bold ${Math.min(COL * 0.85, step * 0.9)}px "Futura", "Century Gothic", "Trebuchet MS", sans-serif`;
    letters.forEach((ch, k) => x.fillText(ch, AW / 2 + i * COL + COL / 2, 10 + step * (k + 0.5)));
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export function signMaterial() {
  if (material) return material;
  atlas = buildAtlas();
  material = new THREE.ShaderMaterial({
    uniforms: { tAtlas: { value: atlas }, uNight: G.uNight, uNeon: G.uNeon, uTime: G.uTime, uOn: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec3 scol; varying vec2 vUv; varying vec3 vCol;
      void main() { vUv = uv; vCol = scol; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tAtlas; uniform float uNight; uniform float uNeon; uniform float uTime; uniform float uOn;
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        float m = texture2D(tAtlas, vUv).r;
        float flick = 0.94 + 0.06 * sin(uTime * 23.0 + vCol.r * 40.0);
        vec3 c = vCol * m * (0.5 + uNight * 6.0 + uNeon * 2.0) * flick * uOn;
        gl_FragColor = vec4(c, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
  });
  return material;
}

// ---- shop-name signs (Calle Sol): backlit channel letters, a separate atlas of NAMES.shops in
// two columns. Shares the shader and the on/off switch with the hotel signs.
const SN = NAMES.shops.length, SW = 1024, SROWS = Math.ceil(SN / 2), SH = 1024, SROW = Math.floor(SH / SROWS);
let shopMat = null;
export const shopSignSettings = { enabled: true };
function buildShopAtlas() {
  const cv = document.createElement('canvas'); cv.width = SW; cv.height = SH;
  const x = cv.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, SW, SH);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = '#fff'; x.shadowBlur = 3;
  NAMES.shops.forEach((name, i) => {
    const c = i % 2, r = Math.floor(i / 2);
    let size = SROW * 0.72;
    const font = (sz) => `bold ${sz}px "Futura", "Century Gothic", "Trebuchet MS", sans-serif`;
    x.font = font(size);
    const w = x.measureText(name.toUpperCase()).width;
    if (w > SW / 2 - 24) { size *= (SW / 2 - 24) / w; x.font = font(size); }
    x.fillText(name.toUpperCase(), c * (SW / 2) + SW / 4, r * SROW + SROW / 2);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
export function shopSignMaterial() {
  if (shopMat) return shopMat;
  const hm = signMaterial();
  shopMat = hm.clone();
  shopMat.uniforms = { ...hm.uniforms, tAtlas: { value: buildShopAtlas() }, uOn: hm.uniforms.uOn };
  return shopMat;
}
// width / height of a shop name's atlas cell
export const SHOP_SIGN_ASPECT = (SW / 2) / SROW;

// one quad with atlas uvs; p = centre, u = half-width axis, v = half-height axis
function quad(P, UV, C, p, u, v, uv0, uv1, col) {
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const base = P.length / 3, idx = [];
  for (const [a, b] of pts) {
    P.push(p[0] + u[0] * a + v[0] * b, p[1] + u[1] * a + v[1] * b, p[2] + u[2] * a + v[2] * b);
    UV.push(a < 0 ? uv0[0] : uv1[0], b < 0 ? uv0[1] : uv1[1]);
    C.push(col.r, col.g, col.b);
  }
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  return idx;
}

// merged sign mesh for the deco buildings of a chunk (null if none)
export function buildChunkSigns(buildings, buildShell) {
  const P = [], UV = [], C = [], I = [];
  const col = new THREE.Color();
  for (const b of buildings) {
    if (b.shape !== 'deco') continue;
    if (!b._signs) { const g = new GeoBuilder(); buildShell(g, b); }
    for (const s of b._signs || []) {
      const i = Math.max(0, NAMES.hotels.indexOf(s.name));
      col.setHex(s.neon);
      if (s.blade) {
        // vertical blade sign sticking out of the facade, readable from both directions
        const letters = bladeText(s.name).length;
        const vfrac = Math.min(1, (20 + Math.min(COL * 1.15, (AH - 20) / letters) * letters) / AH);
        const h = Math.max(4, Math.min(9, s.top - s.y)), w = h * COL / (vfrac * AH);
        const p = [s.x + s.nx * (w / 2 + 0.1), s.y + h / 2, s.z + s.nz * (w / 2 + 0.1)];
        const u0 = (AW / 2 + i * COL) / AW, u1 = (AW / 2 + (i + 1) * COL) / AW;
        // atlas v runs top-down (flipY): the quad's bottom (b = -1) maps to the end of the letters
        // two one-sided faces back to back, so the letters read correctly from both directions
        I.push(...quad(P, UV, C, p, [s.nx * w / 2, 0, s.nz * w / 2], [0, h / 2, 0], [u0, 1 - vfrac], [u1, 1], col));
        I.push(...quad(P, UV, C, p, [-s.nx * w / 2, 0, -s.nz * w / 2], [0, h / 2, 0], [u0, 1 - vfrac], [u1, 1], col));
      } else {
        // horizontal script sign on the front
        const w = Math.min(s.L * 0.55, 14), h = w * (ROW / (AW / 2)) * 1.1;
        const p = [s.x + s.nx * 0.75, s.y, s.z + s.nz * 0.75];
        const v0 = 1 - (i + 1) * ROW / AH, v1 = 1 - i * ROW / AH;
        // u runs along -t so the face (u × up) points out to the street, text left to right
        I.push(...quad(P, UV, C, p, [-s.tx * w / 2, 0, -s.tz * w / 2], [0, h / 2, 0], [0, v0], [0.5, v1], col));
      }
    }
  }
  const shops = shopSignSettings.enabled ? buildShopSigns(buildings) : null;
  if (!I.length) return shops;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('scol', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, signMaterial());
  m.name = 'hotel-signs'; m.renderOrder = 6;
  if (!shops) return m;
  const grp = new THREE.Group(); grp.add(m, shops);
  return grp;
}

// merged lit name signs for the shop strips of a chunk (null if none)
function buildShopSigns(buildings) {
  const P = [], UV = [], C = [], I = [];
  const col = new THREE.Color();
  for (const b of buildings) {
    if (b.shape !== 'box' || b.h > 14) continue;
    for (const s of shopSigns(b)) {
      col.setHex(s.neon);
      // letters fill the board's height; narrow units squeeze the width a little
      const h = s.h * 0.82, w = s.w - 0.1; // the atlas cell is stretched to the board (short names stay centred)
      const p = [s.x + s.nx * 0.2, s.y + s.h / 2, s.z + s.nz * 0.2];
      const c = s.name % 2, r = Math.floor(s.name / 2);
      const v0 = 1 - ((r + 1) * SROW) / SH, v1 = 1 - (r * SROW) / SH;
      I.push(...quad(P, UV, C, p, [-s.tx * w / 2, 0, -s.tz * w / 2], [0, h / 2, 0], [c * 0.5, v0], [c * 0.5 + 0.5, v1], col));
    }
  }
  if (!I.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('scol', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, shopSignMaterial());
  m.name = 'shop-signs'; m.renderOrder = 6;
  return m;
}
