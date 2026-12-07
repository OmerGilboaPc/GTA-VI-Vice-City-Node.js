// World-space ambient-occlusion map: building footprints rasterized at 4 m per texel and blurred,
// so ground and roads darken softly where they meet walls and in deep street canyons. Cheap
// (one texture fetch) and works on every quality preset, unlike screen-space AO.
import * as THREE from 'three';
import { WORLD } from '../world/gen/layout.js';
import { G } from './globals.js';

const TEXEL = 4;

export function buildOcclusionMap(buildings) {
  const w = Math.ceil((WORLD.maxX - WORLD.minX) / TEXEL), h = Math.ceil((WORLD.maxZ - WORLD.minZ) / TEXEL);
  let a = new Float32Array(w * h);
  for (const b of buildings) {
    // taller buildings occlude more sky; small houses only give contact shading
    const k = Math.min(1, 0.35 + b.h / 60);
    const x0 = Math.max(0, Math.floor((b.x - b.w / 2 - WORLD.minX) / TEXEL)), x1 = Math.min(w - 1, Math.ceil((b.x + b.w / 2 - WORLD.minX) / TEXEL) - 1);
    const z0 = Math.max(0, Math.floor((b.z - b.d / 2 - WORLD.minZ) / TEXEL)), z1 = Math.min(h - 1, Math.ceil((b.z + b.d / 2 - WORLD.minZ) / TEXEL) - 1);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) a[z * w + x] = Math.max(a[z * w + x], k);
  }
  // two separable box-blur passes of radius 2 texels (~8 m falloff)
  let b2 = new Float32Array(w * h);
  const R = 2, inv = 1 / (2 * R + 1);
  for (let pass = 0; pass < 2; pass++) {
    for (let z = 0; z < h; z++) {
      let s = 0; const row = z * w;
      for (let x = -R; x <= R; x++) s += a[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b2[row + x] = s * inv;
        s += a[row + Math.min(w - 1, x + R + 1)] - a[row + Math.max(0, x - R)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let z = -R; z <= R; z++) s += b2[Math.min(h - 1, Math.max(0, z)) * w + x];
      for (let z = 0; z < h; z++) {
        a[z * w + x] = s * inv;
        s += b2[Math.min(h - 1, z + R + 1) * w + x] - b2[Math.max(0, z - R) * w + x];
      }
    }
  }
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = Math.min(255, a[i] * 255);
  const tex = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  G.uOccMap.value = tex;
  G.uOccRect.value.set(WORLD.minX, WORLD.minZ, 1 / (w * TEXEL), 1 / (h * TEXEL));
  return tex;
}

// GLSL helper: occlusion (0..1) at a world position.
export const GLSL_OCC = /* glsl */`
uniform sampler2D uOccMap; uniform vec4 uOccRect;
float worldOcc(vec3 wp) { return texture2D(uOccMap, (wp.xz - uOccRect.xy) * uOccRect.zw).r; }
`;
