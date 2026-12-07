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
