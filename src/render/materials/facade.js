// Procedural building facade material: window grids, interior mapping (fake 3D rooms),
// lit windows at night, storefronts, neon trims, roofs and grime. Built on MeshStandardMaterial
// so it gets PBR lighting, shadows, fog and environment reflections.
import * as THREE from 'three';
import { G } from '../globals.js';
import { GLSL_NOISE } from '../shaderLib.js';

const VERT_DECL = /* glsl */`
attribute vec2 fuv; attribute vec4 fparam; attribute vec4 fmisc; attribute vec4 fwall; attribute vec4 fglass; attribute vec4 femis;
varying vec2 vFuv; varying vec4 vParam; varying vec4 vMisc; varying vec3 vWall; varying vec3 vGlass; varying vec3 vEmis;
varying vec3 vWPos; varying vec3 vWNorm;
`;
const VERT_MAIN = /* glsl */`
vFuv = fuv; vParam = fparam; vMisc = fmisc; vWall = fwall.rgb; vGlass = fglass.rgb; vEmis = femis.rgb;
vec4 fWorld = modelMatrix * vec4(transformed, 1.0);
#ifdef USE_INSTANCING
fWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
#endif
vWPos = fWorld.xyz; vWNorm = normalize(mat3(modelMatrix) * objectNormal);
`;

const FRAG_DECL = /* glsl */`
varying vec2 vFuv; varying vec4 vParam; varying vec4 vMisc; varying vec3 vWall; varying vec3 vGlass; varying vec3 vEmis;
varying vec3 vWPos; varying vec3 vWNorm;
uniform float uTime; uniform float uNight; uniform float uLitFrac; uniform float uNeon; uniform float uWet;
${GLSL_NOISE}
float rectMask(vec2 f, vec2 a, vec2 b) { return step(a.x, f.x) * step(f.x, b.x) * step(a.y, f.y) * step(f.y, b.y); }
vec3 roomPalette(float h) {
  vec3 c = vec3(0.92, 0.89, 0.82);
  if (h < 0.2) c = vec3(0.85, 0.80, 0.70); else if (h < 0.35) c = vec3(0.70, 0.78, 0.82);
  else if (h < 0.48) c = vec3(0.95, 0.93, 0.90); else if (h < 0.58) c = vec3(0.86, 0.72, 0.62);
  else if (h < 0.66) c = vec3(0.65, 0.70, 0.62); else if (h < 0.74) c = vec3(0.92, 0.80, 0.84);
  return c;
}
vec3 interiorMap(vec2 uv, vec3 Vw, vec3 N, vec2 cell, float seed, out float depthOut) {
  vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
  vec3 rd = vec3(dot(Vw, T), Vw.y, max(dot(Vw, -N), 0.04));
  float depth = cell.x * 1.4 + 2.5;
  rd /= vec3(cell.x, cell.y, depth);
  vec2 roomId = floor(uv / cell);
  vec3 ro = vec3(fract(uv / cell), 0.0);
  vec3 tt = (step(vec3(0.0), rd) - ro) / rd;
  // pick the face by ordered comparison (exact float equality is unreliable on GPUs)
  int face = 2; float t = tt.z;
  if (tt.x < t) { face = 0; t = tt.x; }
  if (tt.y < t) { face = 1; t = tt.y; }
  vec3 p = ro + rd * t;
  float h = hash12(roomId + seed * 7.13);
  float h2 = hash12(roomId.yx + seed * 3.7 + 11.0);
  vec3 wallC = roomPalette(h);
  vec3 col;
  if (face == 2) {
    col = wallC;
    float furn = step(p.y, 0.30 + h2 * 0.12) * step(0.12 + h * 0.2, p.x) * step(p.x, 0.62 + h2 * 0.3);
    col = mix(col, mix(vec3(0.25, 0.20, 0.17), vec3(0.20, 0.28, 0.40), h2), furn * step(0.25, h2));
    float art = rectMask(p.xy, vec2(0.35, 0.5), vec2(0.65, 0.75)) * step(0.6, h);
    col = mix(col, vec3(0.6 + h2 * 0.4, 0.3, 0.2 + h * 0.5), art);
  } else if (face == 1) {
    col = rd.y > 0.0 ? vec3(0.93, 0.93, 0.92) : mix(vec3(0.45, 0.32, 0.22), vec3(0.55, 0.55, 0.58), step(0.5, h2));
  } else {
    col = wallC * 0.82;
  }
  depthOut = p.z;
  return col * mix(1.0, 0.55, p.z);
}
`;

