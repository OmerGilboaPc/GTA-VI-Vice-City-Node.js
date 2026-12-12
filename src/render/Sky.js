// Procedural sky (gradient atmosphere, sun, moon, stars, two cloud layers), time of day,
// sun/moon/hemisphere lighting and environment-map regeneration.
import * as THREE from 'three';
import { CityShadows } from './CityShadows.js';
import { G } from './globals.js';
import { GLSL_NOISE } from './shaderLib.js';
import { clamp, lerp, smoothstep } from '../core/math.js';

// [hour, skyTop, horizon, sunColor, sunIntensity, hemiSky, hemiGround, hemiIntensity, fog, exposure]
const KEYS = [
  [0, 0x060a1c, 0x231c46, 0x8a9ccc, 0.22, 0x1a2244, 0x0c0c14, 0.35, 0x1c1a36, 1.05],
  [4.8, 0x0c1230, 0x3a3060, 0x8a9ccc, 0.18, 0x22284c, 0x101018, 0.35, 0x2c2848, 1.05],
  [5.8, 0x2a3a78, 0xf08a7a, 0xff9a70, 0.6, 0x4a5a90, 0x2a2228, 0.45, 0xb88a90, 1.0],
  [7.0, 0x4a7ad0, 0xf6c8a8, 0xffd2a8, 2.0, 0xa8b8d4, 0x7a6a54, 0.6, 0xd8c4b8, 0.85],
  [9.5, 0x2c6ad8, 0xa8d2f2, 0xfff1e0, 2.7, 0xb4c6dc, 0x8a7c64, 0.68, 0xbcd6ec, 0.8],
  [14.5, 0x2a66d4, 0xa4d0f2, 0xfff4e8, 2.8, 0xb4c6dc, 0x8a7c64, 0.68, 0xbcd6ec, 0.8],
  [16.8, 0x3a68c8, 0xf4d2a6, 0xffcf8a, 2.4, 0xb0b8d0, 0x8a7258, 0.62, 0xe2cdb0, 0.82],
  [18.2, 0x4a58b0, 0xffa070, 0xff8a48, 1.5, 0xa098b0, 0x6a4a3a, 0.55, 0xe8a68a, 0.95],
  [19.1, 0x2a2a7a, 0xd8607a, 0xff6a50, 0.4, 0x4c4c8e, 0x2a1c2c, 0.45, 0x8a5280, 1.05],
  [20.3, 0x100c30, 0x46306c, 0x8a9ccc, 0.2, 0x2a2654, 0x0e0c16, 0.38, 0x322a56, 1.08],
  [24, 0x060a1c, 0x231c46, 0x8a9ccc, 0.22, 0x1a2244, 0x0c0c14, 0.35, 0x1c1a36, 1.05],
];
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
function lerpHex(a, b, t, out) { _c1.setHex(a); _c2.setHex(b); return out.copy(_c1).lerp(_c2, t); }

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = normalize(wp.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * wp;
  gl_Position.z = gl_Position.w * 0.99999;
}`;
const SKY_FRAG = /* glsl */`
uniform vec3 uSkyTop; uniform vec3 uSkyHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uMoonDir;
uniform float uNight; uniform float uTime; uniform float uCloud; uniform float uStorm; uniform vec3 uFogColor; uniform float uCloudsOn;
uniform vec3 uCamPos;
varying vec3 vDir;
${GLSL_NOISE}
float cloudFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.07 + vec2(13.1, 7.7); a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  float h = clamp(y, 0.0, 1.0);
  vec3 sky = mix(uSkyHorizon, uSkyTop, pow(h, 0.5));
  // horizon haze band and below-horizon fade to fog/ocean haze
  sky = mix(sky, uFogColor, smoothstep(0.08, -0.05, y) * 0.9);
  float sd = max(dot(d, uSunDir), 0.0);
  float sunUp = smoothstep(-0.12, 0.05, uSunDir.y);
  sky += uSunColor * (pow(sd, 6.0) * 0.28 + pow(sd, 48.0) * 0.5) * sunUp;
  float disk = smoothstep(0.9993, 0.99965, sd);
  sky += uSunColor * disk * 22.0 * sunUp * (1.0 - uStorm);
  // moon & stars
  float md = max(dot(d, uMoonDir), 0.0);
  sky += vec3(0.85, 0.9, 1.0) * smoothstep(0.9994, 0.99975, md) * 3.0 * uNight;
  sky += vec3(0.4, 0.45, 0.7) * pow(md, 30.0) * 0.12 * uNight;
  if (uNight > 0.01 && y > 0.0) {
    vec3 sp = d * 420.0; vec2 cell = floor(sp.xz / (sp.y + 60.0) * 60.0);
    float st = hash12(cell);
    float tw = 0.6 + 0.4 * sin(uTime * 3.0 + st * 40.0);
    sky += vec3(0.9, 0.92, 1.0) * step(0.9975, st) * tw * uNight * smoothstep(0.02, 0.25, y) * (1.0 - uCloud);
  }
  // clouds: one cumulus layer + one high cirrus layer, projected on planes
  if (uCloudsOn > 0.5 && y > 0.005) {
    float t = 1800.0 / y;
    vec2 p = (uCamPos.xz + d.xz * t) * 0.00028 + vec2(uTime * 0.0035, uTime * 0.0012);
    float n = cloudFbm(p);
    float cov = mix(0.62, 0.32, uCloud);
    float c = smoothstep(cov, cov + 0.22, n);
    float n2 = cloudFbm(p + uSunDir.xz * 0.06);
    float shade = clamp(0.55 + (n - n2) * 3.0, 0.2, 1.0);
    vec3 lit = mix(uSkyHorizon * 0.9 + 0.15, uSunColor * 1.1 + 0.05, sunUp * 0.8);
    vec3 cc = mix(uSkyTop * 0.6 + uFogColor * 0.35, lit, shade);
    cc = mix(cc, vec3(0.32, 0.33, 0.36) * (0.4 + 0.6 * sunUp), uStorm * 0.8);
    cc += uSunColor * pow(sd, 10.0) * 0.6 * sunUp * (1.0 - c * 0.5);
    float fade = smoothstep(0.0, 0.18, y);
    sky = mix(sky, cc, c * fade * 0.95);
    float t2 = 7000.0 / y;
    vec2 p2 = (uCamPos.xz + d.xz * t2) * 0.00007 + vec2(uTime * 0.0012, 0.0);
    float ci = smoothstep(0.55, 0.9, cloudFbm(p2 * vec2(1.0, 4.0)));
    sky = mix(sky, lit * 1.05 + 0.05, ci * 0.35 * fade * (1.0 - uStorm));
  }
  sky = mix(sky, vec3(dot(sky, vec3(0.33))) * 0.6, uStorm * 0.5);
  gl_FragColor = vec4(sky, 1.0);
}`;

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.hour = 17.6;
    this.timeScale = 1; // game minutes per real second: 1 real minute = 1 game hour
    this.uniforms = {
      uSkyTop: G.uSkyTop, uSkyHorizon: G.uSkyHorizon, uSunDir: G.uSunDir, uSunColor: G.uSunColor,
      uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uNight: G.uNight, uTime: G.uTime,
      uCloud: { value: 0.25 }, uStorm: { value: 0 }, uFogColor: G.uFogColor, uCloudsOn: { value: 1 }, uCamPos: G.uCamPos,
    };
    this.material = new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 24), this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -10;
    scene.add(this.mesh);

    // env-map scene (sky only)
    this.envScene = new THREE.Scene();
    this.envMesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.material);
    this.envScene.add(this.envMesh);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null; this.envTimer = 0;

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.3;
    scene.add(this.sun); scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x9cc4ee, 0x7a7058, 0.7);
    scene.add(this.hemi);
    this.fog = new THREE.FogExp2(0xbcd6ec, 0.00018);
    scene.fog = this.fog;
    this.exposure = 0.9;
    this.sunMul = 1.3; this.fillMul = 0.62; // daylight balance (Graphics debug sliders)
    this.weatherDim = 0; this.fogBoost = 0;
    this.update(0, new THREE.Vector3());
    this.updateEnv();
  }

  // cascaded shadows over the whole view (CityShadows); 0 cascades = the single sun shadow box
  setCascades(camera, cascades, far, size) {
    this.csm ??= new CityShadows(this.scene, camera);
    this.csm.configure(cascades, far, size);
    this.sun.castShadow = !this.csm.enabled;
    this.sun.visible = !this.csm.enabled;
  }

  setShadowQuality(size, range) {
    this.shadowRange = range;
    const s = this.sun.shadow;
    if (s.map) { s.map.dispose(); s.map = null; }
    s.mapSize.set(size, size);
    const cam = s.camera;
    cam.left = -range; cam.right = range; cam.top = range; cam.bottom = -range; cam.near = 1; cam.far = 1600;
    cam.updateProjectionMatrix();
  }

  get isNight() { return G.uNight.value > 0.5; }

  update(dt, camPos) {
    this.hour = (this.hour + (dt * this.timeScale) / 60) % 24;
    const hr = this.hour;
    let k = 0; while (k < KEYS.length - 2 && KEYS[k + 1][0] <= hr) k++;
    const A = KEYS[k], B = KEYS[k + 1], t = smoothstep(0, 1, (hr - A[0]) / (B[0] - A[0]));
    lerpHex(A[1], B[1], t, G.uSkyTop.value);
    lerpHex(A[2], B[2], t, G.uSkyHorizon.value);
    const sunCol = lerpHex(A[3], B[3], t, new THREE.Color());
    lerpHex(A[8], B[8], t, G.uFogColor.value);
    const storm = this.uniforms.uStorm.value;
    if (storm > 0) {
      const grey = new THREE.Color(0.42, 0.45, 0.5).multiplyScalar(1 - G.uNight.value * 0.8);
      G.uSkyTop.value.lerp(grey, storm * 0.85); G.uSkyHorizon.value.lerp(grey, storm * 0.8); G.uFogColor.value.lerp(grey, storm * 0.85);
    }
    G.uSunColor.value.copy(sunCol);

    // sun path: rises in the east (+x), culminates in the south (+z), sets in the west (-x)
    const st = (hr - 6) / 12;
    const ang = st * Math.PI;
    const sunDir = new THREE.Vector3(Math.cos(ang), Math.sin(ang) * 0.93, Math.sin(ang) * 0.38).normalize();
    const moonDir = sunDir.clone().negate(); moonDir.y = Math.abs(moonDir.y) * 0.8 + 0.15; moonDir.normalize();
    G.uSunDir.value.copy(sunDir);
    this.uniforms.uMoonDir.value.copy(moonDir);

    const night = 1 - smoothstep(-0.1, 0.12, sunDir.y);
    G.uNight.value = night;
    G.uDusk.value = smoothstep(0.35, 0.05, Math.abs(sunDir.y)) * (1 - night * 0.5);
    G.uLitFrac.value = lerp(0.05, 0.5, smoothstep(0.25, 0.95, night + G.uDusk.value * 0.15)) + storm * 0.08;
    G.uNeon.value = lerp(0.12, 1.0, smoothstep(0.0, 0.8, night + G.uDusk.value * 0.5));

    const sunUp = sunDir.y > -0.05;
    const lightDir = sunUp ? sunDir : moonDir;
    const lightInt = lerp(A[4], B[4], t) * (1 - storm * 0.75);
    this.sun.color.copy(sunUp ? sunCol : new THREE.Color(0.55, 0.65, 0.95));
    this.sun.intensity = sunUp ? lightInt * smoothstep(-0.05, 0.1, sunDir.y) + 0.0 : 0.32 * (1 - storm);
    this.hemi.color.setHex(A[5]).lerp(_c2.setHex(B[5]), t);
    this.hemi.groundColor.setHex(A[6]).lerp(_c2.setHex(B[6]), t);
    this.hemi.intensity = lerp(A[7], B[7], t) * (1 - storm * 0.3);
    this.exposure = lerp(A[9], B[9], t);
    this.fog.color.copy(G.uFogColor.value);
    this.fog.density = (0.00013 + storm * 0.0004 + this.fogBoost) * (1 + night * 0.2) * (this.fogMul ?? 1);

    // shadow camera follows the focus point, snapped to texels to avoid shimmering
    const r = this.shadowRange || 200;
    const dist = 700;
    const tex = (r * 2) / (this.sun.shadow.mapSize.x || 2048);
    const fx = Math.round(camPos.x / tex) * tex, fz = Math.round(camPos.z / tex) * tex;
    this.sun.target.position.set(fx, camPos.y * 0 + 0, fz);
    this.sun.position.set(fx + lightDir.x * dist, lightDir.y * dist, fz + lightDir.z * dist);
    this.sun.target.updateMatrixWorld();
    // daylight contrast: a stronger sun against a weaker sky fill (multipliers fade out at night)
    const day = 1 - night;
    this.sun.intensity *= lerp(1, this.sunMul, day);
    this.hemi.intensity *= lerp(1, this.fillMul, day);
    if (this.csm?.enabled) this.csm.update(lightDir, this.sun.color, this.sun.intensity);

    this.mesh.position.copy(camPos);
    G.uCamPos.value.copy(camPos);
    this.envTimer -= dt;
  }

  // Regenerate the reflection environment from the current sky (cheap, done every few seconds).
  updateEnv(force = false) {
    if (!force && this.envTimer > 0) return;
    this.envTimer = 3.0;
    const saved = G.uCamPos.value.clone();
    G.uCamPos.value.set(0, 0, 0);
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000, { size: 128 });
    G.uCamPos.value.copy(saved);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.skyEnv = rt.texture;
    this.scene.environment = this.cityEnv || rt.texture; // CityProbe supplies a city capture when enabled
    this.scene.environmentIntensity = lerp(0.36, 0.3, G.uNight.value) * (this.envMul ?? 1);
  }
}
