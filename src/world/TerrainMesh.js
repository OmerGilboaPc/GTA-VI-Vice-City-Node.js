// Terrain chunk meshes (two LODs) and the procedural ground material.
import { GLSL_GROUND, GROUND_LAYERS, attachGroundUniforms } from '../render/materials/groundDetail.js';
import * as THREE from 'three';
import { isLawn } from './lawns.js';
import { WORLD } from './gen/layout.js';
import { GROUND } from './gen/terrain.js';
import { G } from '../render/globals.js';
import { GLSL_NOISE } from '../render/shaderLib.js';
import { GLSL_OCC } from '../render/occlusionMap.js';

export function createTerrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, envMapIntensity: 0.5 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWet = G.uWet; shader.uniforms.uTime = G.uTime; shader.uniforms.uOccMap = G.uOccMap; shader.uniforms.uOccRect = G.uOccRect;
    attachGroundUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 tw; varying vec4 vTw; varying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTw = tw; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vTw; varying vec3 vWPos; uniform float uWet; uniform float uTime;\n${GLSL_NOISE}\n${GLSL_OCC}\n${GLSL_GROUND}`)
      .replace('#include <map_fragment>', `
        vec2 p = vWPos.xz;
        float n1 = fbm2(p * 0.08), n2 = vnoise(p * 0.9), n3 = vnoise(p * 4.0), big = fbm2(p * 0.006);
        float camD = length(vWPos - cameraPosition);
        float fineFade = 1.0 - smoothstep(80.0, 400.0, camD);
        vec3 grass = mix(vec3(0.19, 0.31, 0.09), vec3(0.34, 0.44, 0.16), n1);
        grass = mix(grass, vec3(0.42, 0.43, 0.18), smoothstep(0.55, 0.8, big) * 0.6);
        grass *= 0.85 + (n2 * 0.2 + n3 * 0.1) * fineFade;
        float h = vWPos.y;
        vec3 sand = mix(vec3(0.86, 0.78, 0.60), vec3(0.95, 0.90, 0.76), n1);
        sand *= 0.92 + n3 * 0.12 * fineFade;
        float wetSand = 1.0 - smoothstep(0.15, 0.7, h);
        sand = mix(sand, vec3(0.62, 0.54, 0.40), wetSand * 0.8);
        sand = mix(sand, vec3(0.70, 0.66, 0.52), step(h, -0.05));
        vec2 tile = abs(fract(p / 1.6) - 0.5);
        float joint = smoothstep(0.47, 0.5, max(tile.x, tile.y)) * fineFade;
        vec3 pave = mix(vec3(0.36, 0.355, 0.34), vec3(0.46, 0.44, 0.41), n2) * (1.0 - joint * 0.25);
        // lawns and planted strips break up the urban hardscape
        float lawn = smoothstep(0.52, 0.62, fbm2(p * 0.035 + 7.3));
        pave = mix(pave, grass * 1.1, lawn * 0.85);
        pave *= 0.9 + big * 0.2;
        vec3 mud = mix(vec3(0.20, 0.22, 0.10), vec3(0.32, 0.34, 0.16), n1) * (0.8 + n2 * 0.3);
        vec3 dry = mix(vec3(0.52, 0.50, 0.28), vec3(0.64, 0.58, 0.34), n1) * (0.85 + n2 * 0.2);
        float wg = clamp(1.0 - vTw.x - vTw.y - vTw.z - vTw.w, 0.0, 1.0);
        // photo-scanned detail (grass, sand, pavement) near the camera
        vec3 gN = normalize(cross(dFdx(vWPos), dFdy(vWPos))); if (gN.y < 0.0) gN = -gN;
        vec2 nAcc = vec2(0.0);
        float dfade = uMatOn * (1.0 - smoothstep(120.0, 500.0, camD));
        if (dfade > 0.001) {
          vec2 nn;
          if (wg + vTw.z + vTw.w > 0.05) { vec3 r = groundDetail(${GROUND_LAYERS.grass}.0, p, nn); vec3 k = mix(vec3(1.0), r, 0.75 * dfade); grass *= k; mud *= k; dry *= mix(vec3(1.0), vec3(dot(r, vec3(0.333))), 0.6 * dfade); nAcc += nn * (wg + vTw.z + vTw.w); }
          if (vTw.x > 0.05) { vec3 r = groundDetail(${GROUND_LAYERS.sand}.0, p, nn); sand *= mix(vec3(1.0), vec3(dot(r, vec3(0.333))), 0.8 * dfade); nAcc += nn * vTw.x; }
          if (vTw.y > 0.05) { vec3 r = groundDetail(${GROUND_LAYERS.pavement}.0, p, nn); pave *= mix(vec3(1.0), r, 0.7 * dfade); nAcc += nn * vTw.y; }
        }
        vec3 tNw = normalize(gN + vec3(nAcc.x, 0.0, nAcc.y) * uNormalStr * dfade * 0.8);
        vec3 col = grass * wg + sand * vTw.x + pave * vTw.y + mud * vTw.z + dry * vTw.w;
        col *= 1.0 - worldOcc(vWPos) * 0.5;
        diffuseColor.rgb = col;
        float tRough = mix(0.95, 0.85, vTw.y);
        tRough = mix(tRough, 0.45, wetSand * vTw.x);
        tRough = mix(tRough, 0.3, uWet * (vTw.y + vTw.x * 0.5));
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(tNw, 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => 'terrain-v4';
  return m;
}

