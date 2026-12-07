// Material for the modelled buildings (public/models). All prototypes share one material: their
// textures live in two texture arrays (base colour, emissive) indexed per vertex, so a whole chunk
// of model buildings is one draw call. Adds a per-building pastel tint, reflective glazing by day,
// lit window cells at night, wet-weather sheen and ground-level ambient occlusion.
import * as THREE from 'three';
import { G } from '../globals.js';
import { GLSL_NOISE } from '../shaderLib.js';

const VERT_DECL = /* glsl */`
attribute vec2 muv; attribute vec4 minfo; attribute vec4 mcol; attribute vec4 mtint; attribute float mbase;
varying vec2 vMuv; varying vec4 vInfo; varying vec4 vCol; varying vec4 vTint; varying float vBase;
varying vec3 vWPos; varying vec3 vWNorm;
`;
const VERT_MAIN = /* glsl */`
vMuv = muv; vInfo = minfo; vCol = mcol; vTint = mtint; vBase = mbase;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNorm = normalize(mat3(modelMatrix) * objectNormal);
`;

const FRAG_DECL = /* glsl */`
uniform highp sampler2DArray tBase; uniform highp sampler2DArray tEmis;
uniform float uNight; uniform float uLitFrac; uniform float uWet; uniform float uTime;
varying vec2 vMuv; varying vec4 vInfo; varying vec4 vCol; varying vec4 vTint; varying float vBase;
varying vec3 vWPos; varying vec3 vWNorm;
${GLSL_NOISE}
float mLum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
`;

const FRAG_MAIN = /* glsl */`
vec3 mN = normalize(vWNorm);
vec4 texel = vInfo.x < 254.5 ? texture(tBase, vec3(vMuv, vInfo.x)) : vec4(1.0);
vec3 mD = texel.rgb * vCol.rgb;
float mode = vInfo.w;                       // 0 none, 1 dark-window texture, 2 glass, 3 emissive map
float mR = vInfo.z / 255.0, mM = vCol.a;
float tl = mLum(mD);
// per-building pastel tint on light wall texels
if (mode < 1.5 || mode > 2.5) mD = mix(mD, mD * vTint.rgb * 1.3, smoothstep(0.3, 0.75, tl) * 0.6);
// window cells in world space (vertical faces only)
vec2 tang = normalize(vec2(-mN.z, mN.x) + 1e-5);
vec2 wc = vec2(dot(vWPos.xz, tang) / 3.1, (vWPos.y - vBase) / 3.6);
vec2 cell = floor(wc), cf = fract(wc);
float vert = 1.0 - smoothstep(0.35, 0.6, abs(mN.y));
float hc = hash12(cell + vec2(vTint.a * 97.0, floor(atan(mN.z, mN.x) * 1.3) * 17.0));
float flick = hash12(cell * 1.7 + floor(uTime / 97.0 + hc));
float lit = step(hc * 0.75 + flick * 0.25, uLitFrac * 0.65) * vert;
// softer interior: brighter towards the cell centre, dimmer near the frame (curtains / depth)
vec2 cc = cf - 0.5; float inner = 1.0 - smoothstep(0.1, 0.5, length(cc * vec2(1.0, 1.4)));
lit *= mix(0.35, 1.0, inner) * mix(0.6, 1.0, hash12(cell + 3.1));
vec3 lamp = hc < 0.55 ? vec3(1.0, 0.66, 0.36) : (hc < 0.85 ? vec3(0.7, 0.85, 1.0) : vec3(1.0, 0.4, 0.8));
vec3 mE = vec3(0.0);
if (mode > 0.5 && mode < 1.5) {          // painted windows: dark texels in lit cells glow
  float win = smoothstep(0.34, 0.14, tl);
  mE = lamp * win * lit * uNight * 0.55;
} else if (mode > 1.5 && mode < 2.5) {   // glazing: reflective by day, framed lit cells at night
  float frame = step(0.07, cf.x) * step(cf.x, 0.93) * step(0.1, cf.y) * step(cf.y, 0.86);
  mD *= mix(0.55, 1.0, frame);
  mR = mix(0.25, 0.06, frame); mM = mix(0.3, 0.7, frame);
  mE = lamp * frame * lit * uNight * 0.55;
  mD = mix(mD, mD * 0.25, uNight * frame);
} else if (mode > 2.5) {                 // own emissive map: hide baked lights by day, glow at night
  vec3 e = vInfo.y < 254.5 ? texture(tEmis, vec3(vMuv, vInfo.y)).rgb : vec3(0.0);
  float el = mLum(e);
  mD = mix(mD, vec3(0.14, 0.19, 0.24), clamp(el * 1.5, 0.0, 1.0) * (1.0 - uNight) * 0.7);
  mE = e * uNight * 0.8 * mix(0.25, 1.0, step(hc, uLitFrac + 0.2));
}
// ground contact and street-canyon occlusion
float hb = max(0.0, vWPos.y - vBase);
float ao = mix(0.55, 1.0, smoothstep(0.0, 6.0, hb)) * mix(0.82, 1.0, smoothstep(0.0, 45.0, hb));
mD *= ao;
mR = mix(mR, mR * 0.45, uWet * vert);
diffuseColor.rgb *= mD;
`;

export function createModelBuildingMaterial(tBase, tEmis) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.0, envMapIntensity: 1.0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.tBase = { value: tBase }; shader.uniforms.tEmis = { value: tEmis };
    shader.uniforms.uNight = G.uNight; shader.uniforms.uLitFrac = G.uLitFrac; shader.uniforms.uWet = G.uWet; shader.uniforms.uTime = G.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_DECL)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_DECL)
      .replace('#include <map_fragment>', FRAG_MAIN)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mR;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mM;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = mE;');
  };
  m.customProgramCacheKey = () => 'model-building-v1';
  return m;
}
