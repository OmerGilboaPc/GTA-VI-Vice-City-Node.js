// Runtime PBR material library: the CC0 sets in public/materials (see tools/fetch-materials.mjs)
// packed into three texture arrays: albedo (sRGB), normal (OpenGL) and ARM (AO, roughness,
// metalness). Building facades, roads and terrain index layers by the order of MATERIALS.
import * as THREE from 'three';
import { MATERIALS } from './manifest.js';
import { packArray } from '../models/ModelLibrary.js';

export class MaterialLibrary {
  constructor() { this.ready = false; this.list = MATERIALS; }

  // sizes: albedo resolution and normal/ARM resolution per layer (quality dependent)
  async load(onProgress, albedoSize = 1024, dataSize = 512) {
    const base = `${import.meta.env?.BASE_URL ?? './'}materials/`;
    let done = 0;
    const total = MATERIALS.length * 3;
    const img = (f) => new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => { onProgress?.(++done / total); res(im); };
      im.onerror = () => rej(new Error('Missing material texture ' + f));
      im.src = base + f;
    });
    const [a, n, r] = await Promise.all(['a', 'n', 'r'].map((k) => Promise.all(MATERIALS.map((m) => img(`${m.key}_${k}.webp`)))));
    this.tAlbedo = packArray(a, albedoSize, THREE.SRGBColorSpace);
    this.tNormal = packArray(n, dataSize, THREE.NoColorSpace);
    this.tArm = packArray(r, dataSize, THREE.NoColorSpace);
    // average colour per layer (linear) for distance fade, and tile size (metres)
    this.avg = MATERIALS.map((m) => new THREE.Color().setRGB(m.avg[0] / 255, m.avg[1] / 255, m.avg[2] / 255, THREE.SRGBColorSpace));
    this.ready = true;
    return this;
  }
  setAnisotropy(v) { for (const t of [this.tAlbedo, this.tNormal, this.tArm]) if (t) { t.anisotropy = v; t.needsUpdate = true; } }
}
