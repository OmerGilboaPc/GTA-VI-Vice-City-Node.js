// Shared GLSL for ground surfaces (terrain, roads, sidewalks): adds real texture detail from the
// PBR material arrays (photo-scanned grass, sand, asphalt, pavement) on top of the tuned base
// colours, plus normal-map relief. Fades out with distance; off until the library has loaded.
import { M, MAT_COUNT } from '../globals.js';
import { MATERIAL_INDEX as MI } from '../../world/materials/manifest.js';

export const GROUND_LAYERS = { asphalt: MI.asphalt, pavement: MI.pavement, grass: MI.grass, sand: MI.sand };

export const GLSL_GROUND = /* glsl */`
uniform highp sampler2DArray tMatA; uniform highp sampler2DArray tMatN;
uniform float uMatOn; uniform vec4 uMatInfo[${MAT_COUNT}]; uniform vec3 uMatAvg[${MAT_COUNT}]; uniform float uNormalStr; uniform float uTileMul; uniform float uRoadWear;
// colour ratio (texture / its average) and tangent-space normal of a material layer at world xz
vec3 groundDetail(float L, vec2 p, out vec2 nxy) {
  int li = int(L);
  vec2 t = p * uMatInfo[li].x * uTileMul;
  // anti-tiling: blend with a rotated, rescaled second sample by a slow noise, so the photo
  // texture never repeats as a visible grid across a street or lawn
  vec2 t2 = mat2(0.80, -0.60, 0.60, 0.80) * t * 0.71 + 0.37;
  float w = smoothstep(0.3, 0.7, vnoise(p * 0.045 + L * 3.1));
  vec3 a = mix(texture(tMatA, vec3(t, L)).rgb, texture(tMatA, vec3(t2, L)).rgb, w);
  vec3 n1 = texture(tMatN, vec3(t, L)).xyz * 2.0 - 1.0, n2 = texture(tMatN, vec3(t2, L)).xyz * 2.0 - 1.0;
  n2.xy = mat2(0.80, 0.60, -0.60, 0.80) * n2.xy;
  vec3 n = mix(n1, n2, w);
  nxy = vec2(n.x, -n.y);
  return a / max(uMatAvg[li], vec3(0.03));
}
`;

// copy the material uniforms onto a shader in onBeforeCompile
export function attachGroundUniforms(shader) {
  for (const k of ['tMatA', 'tMatN', 'uMatOn', 'uMatInfo', 'uMatAvg', 'uNormalStr', 'uTileMul', 'uRoadWear']) shader.uniforms[k] = M[k];
}
