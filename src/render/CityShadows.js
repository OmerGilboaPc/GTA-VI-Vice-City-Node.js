// Cascaded sun shadows for the whole visible city (instead of one 300 m shadow box).
// Built on three's CSM frustum maths and shader chunks (three/addons/csm), with two changes:
//  - every lit material is hooked automatically (Mesh.onBeforeRender) and keeps its own
//    onBeforeCompile: the CSM uniforms are shared objects chained in front of it;
//  - the near cascade renders every frame, far cascades only every few frames (their maps and
//    matrices stay consistent because three only moves a shadow camera when it re-renders it).
import * as THREE from 'three';
import { CSMFrustum } from 'three/examples/jsm/csm/CSMFrustum.js';
import { CSMShader } from 'three/examples/jsm/csm/CSMShader.js';

const _camToLight = new THREE.Matrix4(), _lightOri = new THREE.Matrix4(), _lightOriInv = new THREE.Matrix4();
const _lsFrustum = new CSMFrustum({ webGL: true }), _bbox = new THREE.Box3(), _center = new THREE.Vector3();
const _origin = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const LIT = (m) => m && !m.isShaderMaterial && (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial);
// split fractions of the far distance, per cascade count (near cascade kept tight for sharp shadows)
const SPLITS = { 2: [0.12, 1], 3: [0.07, 0.25, 1], 4: [0.045, 0.14, 0.4, 1] };

let injected = false;
function inject() {
  if (injected) return;
  THREE.ShaderChunk.lights_fragment_begin = CSMShader.lights_fragment_begin;
  THREE.ShaderChunk.lights_pars_begin = CSMShader.lights_pars_begin;
  injected = true;
}

export class CityShadows {
  constructor(scene, camera) {
    this.scene = scene; this.camera = camera;
    this.lights = []; this.frustums = []; this.breaks = [];
    this.main = new CSMFrustum({ webGL: true });
    this.cascades = 0; this.maxFar = 1500; this.size = 2048;
    this.farEvery = 4;          // far cascades re-render every N frames
    this.margin = 450;          // light-space margin behind each cascade (tall towers cast in)
    this.biasScale = 1;
    this.uniforms = { CSM_cascades: { value: [] }, cameraNear: { value: 0.1 }, shadowFar: { value: this.maxFar } };
    this.materials = new Set();
    this.frame = 0;
    this.direction = new THREE.Vector3(0, -1, 0);
    const self = this;
    // hook every lit material the first time it is drawn (before its program is built)
    const prev = THREE.Mesh.prototype.onBeforeRender;
    THREE.Mesh.prototype.onBeforeRender = function (r, s, c, g, material) {
      if (self.cascades && LIT(material) && !material.userData.csm) self.patch(material);
      prev.call(this, r, s, c, g, material);
    };
  }

  get enabled() { return this.cascades > 0; }

  // (re)configure: cascades 0 disables
  configure(cascades, maxFar = this.maxFar, size = this.size) {
    const changed = cascades !== this.cascades || size !== this.size;
    this.maxFar = maxFar; this.size = size;
    if (!changed) return;
    for (const l of this.lights) { this.scene.remove(l, l.target); l.shadow.map?.dispose(); l.dispose?.(); }
    this.lights = [];
    this.cascades = cascades;
    if (cascades) {
      inject();
      for (let i = 0; i < cascades; i++) {
        const l = new THREE.DirectionalLight(0xffffff, 3);
        l.castShadow = true;
        l.shadow.mapSize.set(size, size);
        l.shadow.camera.near = 1; l.shadow.camera.far = 4000;
        l.shadow.autoUpdate = i === 0;
        l.name = `csm-${i}`;
        this.scene.add(l, l.target);
        this.lights.push(l);
      }
    }
    // patched materials follow the new cascade count (or drop CSM)
    for (const m of this.materials) this.applyDefines(m);
    this.frame = 0;
  }

  applyDefines(m) {
    m.defines = m.defines || {};
    if (this.cascades) { m.defines.USE_CSM = 1; m.defines.CSM_CASCADES = this.cascades; }
    else { delete m.defines.USE_CSM; delete m.defines.CSM_CASCADES; }
    m.needsUpdate = true;
  }

