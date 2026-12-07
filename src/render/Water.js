// Ocean / bay / river / swamp water: Gerstner waves damped by depth, depth-based color
// (turquoise shallows to deep navy), shore foam, caustics, PBR reflections of the sky.
import * as THREE from 'three';
import { G } from './globals.js';
import { GLSL_NOISE } from './shaderLib.js';
import { WORLD } from '../world/gen/layout.js';

// [dirX, dirZ, wavelength, amplitude, speedMul]
export const WAVES = [
  [-0.92, 0.38, 64, 0.34, 1.0],
  [-0.70, -0.71, 33, 0.20, 1.0],
  [-0.99, 0.10, 19, 0.11, 1.0],
  [-0.40, 0.92, 11, 0.06, 1.0],
  [0.30, -0.95, 7, 0.035, 1.0],
];
const GRAV = 9.81;

// Builds the data texture: R = terrain height, G = swamp mask, B = calm factor (bay/river)
export function buildWaterDataTexture(world) {
  const { gw, gh } = WORLD;
  const data = new Float32Array(gw * gh * 4);
  const T = world.T;
  for (let k = 0; k < gw * gh; k++) {
    data[k * 4] = T.height[k];
    const wt = T.waterType[k];
    data[k * 4 + 1] = wt === 4 ? 1 : 0;
    data[k * 4 + 2] = wt === 3 ? 0.12 : wt === 4 ? 0.05 : wt === 2 ? 0.45 : 1;
    data[k * 4 + 3] = 1;
  }
  // blur the calm channel (separable box blur) so wave damping transitions smoothly
  const tmp = new Float32Array(gw * gh);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      let s = 0, c = 0;
      for (let a = -6; a <= 6; a++) {
        const ii = pass === 0 ? Math.min(gw - 1, Math.max(0, i + a)) : i;
        const jj = pass === 1 ? Math.min(gh - 1, Math.max(0, j + a)) : j;
        s += pass === 0 ? data[(jj * gw + ii) * 4 + 2] : tmp[jj * gw + ii]; c++;
      }
      if (pass === 0) tmp[j * gw + i] = s / c; else data[(j * gw + i) * 4 + 3] = s / c;
    }
  }
  for (let k = 0; k < gw * gh; k++) { data[k * 4 + 2] = data[k * 4 + 3]; data[k * 4 + 3] = 1; }
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
  const tex = new THREE.DataTexture(half, gw, gh, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  tex.userData.calm = (x, z) => { const k = world.idx(x, z); return data[k * 4 + 2]; };
  return tex;
}

