// Loads the building prototypes (public/models/*.glb), packs all their textures into two texture
// arrays and keeps each prototype as flat vertex arrays, so the chunk streamer can merge every
// model building of a chunk into a single mesh with one shared material (one draw call).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { MODELS } from './manifest.js';
import { PROCEDURAL } from '../gen/modelLots.js';

// low-poly prototypes are built procedurally as glass towers (see modelLots.PROCEDURAL): skip them
const LOADED = MODELS.filter((m) => !PROCEDURAL.has(m.id));
import { createModelBuildingMaterial } from '../../render/materials/modelBuilding.js';

const MODE = { none: 0, dark: 1, glass: 2, emis: 3 };
const NO_TEX = 255;

export class ModelLibrary {
  constructor() {
    this.protos = {};
    this.ready = false;
    this.material = null;
  }

  async load(onProgress, texSize = 512) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const base = `${import.meta.env?.BASE_URL ?? './'}models/`;
    const baseImgs = [], emisImgs = [], baseIdx = new Map(), emisIdx = new Map();
    const layer = (tex, list, map) => {
      if (!tex?.image) return NO_TEX;
      const key = tex.source?.uuid ?? tex.uuid;
      if (!map.has(key)) { map.set(key, list.length); list.push(tex.image); }
      return map.get(key);
    };
    let done = 0;
    await Promise.all(LOADED.map(async (m) => {
      const gltf = await loader.loadAsync(`${base}${m.id}.glb`);
      gltf.scene.updateMatrixWorld(true);
      const parts = [];
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const g = o.geometry, mat = o.material, ud = mat.userData || {};
        const night = MODE[ud.night] ?? 0;
        parts.push({
          g, matrix: o.matrixWorld.clone(),
          info: [layer(mat.map, baseImgs, baseIdx), night === MODE.emis ? layer(mat.emissiveMap, emisImgs, emisIdx) : NO_TEX, Math.round(THREE.MathUtils.clamp(mat.roughness, 0, 1) * 255), night],
          col: [mat.color.r, mat.color.g, mat.color.b, mat.metalness],
        });
      });
      this.protos[m.id] = flatten(parts);
      onProgress?.(++done / LOADED.length);
    }));
    this.tBase = packArray(baseImgs, texSize);
    this.tEmis = packArray(emisImgs, texSize);
    this.material = createModelBuildingMaterial(this.tBase, this.tEmis);
    this.ready = true;
    return this;
  }

  setAnisotropy(a) {
    for (const t of [this.tBase, this.tEmis]) if (t) { t.anisotropy = a; t.needsUpdate = true; }
  }

  // One merged geometry for every model building in the list (null if none).
  buildChunkGeometry(buildings) {
    let nv = 0, ni = 0;
    const list = [];
    for (const b of buildings) {
      const p = b.model && this.protos[b.model.id];
      if (!p) continue;
      list.push([b, p]); nv += p.count; ni += p.index.length;
    }
    if (!list.length) return null;
    const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 3), uv = new Float32Array(nv * 2);
    const info = new Uint8Array(nv * 4), col = new Uint8Array(nv * 4), tint = new Uint8Array(nv * 4), baseY = new Float32Array(nv);
    const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let v = 0, k = 0;
    for (const [b, p] of list) {
      const { sx, sy, sz, rot } = b.model;
      const c = Math.cos(rot), s = Math.sin(rot);
      const t = b.wall || [0.85, 0.85, 0.85];
      const tr = Math.round(t[0] * 255), tg = Math.round(t[1] * 255), tb = Math.round(t[2] * 255), seed = b.seed & 255;
      for (let i = 0; i < p.count; i++) {
        const x = p.pos[i * 3] * sx, y = p.pos[i * 3 + 1] * sy, z = p.pos[i * 3 + 2] * sz;
        const o = (v + i) * 3;
        pos[o] = b.x + x * c + z * s; pos[o + 1] = b.y0 + y; pos[o + 2] = b.z - x * s + z * c;
        let nx = p.nrm[i * 3] / sx, ny = p.nrm[i * 3 + 1] / sy, nz = p.nrm[i * 3 + 2] / sz;
        const l = 127 / (Math.hypot(nx, ny, nz) || 1);
        nx *= l; ny *= l; nz *= l;
        nrm[o] = Math.round(nx * c + nz * s); nrm[o + 1] = Math.round(ny); nrm[o + 2] = Math.round(-nx * s + nz * c);
        uv[(v + i) * 2] = p.uv[i * 2]; uv[(v + i) * 2 + 1] = p.uv[i * 2 + 1];
        const q = (v + i) * 4;
        info[q] = p.info[i * 4]; info[q + 1] = p.info[i * 4 + 1]; info[q + 2] = p.info[i * 4 + 2]; info[q + 3] = p.info[i * 4 + 3];
        col[q] = p.col[i * 4]; col[q + 1] = p.col[i * 4 + 1]; col[q + 2] = p.col[i * 4 + 2]; col[q + 3] = p.col[i * 4 + 3];
        tint[q] = tr; tint[q + 1] = tg; tint[q + 2] = tb; tint[q + 3] = seed;
        baseY[v + i] = b.y0;
      }
      for (let i = 0; i < p.index.length; i++) index[k++] = p.index[i] + v;
      v += p.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
    g.setAttribute('muv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('minfo', new THREE.BufferAttribute(info, 4));
    g.setAttribute('mcol', new THREE.BufferAttribute(col, 4, true));
    g.setAttribute('mtint', new THREE.BufferAttribute(tint, 4, true));
    g.setAttribute('mbase', new THREE.BufferAttribute(baseY, 1));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// Bake every mesh of a prototype into flat arrays (positions in the model's normalized space).
function flatten(parts) {
  let n = 0, ni = 0;
  for (const p of parts) { n += p.g.attributes.position.count; ni += p.g.index ? p.g.index.count : p.g.attributes.position.count; }
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const info = new Uint8Array(n * 4), col = new Uint8Array(n * 4), index = new Uint32Array(ni);
  const v3 = new THREE.Vector3(), nm = new THREE.Matrix3();
  let v = 0, k = 0;
  for (const p of parts) {
    const P = p.g.attributes.position, N = p.g.attributes.normal, U = p.g.attributes.uv;
    nm.getNormalMatrix(p.matrix);
    const c = p.col.map((x, i) => Math.round(THREE.MathUtils.clamp(i < 3 ? x : x, 0, 1) * 255));
    for (let i = 0; i < P.count; i++) {
      v3.fromBufferAttribute(P, i).applyMatrix4(p.matrix);
      pos[(v + i) * 3] = v3.x; pos[(v + i) * 3 + 1] = v3.y; pos[(v + i) * 3 + 2] = v3.z;
      if (N) v3.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); else v3.set(0, 1, 0);
      nrm[(v + i) * 3] = v3.x; nrm[(v + i) * 3 + 1] = v3.y; nrm[(v + i) * 3 + 2] = v3.z;
      if (U) { uv[(v + i) * 2] = U.getX(i); uv[(v + i) * 2 + 1] = U.getY(i); }
      info.set(p.info, (v + i) * 4); col.set(c, (v + i) * 4);
    }
    if (p.g.index) for (let i = 0; i < p.g.index.count; i++) index[k++] = p.g.index.getX(i) + v;
    else for (let i = 0; i < P.count; i++) index[k++] = i + v;
    v += P.count;
  }
  // linear colour factors -> stored as sRGB-ish bytes? keep linear: the shader multiplies linear texels
  return { count: n, pos, nrm, uv, info, col, index };
}

// Resize every image into one RGBA texture array layer (mipmapped, repeat-wrapped). Colour maps
// are sRGB; data maps (normals, roughness / AO) pass THREE.NoColorSpace.
export function packArray(images, size, colorSpace = THREE.SRGBColorSpace) {
  const layers = Math.max(1, images.length);
  const data = new Uint8Array(size * size * 4 * layers);
  if (images.length) {
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    images.forEach((img, i) => {
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(img, 0, 0, size, size);
      data.set(ctx.getImageData(0, 0, size, size).data, i * size * size * 4);
    });
  } else data.fill(255);
  const t = new THREE.DataArrayTexture(data, size, size, layers);
  t.colorSpace = colorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
