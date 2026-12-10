// Shared GLSL for ground surfaces (terrain, roads, sidewalks): adds real texture detail from the
// PBR material arrays (photo-scanned grass, sand, asphalt, pavement) on top of the tuned base
// colours, plus normal-map relief. Fades out with distance; off until the library has loaded.
import { M, MAT_COUNT } from '../globals.js';
import { MATERIAL_INDEX as MI } from '../../world/materials/manifest.js';

export const GROUND_LAYERS = { asphalt: MI.asphalt, pavement: MI.pavement, grass: MI.grass, sand: MI.sand };

export const GLSL_GROUND = /* glsl */`
uniform highp sampler2DArray tMatA; uniform highp sampler2DArray tMatN;
uniform float uMatOn; uniform vec4 uMatInfo[${MAT_COUNT}]; uniform vec3 uMatAvg[${MAT_COUNT}]; uniform float uNormalStr; uniform float uTileMul;
// colour ratio (texture / its average) and tangent-space normal of a material layer at world xz
vec3 groundDetail(float L, vec2 p, out vec2 nxy) {
  int li = int(L);
  vec2 t = p * uMatInfo[li].x * uTileMul;
  vec3 a = texture(tMatA, vec3(t, L)).rgb;
  vec3 n = texture(tMatN, vec3(t, L)).xyz * 2.0 - 1.0;
  nxy = vec2(n.x, -n.y);
  return a / max(uMatAvg[li], vec3(0.03));
}
`;

// copy the material uniforms onto a shader in onBeforeCompile
export function attachGroundUniforms(shader) {
  for (const k of ['tMatA', 'tMatN', 'uMatOn', 'uMatInfo', 'uMatAvg', 'uNormalStr', 'uTileMul']) shader.uniforms[k] = M[k];
}
