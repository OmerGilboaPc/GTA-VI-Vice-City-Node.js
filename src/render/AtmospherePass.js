// Atmosphere post pass (runs on the HDR scene before bloom), using the scene depth buffer:
//  - height fog: an exponential layer hugging the ground and the sea, integrated along each ray,
//    tinted toward the sun (warm haze at golden hour, cool at night);
//  - sun inscatter: forward-scattering glow around the sun in the distance haze;
//  - god rays: a radial blur of the visible sky toward the sun's screen position, so light shafts
//    stream between towers and palms at sunrise and sunset;
//  - night light pollution: a warm-magenta glow over the city on the horizon.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { G } from './globals.js';

const Shader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null },
    uProjInv: { value: new THREE.Matrix4() }, uViewInv: { value: new THREE.Matrix4() },
    uCam: { value: new THREE.Vector3() }, uSunDir: G.uSunDir, uSunColor: G.uSunColor, uFogColor: G.uFogColor, uSkyHorizon: G.uSkyHorizon,
    uNight: G.uNight, uDusk: G.uDusk,
    uSunUV: { value: new THREE.Vector2() }, uSunVis: { value: 0 },
    uFogDensity: { value: 0.012 }, uFogFalloff: { value: 0.045 }, uFogMax: { value: 0.55 },
    uInscatter: { value: 0.35 }, uRays: { value: 0.35 }, uRaysOn: { value: 1 }, uGlow: { value: 1 }, uWet: G.uWet,
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform sampler2D tDepth;
    uniform mat4 uProjInv; uniform mat4 uViewInv; uniform vec3 uCam;
    uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uFogColor; uniform vec3 uSkyHorizon;
    uniform float uNight; uniform float uDusk; uniform vec2 uSunUV; uniform float uSunVis;
    uniform float uFogDensity; uniform float uFogFalloff; uniform float uFogMax; uniform float uInscatter;
    uniform float uRays; uniform float uRaysOn; uniform float uGlow; uniform float uWet;
    varying vec2 vUv;
    vec3 worldAt(vec2 uv, float d) {
      vec4 c = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 v = uProjInv * c; v /= v.w;
      return (uViewInv * v).xyz;
    }
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float d = texture2D(tDepth, vUv).r;
      bool sky = d > 0.99999;
      vec3 wp = worldAt(vUv, sky ? 0.9999 : d);
      vec3 rd = normalize(wp - uCam);
      float dist = sky ? 6000.0 : length(wp - uCam);
      float sunUp = smoothstep(-0.1, 0.08, uSunDir.y);
      float mu = max(dot(rd, uSunDir), 0.0);
      // ---- height fog (analytic integral of a * exp(-b * y) along the ray) ----
      float b = uFogFalloff, a = uFogDensity * (1.0 + uWet * 0.6);
      float ry = abs(rd.y) < 1e-3 ? 1e-3 * sign(rd.y + 1e-6) : rd.y;
      float fogAmt = (a / b) * exp(-max(uCam.y, 0.0) * b) * (1.0 - exp(-dist * ry * b)) / ry;
      fogAmt = clamp(fogAmt * 0.012, 0.0, uFogMax);
      if (sky) fogAmt *= smoothstep(0.25, 0.0, rd.y); // only the horizon band of the sky
      vec3 fogCol = mix(uFogColor, uSkyHorizon, 0.35);
      fogCol += uSunColor * pow(mu, 6.0) * (0.35 + uDusk * 0.9) * sunUp;
      fogCol *= mix(1.0, 0.55, uNight);
      col = mix(col, fogCol, fogAmt);
      // ---- sun inscatter in the distance haze ----
      float haze = 1.0 - exp(-dist * 0.00035);
      col += uSunColor * (pow(mu, 10.0) * 0.6 + pow(mu, 80.0) * 0.8) * haze * uInscatter * sunUp * (1.0 + uDusk * 1.5);
      // ---- night light pollution over the skyline ----
      if (sky) col += vec3(0.30, 0.14, 0.26) * uNight * uGlow * smoothstep(0.22, 0.0, rd.y) * 0.25;
      // ---- god rays: march toward the sun through the sky mask ----
      if (uRaysOn > 0.5 && uSunVis > 0.01) {
        vec2 dir = (uSunUV - vUv);
        float lenD = length(dir);
        vec2 stepv = dir / 28.0;
        vec2 uv = vUv; float acc = 0.0, w = 1.0;
        for (int i = 0; i < 28; i++) {
          uv += stepv;
          if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
          float s = texture2D(tDepth, uv).r > 0.99999 ? 1.0 : 0.0;
          acc += s * w; w *= 0.96;
        }
        acc /= 28.0;
        float fall = exp(-lenD * 2.2);
        col += uSunColor * acc * fall * uRays * uSunVis * (0.6 + uDusk * 1.2);
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const _s = new THREE.Vector3();

export class AtmospherePass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.material = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(Shader.uniforms), vertexShader: Shader.vertexShader, fragmentShader: Shader.fragmentShader, depthTest: false, depthWrite: false });
    // keep shared uniforms shared (clone copied them)
    for (const k of ['uSunDir', 'uSunColor', 'uFogColor', 'uSkyHorizon', 'uNight', 'uDusk', 'uWet']) this.material.uniforms[k] = Shader.uniforms[k];
    this.u = this.material.uniforms;
    this.quad = new FullScreenQuad(this.material);
  }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.u, cam = this.camera;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = this.depthSource?.() || readBuffer.depthTexture; // N8AO renders the scene into its own target
    u.uProjInv.value.copy(cam.projectionMatrixInverse);
    u.uViewInv.value.copy(cam.matrixWorld);
    u.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    // sun position on screen for the god rays
    _s.copy(u.uCam.value).addScaledVector(G.uSunDir.value, 5000).project(cam);
    const onScreen = _s.z < 1 && Math.abs(_s.x) < 1.6 && Math.abs(_s.y) < 1.6;
    u.uSunUV.value.set(_s.x * 0.5 + 0.5, _s.y * 0.5 + 0.5);
    const edge = Math.max(Math.abs(_s.x), Math.abs(_s.y));
    u.uSunVis.value = onScreen ? Math.min(1, (1.6 - edge) / 0.6) * Math.max(0, Math.min(1, G.uSunDir.value.y * 6 + 0.3)) * (1 - G.uNight.value) : 0;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}
