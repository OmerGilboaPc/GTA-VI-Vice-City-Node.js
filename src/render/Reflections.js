// Reflections:
//  - WaterReflection: a planar mirror of the scene about the sea surface (y = 0), rendered at
//    reduced resolution and sampled by the water shader with wave distortion and Fresnel, so the
//    skyline, sunsets and neon show up on the bay.
//  - CityProbe: a cube-map capture of the surroundings around the camera (one face per frame),
//    filtered with PMREM and used as the scene's environment map, so glass, car paint and wet
//    roads reflect the city around them instead of only the sky.
import * as THREE from 'three';

const _n = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3(), _cam = new THREE.Vector3(), _look = new THREE.Vector3();
const _target = new THREE.Vector3(), _rot = new THREE.Matrix4(), _plane = new THREE.Plane(), _clip = new THREE.Vector4(), _q = new THREE.Vector4();

export class WaterReflection {
  constructor(game) {
    this.game = game;
    this.scale = game.quality.waterReflection || 0;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
    this.rt.texture.name = 'water-reflection';
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.enableAll();
    this.texMatrix = new THREE.Matrix4();
    this.uniforms = { uRefl: { value: this.rt.texture }, uReflMatrix: { value: this.texMatrix }, uReflOn: { value: 0 }, uReflStrength: { value: 1 } };
    this.every = 1; this._f = 0;
    this.distortion = 1;
    this.lastMs = 0;
  }
  get enabled() { return this.scale > 0; }
  setScale(s) { this.scale = s; this._size = null; }

  // is there water anywhere in the lower part of the view?
  waterInView() {
    const g = this.game, c = g.camera.position, w = g.world;
    if (c.y < 0.2) return false;
    const f = _look.set(0, 0, -1).applyQuaternion(g.camera.quaternion);
    const fx = f.x, fz = f.z, l = Math.hypot(fx, fz) || 1;
    for (const d of [0, 40, 120, 300, 700, 1500, 3000]) for (const s of [-0.6, 0, 0.6]) {
      const x = c.x + (fx / l) * d - (fz / l) * d * s, z = c.z + (fz / l) * d + (fx / l) * d * s;
      if (w.heightAt(x, z) < -0.3) return true;
    }
    return false;
  }

  update() {
    const g = this.game, r = g.gfx.renderer;
    if (!this.enabled || !this.waterInView()) { this.uniforms.uReflOn.value = 0; return; }
    if (++this._f % this.every !== 0 && this.uniforms.uReflOn.value) return;
    const size = r.getDrawingBufferSize(_p);
    const w = Math.max(16, Math.floor(size.x * this.scale * 0.5)), h = Math.max(16, Math.floor(size.y * this.scale * 0.5));
    if (!this._size || this._size[0] !== w || this._size[1] !== h) { this.rt.setSize(w, h); this._size = [w, h]; }
    const camera = g.camera, vc = this.cam;
    camera.updateMatrixWorld();
    _cam.setFromMatrixPosition(camera.matrixWorld);
    // mirror the camera about the plane y = 0 (three.js Reflector maths)
    _rot.extractRotation(camera.matrixWorld);
    _look.set(0, 0, -1).applyMatrix4(_rot).add(_cam);
    const view = _p.set(0, 0, 0).sub(_cam).reflect(_n).negate();
    _target.set(0, 0, 0).sub(_look).reflect(_n).negate();
    vc.position.copy(view);
    vc.up.set(0, 1, 0).applyMatrix4(_rot).reflect(_n);
    vc.lookAt(_target);
    vc.far = camera.far; vc.near = camera.near;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    this.texMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.texMatrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // oblique near plane: clip everything under the water
    _plane.setFromNormalAndCoplanarPoint(_n, _p.set(0, -0.15, 0)).applyMatrix4(vc.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = vc.projectionMatrix;
    _q.x = (Math.sign(_clip.x) + pm.elements[8]) / pm.elements[0];
    _q.y = (Math.sign(_clip.y) + pm.elements[9]) / pm.elements[5];
    _q.z = -1.0; _q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    _clip.multiplyScalar(2.0 / _clip.dot(_q));
    pm.elements[2] = _clip.x; pm.elements[6] = _clip.y; pm.elements[10] = _clip.z + 1.0; pm.elements[14] = _clip.w;
    // render the mirrored scene (no water, no rain, no shadow-map refresh)
    const t0 = performance.now();
    const hide = [g.water.mesh, g.weather?.lines, g.debugOverlays?.group].filter(Boolean);
    const vis = hide.map((o) => o.visible); hide.forEach((o) => { o.visible = false; });
    const sa = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.rt); r.clear(); r.render(g.scene, vc);
    r.setRenderTarget(prev);
    r.shadowMap.autoUpdate = sa;
    hide.forEach((o, i) => { o.visible = vis[i]; });
    this.lastMs = performance.now() - t0;
    this.uniforms.uReflOn.value = 1;
  }
}

export class CityProbe {
  constructor(game) {
    this.game = game;
    this.enabled = !!game.quality.cityReflections;
    this.size = 128;
    this.rt = new THREE.WebGLCubeRenderTarget(this.size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.cube = new THREE.CubeCamera(0.5, 2500, this.rt);
    this.cube.coordinateSystem = game.gfx.renderer.coordinateSystem; this.cube.updateCoordinateSystem();
    this.pmrem = new THREE.PMREMGenerator(game.gfx.renderer);
    this.face = 0; this.interval = 0.18; this._t = 0;
    this.envRT = null;
    this.intensity = 1;
  }
  setEnabled(on) {
    this.enabled = on;
    if (!on) { this.game.sky.cityEnv = null; this.game.sky.updateEnv(true); }
  }
  update(dt) {
    if (!this.enabled) return;
    const g = this.game, r = g.gfx.renderer;
    this._t -= dt;
    if (this._t > 0) return;
    this._t = this.interval;
    if (this.face === 0) {
      // capture point: the camera, kept a little above the ground
      const c = g.camera.position;
      this.cube.position.set(c.x, Math.max(c.y, Math.max(0, g.world.heightAt(c.x, c.z)) + 1.6), c.z);
      this.cube.updateMatrixWorld(true);
    }
    const cams = this.cube.children;
    const hide = [g.weather?.lines, g.debugOverlays?.group].filter(Boolean);
    const vis = hide.map((o) => o.visible); hide.forEach((o) => { o.visible = false; });
    const refl = g.waterReflection?.uniforms.uReflOn, rv = refl?.value; if (refl) refl.value = 0;
    const sa = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    const prev = r.getRenderTarget(), env = g.scene.environment;
    g.scene.environment = g.sky.skyEnv || env; // avoid sampling the cube we are writing
    r.setRenderTarget(this.rt, this.face);
    r.clear();
    r.render(g.scene, cams[this.face]);
    r.setRenderTarget(prev);
    g.scene.environment = env;
    r.shadowMap.autoUpdate = sa;
    if (refl) refl.value = rv;
    hide.forEach((o, i) => { o.visible = vis[i]; });
    this.face = (this.face + 1) % 6;
    if (this.face === 0) {
      const out = this.pmrem.fromCubemap(this.rt.texture);
      if (this.envRT) this.envRT.dispose();
      this.envRT = out;
      g.sky.cityEnv = out.texture;
      g.scene.environment = out.texture;
    }
  }
}