const FRAG_MAIN = /* glsl */`
vec3 fD = vec3(0.8); float fR = 0.85; float fM = 0.0; vec3 fE = vec3(0.0);
{
  float part = floor(vMisc.x + 0.5);
  // integer-packed attributes arrive as interpolated floats: round before hashing
  vec4 prm = floor(vParam + 0.5); vec4 msc = floor(vMisc + 0.5);
  float floorH = max(prm.x / 40.0, 2.0); float spacing = max(prm.y / 40.0, 0.8);
  int st = int(prm.z); float seed = prm.w;
  float gfH = msc.y / 20.0; float topH = msc.z;
  vec3 N = normalize(vWNorm);
  vec3 Vw = normalize(vWPos - cameraPosition);
  float ndv = clamp(dot(-Vw, N), 0.0, 1.0);
  float big = fbm2(vWPos.xz * 0.03 + vWPos.y * 0.015);
  vec2 uv = vFuv;

  if (part == 0.0 || part == 6.0) {
    bool ground = gfH > 0.1 && uv.y < gfH;
    vec2 cell = ground ? vec2(spacing * 2.0, gfH) : vec2(spacing, floorH);
    vec2 cuv = ground ? uv : vec2(uv.x, uv.y - gfH);
    vec2 g = cuv / cell;
    vec2 cid = floor(g); vec2 f = fract(g);
    float win = 0.0, cover = 0.5, spandrel = 0.0, door = 0.0;
    if (ground) {
      win = rectMask(f, vec2(0.05, 0.08), vec2(0.95, 0.78)); cover = 0.65;
    } else if (st == 0 || st == 6) {
      win = rectMask(f, vec2(0.05, 0.16), vec2(0.95, 0.98)); spandrel = step(f.y, 0.16); cover = 0.78;
    } else if (st == 1) {
      win = rectMask(f, vec2(0.22, 0.26), vec2(0.78, 0.84)); cover = 0.3;
    } else if (st == 2) {
      win = step(0.34, f.y) * step(f.y, 0.86) * step(0.03, f.x); cover = 0.5;
    } else if (st == 3) {
      float pil = step(mod(cid.x, 4.0), 0.5);
      win = rectMask(f, vec2(0.16, 0.3), vec2(0.84, 0.78)) * (1.0 - pil); cover = 0.34;
    } else if (st == 4) {
      float ff = fract(uv.y / 9.0);
      win = step(0.62, ff) * step(ff, 0.8) * rectMask(f, vec2(0.1, 0.0), vec2(0.9, 1.0)) * step(uv.y, topH - 1.0); cover = 0.15;
      door = step(uv.y, 4.4) * step(0.0, uv.y) * step(1.5, mod(floor(uv.x / spacing), 3.0)) * rectMask(fract(vec2(uv.x / spacing, 0.5)), vec2(0.08, 0.0), vec2(0.92, 1.0));
      win *= 1.0 - door;
    } else if (st == 5) {
      win = rectMask(f, vec2(0.28, 0.32), vec2(0.72, 0.78)) * step(0.5, mod(cid.x, 2.0)); cover = 0.15;
      door = step(abs(mod(cid.x, 5.0) - 2.0), 0.1) * rectMask(f, vec2(0.3, 0.0), vec2(0.7, 0.72)) * step(cid.y, 0.5) * (1.0 - win);
    }
    win *= step(uv.y, topH - 0.7) * step(0.35, uv.y);
    // anti-alias: fade window detail to an average when cells get sub-pixel
    float fw = max(fwidth(g.x), fwidth(g.y));
    float aa = smoothstep(0.22, 0.75, fw);

    // wall
    float wn = vnoise(uv * vec2(0.6, 1.2) + seed) * 0.08 + big * 0.1;
    vec3 wallC = vWall * (0.9 + wn);
    float streak = smoothstep(0.0, 1.0, vnoise(vec2(uv.x * 0.8, uv.y * 0.05) + seed)) * 0.12;
    wallC *= 1.0 - streak * (1.0 - win);
    wallC *= mix(0.62, 1.0, smoothstep(-0.5, 2.5, uv.y));
    if (st == 3) wallC = mix(wallC, wallC * 1.08, step(mod(cid.x, 4.0), 0.5));
    if (door > 0.5) {
      float rib = step(0.5, fract(uv.y * 3.0));
      wallC = mix(vec3(0.55, 0.56, 0.57), vec3(0.62), rib);
      if (st == 5) wallC = vWall * 0.45 + vec3(0.12, 0.07, 0.03);
    }

    // glass + interior
    float dpt;
    vec3 room = interiorMap(cuv, Vw, N, cell, seed, dpt);
    float rh = hash12(cid + seed * 1.37 + 0.5);
    float flick = hash12(cid + floor(uTime / 97.0 + rh * 5.0));
    float litP = ground ? mix(0.35, 0.95, uNight) : uLitFrac;
    float lit = step(rh * 0.7 + flick * 0.3, litP);
    vec3 lampC = mix(vec3(1.0, 0.78, 0.5), vec3(0.75, 0.85, 1.0), step(0.7, hash11(rh * 91.0)));
    if (hash11(rh * 37.0) > 0.94) lampC = vec3(1.0, 0.35, 0.8);
    float dayAmb = 0.16 * (1.0 - uNight) + 0.015;
    vec3 inside = room * (dayAmb + lit * lampC * (0.3 + 1.25 * uNight));
    float blind = step(1.0 - hash11(rh * 13.0) * 0.6, f.y) * step(0.55, hash11(rh * 7.0));
    inside = mix(inside, (vec3(0.85, 0.82, 0.75) * (dayAmb * 2.5 + lit * lampC * (0.25 + 0.9 * uNight))), blind);
    float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
    bool reflective = st == 0 || st == 6;
    vec3 glassD = vGlass * (reflective ? 0.55 : 0.25);
    vec3 glassE = inside * (1.0 - fres) * (reflective ? 0.55 : 0.85);
    if (spandrel > 0.5 && !ground) { glassE *= 0.0; glassD = vGlass * 0.35; }

    // average for distant views
    vec3 avgD = mix(wallC, glassD, cover);
    float avgLit = uLitFrac * mix(0.7, 1.3, hash12(floor(g / vec2(6.0, 3.0)) + seed));
    vec3 avgE = cover * (vec3(0.03) * (1.0 - uNight) + avgLit * vec3(1.0, 0.82, 0.6) * (0.15 + 1.0 * uNight)) * 0.55;

    vec3 dD = mix(wallC, glassD, win);
    vec3 dE = glassE * win;
    float dR = mix(0.82, reflective ? 0.04 : 0.08, win);
    float dM = mix(0.0, reflective ? 0.85 : 0.6, win);
    fD = mix(dD, avgD, aa); fE = mix(dE, avgE, aa);
    fR = mix(dR, mix(0.82, 0.25, cover), aa); fM = mix(dM, cover * 0.6, aa);
  } else if (part == 1.0) {
    float n = vnoise(vWPos.xz * 1.3) * 0.5 + vnoise(vWPos.xz * 7.0) * 0.5;
    fD = mix(vec3(0.40, 0.40, 0.40), vec3(0.58, 0.57, 0.55), n) * (0.85 + big * 0.3);
    if (st == 5) fD = vWall * (0.75 + 0.35 * vnoise(vec2(vWPos.x * 0.5 + vWPos.z * 0.5, vWPos.y * 6.0)));
    float tile = step(0.94, fract(vWPos.x * 0.5)) + step(0.94, fract(vWPos.z * 0.5));
    fD *= 1.0 - tile * 0.06;
    fR = mix(0.92, 0.35, uWet);
  } else if (part == 2.0 || part == 9.0) {
    fD = vWall * (0.92 + vnoise(vWPos.xz * 0.7 + vWPos.y) * 0.12); fR = 0.75;
  } else if (part == 3.0) {
    fD = vEmis * 0.35 + 0.1; fE = vEmis * (0.9 + 5.5 * uNeon); fR = 0.35;
  } else if (part == 4.0) {
    fD = vWall * 0.6; fM = 0.8; fR = 0.08;
  } else if (part == 5.0) {
    fD = vWall * (N.y < -0.5 ? 0.6 : 1.0) * (0.95 + vnoise(vWPos.xz * 2.0) * 0.08); fR = 0.6;
  } else if (part == 7.0) {
    float n = fbm2(vWPos.xz * 0.8);
    fD = mix(vec3(0.12, 0.28, 0.08), vec3(0.32, 0.48, 0.16), n); fR = 0.9;
  } else if (part == 8.0) {
    fD = vWall * (0.85 + vnoise(vWPos.xz * 3.0 + vWPos.y) * 0.15); fM = 0.55; fR = 0.45;
  } else if (part == 10.0) {
    fD = vec3(0.9); fE = vEmis * (0.05 + uNight * 9.0); fR = 0.3;
  } else if (part == 11.0) {
    // traffic signal lamp: fmisc.w = axis*3 + color + 1
    float code = msc.w - 1.0; float axis = floor(code / 3.0); float colr = code - axis * 3.0;
    float ph = mod(floor(vWPos.x / 125.0 + 0.5) + floor(vWPos.z / 125.0 + 0.5), 2.0) * 0.5;
    float t = fract(uTime / 30.0 + ph);
    if (axis > 0.5) t = fract(t + 0.5);
    float state = t < 0.4 ? 2.0 : (t < 0.5 ? 1.0 : 0.0);
    float on = 1.0 - step(0.5, abs(state - colr));
    vec3 lc = colr < 0.5 ? vec3(1.0, 0.08, 0.05) : (colr < 1.5 ? vec3(1.0, 0.6, 0.05) : vec3(0.1, 1.0, 0.45));
    fD = lc * 0.15; fE = lc * on * (2.0 + uNight * 5.0); fR = 0.2;
  } else if (part == 12.0) {
    // billboard / sign panel with procedural ad graphics
    vec2 bu = fract(vFuv * vec2(0.08, 0.16));
    float h = hash12(floor(vWPos.xz / 20.0));
    vec3 c1 = 0.5 + 0.5 * cos(6.2831 * (h + vec3(0.0, 0.33, 0.67)));
    vec3 c2 = 0.5 + 0.5 * cos(6.2831 * (h + 0.5 + vec3(0.0, 0.33, 0.67)));
    float shape = step(length(bu - vec2(0.3, 0.5)), 0.25) + step(0.6, bu.x) * step(abs(fract(bu.y * 4.0) - 0.5), 0.2) * step(bu.x, 0.92);
    fD = mix(c1, c2, clamp(shape, 0.0, 1.0));
    fE = fD * (0.15 + uNight * 1.6); fR = 0.5;
  }
}
`;

export function createFacadeMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.0, envMapIntensity: 1.0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = G.uTime; shader.uniforms.uNight = G.uNight; shader.uniforms.uLitFrac = G.uLitFrac;
    shader.uniforms.uNeon = G.uNeon; shader.uniforms.uWet = G.uWet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_DECL)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_DECL)
      .replace('#include <map_fragment>', FRAG_MAIN + '\ndiffuseColor.rgb = fD;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = fR;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = fM;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = fE;');
  };
  m.customProgramCacheKey = () => 'facade-v1';
  return m;
}
