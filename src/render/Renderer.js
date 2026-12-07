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

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uNight: G.uNight, uDusk: G.uDusk, uTime: G.uTime,
    uVignette: { value: 0.22 }, uSat: { value: 1.03 }, uFlash: { value: 0 }, uDamage: { value: 0 }, uWasted: { value: 0 },
    uRain: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uNight; uniform float uDusk; uniform float uTime;
    uniform float uVignette; uniform float uSat; uniform float uFlash; uniform float uDamage; uniform float uWasted; uniform float uRain;
    varying vec2 vUv;
    float h12(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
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
    const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(r, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.55, 0.55, 0.92);
    this.bloom.enabled = q.bloom;
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    this.aa = q.aa === 'smaa' ? new SMAAPass() : new FXAAPass();
    this.composer.addPass(this.aa);
    this._composerReady = true;
  }

  setQuality(q) {
    this.quality = q;
    if (this.bloom) this.bloom.enabled = q.bloom;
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
