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
import { Events } from './core/Events.js';
import { CameraRig } from './core/CameraRig.js';
import { Player } from './actors/Player.js';
import { HumanRenderer } from './actors/Humans.js';
import { VehicleSystem } from './vehicles/VehicleSystem.js';
import { RoadNav } from './ai/RoadNav.js';
import { Traffic } from './ai/Traffic.js';
import { Peds } from './ai/Peds.js';

export const START = { x: 2003, z: -60, heading: Math.PI };

export class Game {
  constructor(container) {
    this.container = container;
    const saved = localStorage.getItem('pl.quality');
    this.qualityKey = QUALITY_PRESETS[saved] ? saved : DEFAULT_QUALITY;
    this.quality = QUALITY_PRESETS[this.qualityKey];
    this.time = 0;
    this.systems = [];
    this.paused = false;
    this.events = new Events();
    this.weatherWet = 0;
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

    // actors & vehicles
    this.nav = new RoadNav(this.world);
    this.humans = new HumanRenderer(this.scene);
    this.vehicles = new VehicleSystem(this);
    this.player = new Player(this, START.x, START.z);
    this.player.heading = START.heading;
    this.cameraRig = new CameraRig(this.camera, this.input);
    this.cameraRig.yaw = START.heading + Math.PI;
    this.traffic = new Traffic(this);
    this.peds = new Peds(this);
    // the player's own ride, parked at the curb
    const nr = this.nav.nearest(START.x, START.z, 40, (r) => r.type !== 'service');
    let cx = START.x - 6.5, cz = START.z - 6, ch = START.heading;
    if (nr) {
      const r = nr.r, t = this.nav.at(r, nr.s, {});
      const dir = Math.sin(START.heading) * t.tx + Math.cos(START.heading) * t.tz >= 0 ? 1 : -1;
      const lp = this.nav.lanePos(r, dir, (dir > 0 ? nr.s : r.len - nr.s) - 6, r.lanes - 1, {});
      cx = lp.x; cz = lp.z; ch = Math.atan2(lp.tx, lp.tz);
    }
    this.startCar = this.vehicles.spawn('sports', cx, cz, ch, { color: 0xff3fa4, persistent: true, tag: 'player' });
    this.startCar.persistent = true;

    this.cameraRig.update(0.016, this);
    await this.chunks.preload(START.x, START.z, (p) => onProgress?.(0.4 + p * 0.55, 'Planting palms'));

    this.freeCam = new FreeCam(this.camera, this.input);
    this.controller = this.player;
    // warm up AI so the streets are already alive
    for (let i = 0; i < 60; i++) { this.traffic.update(0.1); this.peds.update(0.1); }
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
      if (this.input.hit('F9')) this.controller = this.controller === this.freeCam ? this.player : this.freeCam;
      if (this.controller === this.freeCam) this.freeCam.update(dt);
      else this.player.update(dt);
      this.traffic.update(dt);
      this.vehicles.update(dt);
      this.player.syncSeat();
      this.peds.update(dt);
      for (const s of this.systems) s.update?.(dt, this);
      if (this.controller !== this.freeCam) this.cameraRig.update(dt, this);
    }
    const humans = this.peds.list.slice();
    if (!this.player.hidden) humans.push(this.player);
    this.humans.update(humans, this.camera.position);
    const focus = this.controller === this.freeCam ? this.camera.position : this.cameraRig.focus;
    this.sky.update(this.paused ? 0 : dt, focus);
    this.sky.updateEnv();
    this.water.update(this.camera.position);
    this.landmarks.userData.animate(this.time);
    const spd = this.controller === this.freeCam ? this.freeCam.speed : this.cameraRig.speed || 0;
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