// Tileable detail normal map generated from integer-frequency sine waves.
function buildDetailNormals(size = 256) {
  const waves = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 28; i++) {
    const f = 1 + Math.floor(rnd() * 14) + i * 0.2 | 0;
    const ang = rnd() * Math.PI * 2;
    const kx = Math.round(Math.cos(ang) * f), ky = Math.round(Math.sin(ang) * f);
    if (!kx && !ky) continue;
    waves.push([kx, ky, 0.9 / Math.hypot(kx, ky) ** 1.2, rnd() * Math.PI * 2]);
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let dx = 0, dy = 0;
    const u = x / size, v = y / size;
    for (const [kx, ky, a, ph] of waves) {
      const c = Math.cos(2 * Math.PI * (kx * u + ky * v) + ph) * a * 2 * Math.PI;
      dx += c * kx; dy += c * ky;
    }
    const nx = -dx * 0.012, ny = -dy * 0.012, nz = 1, L = Math.hypot(nx, ny, nz);
    const k = (y * size + x) * 4;
    data[k] = (nx / L * 0.5 + 0.5) * 255; data[k + 1] = (ny / L * 0.5 + 0.5) * 255; data[k + 2] = (nz / L * 0.5 + 0.5) * 255; data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

function waveGLSL() {
  let s = 'void gerstner(vec2 p, float t, float amp, inout vec3 disp, inout vec3 dN) {\n';
  WAVES.forEach(([dx, dz, L, A, sp]) => {
    const k = (2 * Math.PI) / L, w = Math.sqrt(GRAV * k) * sp;
    s += `{ vec2 D = normalize(vec2(${dx.toFixed(3)}, ${dz.toFixed(3)})); float k = ${k.toFixed(5)}; float a = ${A.toFixed(4)} * amp;
      float ph = k * dot(D, p) - ${w.toFixed(5)} * t; float c = cos(ph), s = sin(ph); float Q = 0.55;
      disp.x += Q * a * D.x * c; disp.z += Q * a * D.y * c; disp.y += a * s;
      dN.x += D.x * k * a * c; dN.z += D.y * k * a * c; dN.y += Q * k * a * s; }\n`;
  });
  return s + '}\n';
}

export function waveHeightCPU(x, z, t, amp) {
  let y = 0;
  for (const [dx, dz, L, A, sp] of WAVES) {
    const len = Math.hypot(dx, dz), Dx = dx / len, Dz = dz / len;
    const k = (2 * Math.PI) / L, w = Math.sqrt(GRAV * k) * sp;
    y += A * amp * Math.sin(k * (Dx * x + Dz * z) - w * t);
  }
  return y;
}

function buildGrid(segments) {
  // radial grid: dense rings near the camera, very sparse to the horizon
  const rings = segments, radial = Math.max(64, segments);
  const pos = [], idx = [];
  const radii = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    radii.push(r === 0 ? 0 : 2 + Math.pow(t, 2.6) * 2500);
  }
  radii.push(9000, 30000);
  for (let r = 0; r < radii.length; r++) for (let a = 0; a < radial; a++) {
    const ang = (a / radial) * Math.PI * 2;
    pos.push(Math.cos(ang) * radii[r], 0, Math.sin(ang) * radii[r]);
  }
  for (let r = 0; r < radii.length - 1; r++) for (let a = 0; a < radial; a++) {
    const a1 = (a + 1) % radial;
    const i0 = r * radial + a, i1 = r * radial + a1, i2 = (r + 1) * radial + a, i3 = (r + 1) * radial + a1;
    idx.push(i0, i1, i2, i1, i3, i2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export class Water {
  constructor(scene, world, segments = 200, reflection = null) {
    this.world = world;
    this.dataTex = buildWaterDataTexture(world);
    this.normalTex = buildDetailNormals();
    this.calmAt = this.dataTex.userData.calm;
    const uniforms = {
      uData: { value: this.dataTex }, uNormalTex: { value: this.normalTex },
      uWorldMin: { value: new THREE.Vector2(WORLD.minX, WORLD.minZ) },
      uWorldSize: { value: new THREE.Vector2(WORLD.maxX - WORLD.minX, WORLD.maxZ - WORLD.minZ) },
      // planar reflection (see Reflections.js); off until a WaterReflection is attached
      uRefl: { value: null }, uReflMatrix: { value: new THREE.Matrix4() }, uReflOn: { value: 0 }, uReflStrength: { value: 1 },
    };
    this.uniforms = uniforms;
    if (reflection) this.attachReflection(reflection);
    const m = new THREE.MeshStandardMaterial({ color: 0x1a6a8a, roughness: 0.06, metalness: 0.0, envMapIntensity: 1.0 });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms, { uTime: G.uTime, uNight: G.uNight, uWaveAmp: G.uWaveAmp, uWet: G.uWet, uSunDir: G.uSunDir });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uData; uniform vec2 uWorldMin; uniform vec2 uWorldSize; uniform float uTime; uniform float uWaveAmp;
          varying vec3 vWPos; varying vec3 vWaveN; varying float vCrest; varying vec4 vData;
          ${waveGLSL()}`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = vec3(position);
          vec4 wp0 = modelMatrix * vec4(position, 1.0);
          vec2 duv = (wp0.xz - uWorldMin) / uWorldSize;
          vec4 dat = texture2D(uData, duv);
          if (duv.x < 0.0 || duv.y < 0.0 || duv.x > 1.0 || duv.y > 1.0) dat = vec4(-40.0, 0.0, 1.0, 1.0);
          float depth = max(-dat.r, 0.0);
          float amp = uWaveAmp * dat.b * smoothstep(0.2, 7.0, depth);
          float fadeFar = 1.0 - smoothstep(1500.0, 3000.0, length(position.xz));
          amp *= fadeFar;
          vec3 disp = vec3(0.0); vec3 dN = vec3(0.0);
          gerstner(wp0.xz, uTime, amp, disp, dN);
          transformed += disp;
          vWaveN = normalize(vec3(-dN.x, 1.0 - dN.y, -dN.z));
          vCrest = disp.y / max(amp * 0.8, 0.01);
          vData = dat;
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uData; uniform sampler2D uNormalTex; uniform vec2 uWorldMin; uniform vec2 uWorldSize;
          uniform float uTime; uniform float uNight; uniform float uWet; uniform vec3 uSunDir;
          uniform sampler2D uRefl; uniform mat4 uReflMatrix; uniform float uReflOn; uniform float uReflStrength;
          varying vec3 vWPos; varying vec3 vWaveN; varying float vCrest; varying vec4 vData;
          ${GLSL_NOISE}`)
        .replace('#include <normal_fragment_begin>', `
          vec3 n1 = texture2D(uNormalTex, q * 0.045 + vec2(uTime * 0.012, uTime * 0.006)).xzy * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormalTex, q * 0.11 - vec2(uTime * 0.017, -uTime * 0.011)).xzy * 2.0 - 1.0;
          vec3 n3 = texture2D(uNormalTex, q * 0.009 + vec2(-uTime * 0.004, uTime * 0.003)).xzy * 2.0 - 1.0;
          float detailFade = 1.0 - smoothstep(60.0, 900.0, camDist);
          float calmF = mix(0.35, 1.0, datF.b);
          vec3 wn = normalize(vWaveN + vec3(n1.x + n2.x * 0.6, 0.0, n1.z + n2.z * 0.6) * 0.32 * detailFade * calmF + vec3(n3.x, 0.0, n3.z) * 0.25 * calmF);
          vec3 normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
          vec3 nonPerturbedNormal = normal;
        `)
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <map_fragment>', `
          vec2 duvF = (vWPos.xz - uWorldMin) / uWorldSize;
          vec4 datF = texture2D(uData, duvF);
          if (duvF.x < 0.0 || duvF.y < 0.0 || duvF.x > 1.0 || duvF.y > 1.0) datF = vec4(-40.0, 0.0, 1.0, 1.0);
          float depthF = max(-datF.r, 0.0);
          float camDist = length(vWPos - cameraPosition);
          vec2 q = vWPos.xz;
          // color by depth
          vec3 shallow = vec3(0.10, 0.78, 0.74);
          vec3 mid = vec3(0.02, 0.42, 0.56);
          vec3 deep = vec3(0.006, 0.09, 0.22);
          vec3 wc = mix(shallow, mid, smoothstep(0.5, 6.0, depthF));
          wc = mix(wc, deep, smoothstep(5.0, 28.0, depthF));
          // bay is slightly greener, swamp murky, river dark teal
          wc = mix(wc, wc * vec3(0.85, 1.0, 0.85), (1.0 - datF.b) * 0.5);
          wc = mix(wc, vec3(0.16, 0.20, 0.09), datF.g);
          vec3 sandC = vec3(0.92, 0.86, 0.66);
          float vis = exp(-depthF * 1.6) * (1.0 - datF.g);
          float caus = pow(1.0 - abs(sin(vnoise(q * 0.35 + uTime * 0.25) * 6.283 + vnoise(q * 0.6 - uTime * 0.2) * 3.0)), 8.0);
          wc = mix(wc, sandC * (0.8 + caus * 0.6), vis * 0.75);
          // foam: shoreline + wave crests
          float shoreFoam = (1.0 - smoothstep(0.05, 0.55 + 0.25 * sin(uTime * 1.3 + q.x * 0.05), depthF)) * (0.55 + 0.45 * vnoise(q * 0.8 + uTime * 0.6));
          shoreFoam *= 1.0 - datF.g;
          float crest = smoothstep(0.55, 1.0, vCrest) * smoothstep(0.4, 0.8, vnoise(q * 0.25 + uTime * 0.2)) * (1.0 - smoothstep(400.0, 900.0, camDist));
          float foam = clamp(shoreFoam + crest * 0.6, 0.0, 1.0);
          vec3 dayFactor = vec3(mix(1.0, 0.35, uNight));
          diffuseColor.rgb = mix(wc * 0.55, vec3(0.95) , foam);
          float fFoam = foam;
        `)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.03 + smoothstep(200.0, 3000.0, camDist) * 0.12, 0.9, fFoam);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // subsurface scattering on wave faces looking toward the sun
          float sss = pow(max(dot(normalize(cameraPosition - vWPos), -uSunDir) * 0.5 + 0.5, 0.0), 4.0) * max(vCrest, 0.0);
          totalEmissiveRadiance += wc * (0.12 + sss * 0.35) * (1.0 - uNight * 0.85) * (1.0 - fFoam);`)
        .replace('#include <opaque_fragment>', `
          // planar reflection: mirrored scene, distorted by the waves, weighted by Fresnel
          if (uReflOn > 0.5) {
            vec4 rc = uReflMatrix * vec4(vWPos.x, 0.0, vWPos.z, 1.0);
            vec2 ruv = rc.xy / rc.w + wn.xz * vec2(0.05, 0.035) * (0.4 + 0.6 * detailFade);
            vec3 refl = texture2D(uRefl, clamp(ruv, 0.001, 0.999)).rgb;
            vec3 Vw = normalize(cameraPosition - vWPos);
            float Fr = 0.02 + 0.98 * pow(1.0 - clamp(dot(wn, Vw), 0.0, 1.0), 5.0);
            Fr = clamp(Fr * 1.15, 0.0, 1.0) * (1.0 - fFoam) * uReflStrength;
            outgoingLight = mix(outgoingLight, refl, Fr);
          }
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'water-v2';
    this.material = m;
    this.mesh = new THREE.Mesh(buildGrid(segments), m);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  attachReflection(r) {
    this.uniforms.uRefl = r.uniforms.uRefl; this.uniforms.uReflMatrix = r.uniforms.uReflMatrix;
    this.uniforms.uReflOn = r.uniforms.uReflOn; this.uniforms.uReflStrength = r.uniforms.uReflStrength;
  }

  update(camPos) {
    // snap to a coarse grid so vertices don't swim
    const s = 4;
    this.mesh.position.set(Math.round(camPos.x / s) * s, 0, Math.round(camPos.z / s) * s);
  }

  // Water surface height (including waves) at a position
  heightAt(x, z, t) {
    const depth = -this.world.heightAt(x, z);
    if (depth < 0.2) return 0;
    const amp = G.uWaveAmp.value * this.calmAt(x, z) * Math.min(1, Math.max(0, (depth - 0.2) / 6.8));
    return waveHeightCPU(x, z, t, amp);
  }
}