  patch(m) {
    m.userData.csm = true;
    const orig = m.onBeforeCompile, origKey = m.customProgramCacheKey;
    const keyOf = origKey === THREE.Material.prototype.customProgramCacheKey ? () => orig.toString() : () => origKey.call(m);
    const U = this.uniforms;
    m.onBeforeCompile = function (shader, renderer) {
      shader.uniforms.CSM_cascades = U.CSM_cascades; shader.uniforms.cameraNear = U.cameraNear; shader.uniforms.shadowFar = U.shadowFar;
      orig.call(this, shader, renderer);
    };
    m.customProgramCacheKey = () => keyOf() + '|csm';
    this.materials.add(m);
    m.addEventListener('dispose', () => this.materials.delete(m));
    this.applyDefines(m);
  }

  // hook every lit material already in the scene (before renderer.compile, to avoid hitches)
  patchScene(root = this.scene) {
    if (!this.cascades) return;
    root.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (LIT(m) && !m.userData.csm) this.patch(m);
    });
  }

  forceUpdate() { for (const l of this.lights) l.shadow.needsUpdate = true; }

  // per frame: light colour/intensity, cascade split and placement, update schedule
  update(lightDir, color, intensity, castShadow = true) {
    if (!this.cascades) return;
    const cam = this.camera;
    this.direction.copy(lightDir).negate(); // direction the light travels
    const far = Math.min(cam.far, this.maxFar);
    const fr = SPLITS[this.cascades] || SPLITS[3];
    this.breaks.length = 0;
    for (let i = 0; i < this.cascades; i++) this.breaks.push(fr[i] ?? 1);
    cam.updateProjectionMatrix();
    this.main.setFromProjectionMatrix(cam.projectionMatrix, far);
    this.main.split(this.breaks, this.frustums);
    // shared uniforms: [start, end] of each cascade as fractions of shadowFar
    const cv = this.uniforms.CSM_cascades.value;
    while (cv.length < this.cascades) cv.push(new THREE.Vector2());
    cv.length = this.cascades;
    for (let i = 0; i < this.cascades; i++) cv[i].set(this.breaks[i - 1] || 0, this.breaks[i]);
    this.uniforms.cameraNear.value = cam.near; this.uniforms.shadowFar.value = far;

    _lightOri.lookAt(_origin, this.direction, _up);
    _lightOriInv.copy(_lightOri).invert();
    _camToLight.multiplyMatrices(_lightOriInv, cam.matrixWorld);
    this.frame++;
    for (let i = 0; i < this.cascades; i++) {
      const l = this.lights[i], sc = l.shadow.camera, f = this.frustums[i];
      l.color.copy(color); l.intensity = intensity; l.castShadow = castShadow;
      // square shadow box that fits the cascade's frustum slice
      const nv = f.vertices.near, fv = f.vertices.far;
      const p2 = fv[0].distanceTo(fv[2]) > fv[0].distanceTo(nv[2]) ? fv[2] : nv[2];
      const W = fv[0].distanceTo(p2) * 1.04;
      if (Math.abs(sc.right - W / 2) > 1e-3) { sc.left = -W / 2; sc.right = W / 2; sc.top = W / 2; sc.bottom = -W / 2; sc.far = this.margin * 2 + W * 2; sc.updateProjectionMatrix(); }
      const texel = W / this.size;
      l.shadow.normalBias = Math.max(0.05, texel * 1.6) * this.biasScale;
      l.shadow.bias = -0.00025 * this.biasScale;
      // place it (snapped to texels so the near cascade does not shimmer)
      f.toSpace(_camToLight, _lsFrustum);
      _bbox.makeEmpty();
      for (let j = 0; j < 4; j++) { _bbox.expandByPoint(_lsFrustum.vertices.near[j]); _bbox.expandByPoint(_lsFrustum.vertices.far[j]); }
      _bbox.getCenter(_center);
      _center.z = _bbox.max.z + this.margin;
      _center.x = Math.floor(_center.x / texel) * texel;
      _center.y = Math.floor(_center.y / texel) * texel;
      _center.applyMatrix4(_lightOri);
      l.position.copy(_center);
      l.target.position.copy(_center).add(this.direction);
      l.target.updateMatrixWorld();
      // far cascades: staggered re-render
      if (i > 0) { l.shadow.autoUpdate = false; if ((this.frame + i) % Math.max(1, this.farEvery) === 0) l.shadow.needsUpdate = true; }
    }
  }
}
