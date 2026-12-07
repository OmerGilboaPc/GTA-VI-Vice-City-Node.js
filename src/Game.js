// Top-level game: owns the renderer, scene, world, streaming and all systems.
import * as THREE from 'three';
import { Renderer } from './render/Renderer.js';
import { Sky } from './render/Sky.js';
import { Water } from './render/Water.js';
import { G } from './render/globals.js';
import { WorldData } from './world/WorldData.js';
import { ChunkManager } from './world/ChunkManager.js';
import { buildLandmarks, buildLampPoints } from './world/Props.js';
import { QUALITY_PRESETS, DEFAULT_QUALITY } from './config/quality.js';
import { Input } from './core/Input.js';
import { clamp } from './core/math.js';

export class Game {
  constructor(container) {
    this.container = container;
    const saved = localStorage.getItem('pl.quality');
    this.qualityKey = QUALITY_PRESETS[saved] ? saved : DEFAULT_QUALITY;
    this.quality = QUALITY_PRESETS[this.qualityKey];
    this.time = 0;
    this.systems = [];
    this.paused = false;
  }

  async load(onProgress) {
    const step = async (p, label) => { onProgress?.(p, label); await new Promise((r) => setTimeout(r, 0)); };
    await step(0.02, 'Shaping the coastline');
    this.world = new WorldData();
    await step(0.3, 'Pouring concrete');

    this.gfx = new Renderer(this.container, this.quality);
    this.camera = this.gfx.camera;
    this.scene = new THREE.Scene();
    this.input = new Input(this.gfx.canvas);
    this.sky = new Sky(this.gfx.renderer, this.scene);
    this.sky.setShadowQuality(this.quality.shadowMap, this.quality.shadowRange);
    this.water = new Water(this.scene, this.world, this.quality.waterSegments);
    this.chunks = new ChunkManager(this.scene, this.world, this.quality);
    await step(0.36, 'Raising landmarks');
    this.landmarks = buildLandmarks(this.world, this.chunks.mats);
    this.scene.add(this.landmarks);
    this.lampPoints = buildLampPoints(this.world);
    this.scene.add(this.lampPoints);
    this.gfx.init(this.scene);

    // start position: Coral Beach ocean drive at dusk
    this.focus = new THREE.Vector3(1800, 2, -800);
    this.camera.position.set(1650, 60, -650);
    this.camera.lookAt(1800, 20, -900);
    await this.chunks.preload(this.focus.x, this.focus.z, (p) => onProgress?.(0.4 + p * 0.55, 'Planting palms'));

    this.freeCam = new FreeCam(this.camera, this.input);
    this.controller = this.freeCam;
    // compile shaders up-front so the first frames do not hitch
    await step(0.97, 'Warming up shaders');
    this.gfx.renderer.compile(this.scene, this.camera);
    onProgress?.(1, 'Ready');
  }

  setQuality(key) {
    if (!QUALITY_PRESETS[key]) return;
    this.qualityKey = key; this.quality = QUALITY_PRESETS[key];
    localStorage.setItem('pl.quality', key);
    this.gfx.setQuality(this.quality);
    this.sky.setShadowQuality(this.quality.shadowMap, this.quality.shadowRange);
    this.chunks.setQuality(this.quality);
  }

  start() {
    this._last = performance.now();
    this.running = true;
    const loop = () => {
      requestAnimationFrame(loop);
      if (this.running) this.frame();
    };
    loop();
  }

  frame(dtOverride) {
    const now = performance.now();
    const dt = dtOverride ?? Math.min((now - this._last) / 1000, 0.1);
    this._last = now;
    this.input.pollGamepad();
    if (!this.paused) {
      this.time += dt;
      G.uTime.value = this.time;
      this.controller.update(dt, this);
      for (const s of this.systems) s.update?.(dt, this);
    }
    const focus = this.controller.focus || this.camera.position;
    this.sky.update(this.paused ? 0 : dt, focus);
    this.sky.updateEnv();
    this.water.update(this.camera.position);
    this.landmarks.userData.animate(this.time);
    const spd = this.controller.speed || 0;
    this.chunks.update(this.camera.position, this.loading ? 40 : 5, spd);
    this.gfx.render(this.sky.exposure);
    if (!dtOverride) this.gfx.adapt(dt);
    this.input.endFrame();
  }
}

// Debug free-fly camera (also used for the photo mode)
export class FreeCam {
  constructor(camera, input) {
    this.camera = camera; this.input = input;
    const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    this.yaw = e.y; this.pitch = e.x; this.speed = 0;
    this.focus = camera.position;
  }
  update(dt) {
    const I = this.input;
    if (I.click(0)) I.lock();
    this.yaw -= I.mouse.dx * 0.0022; this.pitch = clamp(this.pitch - I.mouse.dy * 0.0022, -1.5, 1.5);
    this.yaw -= I.padAxis(2) * dt * 2; this.pitch = clamp(this.pitch - I.padAxis(3) * dt * 1.5, -1.5, 1.5);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const base = I.key('ShiftLeft') ? 260 : I.key('ControlLeft') ? 12 : 60;
    const mv = new THREE.Vector3()
      .addScaledVector(fwd, I.axis('KeyS', 'KeyW') - I.padAxis(1))
      .addScaledVector(right, I.axis('KeyA', 'KeyD') + I.padAxis(0));
    mv.y += I.axis('KeyQ', 'KeyE');
    this.speed = mv.lengthSq() > 0 ? base : 0;
    this.camera.position.addScaledVector(mv, base * dt);
  }
}
