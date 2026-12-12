// WebGL renderer + post-processing chain (bloom, colour grading, tone mapping, anti-aliasing)
// with quality presets and dynamic resolution scaling.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { G } from './globals.js';
import { AtmospherePass } from './AtmospherePass.js';

// Keep every lit material's HDR output finite. The scene renders into half-float targets
// (max ~65504): a mirror-like glint under a nearby point light can exceed that and become Inf,
// which the reflection probe and the bloom blur would then spread across the whole screen.
THREE.ShaderChunk.opaque_fragment = THREE.ShaderChunk.opaque_fragment.replace(
  'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
  'outgoingLight = clamp( outgoingLight, vec3( 0.0 ), vec3( 2000.0 ) );\nif ( any( isnan( outgoingLight ) ) ) outgoingLight = vec3( 0.0 );\ngl_FragColor = vec4( outgoingLight, diffuseColor.a );',
);

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uNight: G.uNight, uDusk: G.uDusk, uTime: G.uTime,
    uVignette: { value: 0.22 }, uSat: { value: 1.03 }, uFlash: { value: 0 }, uDamage: { value: 0 }, uWasted: { value: 0 },
    uRain: { value: 0 }, uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, uSharpen: { value: 0.25 },
    uSpeed: { value: 0 }, uLensRain: { value: 1 }, uMotionBlur: { value: 1 }, uFilm: { value: 1 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uNight; uniform float uDusk; uniform float uTime;
    uniform float uVignette; uniform float uSat; uniform float uFlash; uniform float uDamage; uniform float uWasted; uniform float uRain;
    uniform vec2 uTexel; uniform float uSharpen; uniform float uSpeed; uniform float uLensRain; uniform float uMotionBlur; uniform float uFilm;
    varying vec2 vUv;
    float h12(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    // raindrops on the lens: a few drops per cell that slide down and refract the image
    vec2 lensDrops(vec2 uv, float t, out float mask) {
      vec2 offs = vec2(0.0); mask = 0.0;
      for (int k = 0; k < 2; k++) {
        float sc = k == 0 ? 7.0 : 13.0;
        vec2 g = uv * vec2(sc * 1.6, sc);
        vec2 id = floor(g); vec2 f = fract(g) - 0.5;
        float r = h12(id + float(k) * 7.3);
        if (r < 0.62) continue;
        float life = fract(t * (0.08 + r * 0.1) + r * 9.0);
        vec2 c = vec2((h12(id + 3.1) - 0.5) * 0.6, 0.35 - life * 0.9 * step(0.85, r));
        vec2 dv = (f - c) * vec2(1.6, 1.0);
        float d = length(dv);
        float rad = 0.16 + 0.12 * h12(id + 1.7);
        float m = smoothstep(rad, rad * 0.6, d) * (1.0 - smoothstep(0.75, 1.0, life));
        offs += dv * m * 0.06; mask = max(mask, m);
      }
      return offs;
    }
    void main(){
      vec2 uv = vUv;
      float dropMask = 0.0;
      if (uRain * uLensRain > 0.01) uv += lensDrops(vUv, uTime, dropMask) * uRain * uLensRain;
      vec4 c = texture2D(tDiffuse, uv);
      vec3 col = c.rgb;
      // contrast-adaptive sharpening (offsets the softness of dynamic resolution / AA)
      if (uSharpen > 0.0) {
        vec3 n = texture2D(tDiffuse, uv + vec2(0.0, uTexel.y)).rgb, s = texture2D(tDiffuse, uv - vec2(0.0, uTexel.y)).rgb;
        vec3 e = texture2D(tDiffuse, uv + vec2(uTexel.x, 0.0)).rgb, w = texture2D(tDiffuse, uv - vec2(uTexel.x, 0.0)).rgb;
        vec3 mn = min(col, min(min(n, s), min(e, w))), mx = max(col, max(max(n, s), max(e, w)));
        vec3 amp = clamp(min(mn, 2.0 - mx) / max(mx, 1e-4), 0.0, 1.0);
        vec3 wgt = -sqrt(amp) * uSharpen * 0.2;
        col = max((col + (n + s + e + w) * wgt) / (1.0 + 4.0 * wgt), 0.0);
      }
      // speed blur: radial smear toward the screen edges at high speed
      if (uSpeed * uMotionBlur > 0.01) {
        vec2 dir = (uv - 0.5); float k = uSpeed * uMotionBlur * 0.035 * smoothstep(0.1, 0.6, length(dir));
        vec3 acc = col;
        for (int i = 1; i <= 6; i++) acc += texture2D(tDiffuse, uv - dir * k * float(i) / 6.0).rgb;
        col = acc / 7.0;
      }
      col = mix(col, col * 1.08 + 0.01, dropMask * uRain * uLensRain * 0.5);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // filmic contrast: a log-space S around mid-grey (deeper shadows, brighter lights; the
      // Neutral tone mapper after this pass rolls the highlights off), plus cool shadows and warm
      // highlights by day
      if (uFilm > 0.0) {
        float lc = max(l, 1e-4);
        float lf = 0.18 * pow(lc / 0.18, 1.0 + 0.14 * uFilm);
        col *= lf / lc; l = lf;
        float dayK = uFilm * (1.0 - uNight) * (1.0 - uDusk * 0.6);
        vec3 tone = mix(vec3(0.95, 0.99, 1.06), vec3(1.04, 1.0, 0.95), smoothstep(0.03, 0.5, l));
        col *= mix(vec3(1.0), tone, dayK * 0.6);
      }
      // saturation (a touch more at dusk for the neon/pastel look)
      col = mix(vec3(l), col, uSat + uDusk * 0.06 - uWasted * 1.0);
      // split toning: magenta-ish highlights at dusk, teal shadows at night
      vec3 shadowTint = mix(vec3(1.0), vec3(0.86, 0.95, 1.12), uNight * 0.7 + uDusk * 0.3);
      vec3 highTint = mix(vec3(1.0), vec3(1.08, 0.96, 1.04), uDusk);
      col *= mix(shadowTint, highTint, smoothstep(0.0, 1.2, l));
      // vignette
      vec2 d = vUv - 0.5;
      float v = 1.0 - dot(d, d) * uVignette * 2.2;
      col *= v;
      // damage / wasted
      col = mix(col, col * vec3(1.4, 0.35, 0.35), uDamage * smoothstep(0.15, 0.7, length(d)));
      col += uFlash;
      // film grain
      col += (h12(vUv * 1000.0 + fract(uTime)) - 0.5) * 0.012;
      gl_FragColor = vec4(max(col, 0.0), c.a);
    }`,
};

export class Renderer {
  constructor(container, quality) {
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, logarithmicDepthBuffer: false });
    r.setPixelRatio(1);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    r.toneMapping = THREE.NeutralToneMapping; // keeps pastel and neon hues true
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);
    this.renderer = r;
    this.canvas = r.domElement;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 9000);
    this.scale = 1; // dynamic resolution factor
    this.quality = quality;
    this.frameTimes = [];
    this._composerReady = false;
    window.addEventListener('resize', () => this.resize());
  }

  init(scene) {
    this.scene = scene;
    this.buildComposer();
    this.resize();
  }

  buildComposer() {
    const r = this.renderer, q = this.quality;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    // HDR scene target with a depth texture (atmosphere pass) and optional MSAA
    const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: THREE.HalfFloatType, samples: q.msaa || 0 });
    rt.depthTexture = new THREE.DepthTexture(Math.max(1, size.x), Math.max(1, size.y), THREE.UnsignedIntType);
    this.composer = new EffectComposer(r, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.atmosphere = new AtmospherePass(this.camera);
    this.atmosphere.enabled = !!q.atmosphere;
    this.atmosphere.u.uRaysOn.value = q.godRays ? 1 : 0;
    this.composer.addPass(this.atmosphere);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.55, 0.55, 0.92);
    this.bloom.enabled = q.bloom;
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.grade.uniforms.uSharpen.value = q.sharpen ?? 0.25;
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    this.aa = q.aa === 'smaa' ? new SMAAPass() : new FXAAPass();
    this.composer.addPass(this.aa);
    this._composerReady = true;
  }

  // Screen-space ambient occlusion (N8AO, loaded on demand). It renders the scene itself, so it
  // replaces the plain render pass while it is on; the atmosphere pass reads its depth buffer.
  async setAO(on) {
    if (on && !this.n8ao) {
      const { N8AOPass } = await import('n8ao');
      const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      const p = new N8AOPass(this.scene, this.camera, Math.max(1, s.x), Math.max(1, s.y));
      Object.assign(p.configuration, { aoRadius: 3.0, distanceFalloff: 1.2, intensity: 2.6, halfRes: true, gammaCorrection: false, aoSamples: 16, denoiseSamples: 8, denoiseRadius: 12, screenSpaceRadius: false });
      p.configuration.color.set(0, 0, 0);
      this.n8ao = p;
      this.composer.insertPass(p, 0);
      this.resize();
    }
    if (this.n8ao) {
      this.n8ao.enabled = on;
      this.renderPass.enabled = !on;
      this.atmosphere.depthSource = on ? () => this.n8ao.beautyRenderTarget.depthTexture : null;
    }
    this.aoOn = on;
  }

  // rebuild the post chain (MSAA sample count changes need a new render target)
  rebuildComposer() {
    const keep = { bloom: this.bloom && { e: this.bloom.enabled, s: this.bloom.strength, t: this.bloom.threshold, r: this.bloom.radius }, grade: this.grade && Object.fromEntries(Object.entries(this.grade.uniforms).map(([k, v]) => [k, v.value])) };
    this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose();
    this.n8ao?.dispose?.(); this.n8ao = null;
    this.buildComposer();
    if (this.aoOn) this.setAO(true);
    if (keep.bloom) Object.assign(this.bloom, { enabled: keep.bloom.e, strength: keep.bloom.s, threshold: keep.bloom.t, radius: keep.bloom.r });
    if (keep.grade) for (const [k, v] of Object.entries(keep.grade)) if (k !== 'tDiffuse' && this.grade.uniforms[k] && typeof v !== 'object') this.grade.uniforms[k].value = v;
    this.resize();
  }

  setQuality(q) {
    const prev = this.quality;
    this.quality = q;
    if (this.composer && (prev.msaa || 0) !== (q.msaa || 0)) { this.rebuildComposer(); return; }
    if (this.bloom) this.bloom.enabled = q.bloom;
    if (this.atmosphere) { this.atmosphere.enabled = !!q.atmosphere; this.atmosphere.u.uRaysOn.value = q.godRays ? 1 : 0; }
    if (this.grade) this.grade.uniforms.uSharpen.value = q.sharpen ?? 0.25;
    if (this.composer) {
      const wantSmaa = q.aa === 'smaa';
      if (wantSmaa !== this.aa instanceof SMAAPass) {
        this.composer.removePass(this.aa);
        this.aa.dispose?.();
        this.aa = wantSmaa ? new SMAAPass() : new FXAAPass();
        this.composer.addPass(this.aa);
      }
    }
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 2) * this.quality.pixelRatio * this.scale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.grade?.uniforms.uTexel.value.set(1 / Math.max(1, w * pr), 1 / Math.max(1, h * pr));
    }
  }

  // Dynamic resolution: keep frame time near the target (30 FPS floor)
  adapt(dt) {
    if (this.fixedScale) return; // debug menu: fixed render scale
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 45) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    const prev = this.scale;
    if (avg > 1 / 30) this.scale = Math.max(0.55, this.scale - 0.08);
    else if (avg < 1 / 55) this.scale = Math.min(1, this.scale + 0.05);
    if (Math.abs(prev - this.scale) > 0.001) this.resize();
  }

  render(exposure) {
    this.renderer.info.reset();
    this.renderer.toneMappingExposure = this.exposureOverride || exposure;
    this.composer.render();
  }
}