// Build a chunk's terrain mesh geometry at a given step (in heightmap cells).
export function buildTerrainGeometry(world, ci, cj, step) {
  const { res, minX, minZ, gw, gh, chunk } = WORLD;
  const cells = chunk / res;
  const i0 = ci * cells, j0 = cj * cells;
  const n = cells / step + 1;
  const T = world.T;
  // skip deep-water-only chunks
  let maxH = -Infinity;
  for (let j = 0; j <= cells; j += 2) for (let i = 0; i <= cells; i += 2) {
    const ii = Math.min(gw - 1, i0 + i), jj = Math.min(gh - 1, j0 + j);
    maxH = Math.max(maxH, T.height[jj * gw + ii]);
  }
  if (maxH < -2.5) return null;
  // skirts: one extra ring of vertices pushed down to hide LOD cracks
  const N = n + 2;
  const pos = new Float32Array(N * N * 3), nor = new Float32Array(N * N * 3), tw = new Uint8Array(N * N * 4);
  const H = (i, j) => T.height[Math.min(gh - 1, Math.max(0, j)) * gw + Math.min(gw - 1, Math.max(0, i))];
  for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
    const aa = Math.min(Math.max(a - 1, 0), n - 1), bb = Math.min(Math.max(b - 1, 0), n - 1);
    const skirt = a === 0 || b === 0 || a === N - 1 || b === N - 1;
    const i = i0 + aa * step, j = j0 + bb * step;
    const k = b * N + a;
    const h = H(i, j);
    pos[k * 3] = minX + i * res; pos[k * 3 + 1] = h - (skirt ? 3 : 0); pos[k * 3 + 2] = minZ + j * res;
    const dx = H(i + 1, j) - H(i - 1, j), dz = H(i, j + 1) - H(i, j - 1);
    const nx = -dx / (2 * res), nz = -dz / (2 * res), L = Math.hypot(nx, 1, nz);
    nor[k * 3] = nx / L; nor[k * 3 + 1] = 1 / L; nor[k * 3 + 2] = nz / L;
    let gt = T.ground[Math.min(gh - 1, j) * gw + Math.min(gw - 1, i)];
    // house lots are lawns, even where the district or the road stamping paved the ground
    if ((gt === GROUND.pavement || gt === GROUND.tarmac) && isLawn(world, minX + i * res, minZ + j * res, 4)) gt = GROUND.grass;
    tw[k * 4] = gt === GROUND.sand ? 255 : 0;
    tw[k * 4 + 1] = gt === GROUND.pavement || gt === GROUND.tarmac ? 255 : 0;
    tw[k * 4 + 2] = gt === GROUND.mud ? 255 : 0;
    tw[k * 4 + 3] = gt === GROUND.dryGrass ? 255 : 0;
  }
  const idx = [];
  for (let b = 0; b < N - 1; b++) for (let a = 0; a < N - 1; a++) {
    const k = b * N + a;
    if (((a + b) & 1) === 0) idx.push(k, k + N, k + 1, k + 1, k + N, k + N + 1);
    else idx.push(k, k + N, k + N + 1, k, k + N + 1, k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('tw', new THREE.BufferAttribute(tw, 4, true));
  g.setIndex(idx);
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
