import * as THREE from 'three';

// Uniforms shared by every custom shader (time of day, weather, etc.).
export const G = {
  uTime: { value: 0 },
  uNight: { value: 0 },          // 0 = full day, 1 = full night
  uDusk: { value: 0 },           // golden hour / dusk strength
  uWet: { value: 0 },            // road wetness from rain
  uRain: { value: 0 },           // rain falling right now (ripples)
  uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2).normalize() },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  uLitFrac: { value: 0.1 },      // fraction of lit windows
  uNeon: { value: 0.3 },         // neon intensity
  uCamPos: { value: new THREE.Vector3() },
  uWaveAmp: { value: 1 },
  uSkyTop: { value: new THREE.Color(0.2, 0.4, 0.8) },
  uSkyHorizon: { value: new THREE.Color(0.7, 0.8, 0.9) },
  uFogColor: { value: new THREE.Color(0.7, 0.8, 0.9) },
  // world-space occlusion map (see occlusionMap.js); a blank 1x1 texture until it is built
  uOccMap: { value: new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat) },
  uOccRect: { value: new THREE.Vector4(0, 0, 1, 1) },
};
G.uOccMap.value.needsUpdate = true;

// PBR material arrays (see world/materials/MaterialLibrary.js). Placeholders until loaded.
export const MAT_COUNT = 16;
function placeholderArray() {
  const t = new THREE.DataArrayTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, 1);
  t.needsUpdate = true; return t;
}
export const M = {
  tMatA: { value: placeholderArray() }, tMatN: { value: placeholderArray() }, tMatR: { value: placeholderArray() },
  uMatOn: { value: 0 },          // 0 until the library has loaded (or when disabled in the debug menu)
  uMatInfo: { value: Array.from({ length: MAT_COUNT }, () => new THREE.Vector4(0.5, 0, 1, 0)) }, // 1/size, tint, 1/avgLum, -
  uMatAvg: { value: Array.from({ length: MAT_COUNT }, () => new THREE.Color(0.6, 0.6, 0.6)) },
  uNormalStr: { value: 1.0 },    // normal map strength
  uReveal: { value: 1.0 },       // window recess depth multiplier
  uWeathering: { value: 1.0 },   // streaks / dirt amount
  uGlassVar: { value: 1.0 },     // per-panel glass tint / polish / warp
  uRoofWear: { value: 1.0 },
  uGlassRefl: { value: 1.0 },
  uRoadWear: { value: 1.0 },     // road patches, manholes, gutter grime, chipped paint    // extra environment reflection on curtain glass     // roof tile jitter, grime, tar patches
  uMatFar: { value: 900 },       // distance where materials have faded to their average
  uTileMul: { value: 1.0 },      // texture tiling multiplier
};
