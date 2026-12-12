// Top-level game: owns the renderer, scene, world, streaming and all systems.
import * as THREE from 'three';
import { Renderer } from './render/Renderer.js';
import { Sky } from './render/Sky.js';
import { Water } from './render/Water.js';
import { G } from './render/globals.js';
import { WorldData } from './world/WorldData.js';
import { buildOcclusionMap } from './render/occlusionMap.js';
import { ModelLibrary } from './world/models/ModelLibrary.js';
import { MaterialLibrary } from './world/materials/MaterialLibrary.js';
import { M as MATU } from './render/globals.js';
import { ChunkManager } from './world/ChunkManager.js';
import { GroundCover } from './world/GroundCover.js';
import { buildLandmarks, buildLampPoints } from './world/Props.js';
import { QUALITY_PRESETS, DEFAULT_QUALITY } from './config/quality.js';
import { Input } from './core/Input.js';
import { clamp, damp } from './core/math.js';
import { Events } from './core/Events.js';
import { CameraRig } from './core/CameraRig.js';
import { Player } from './actors/Player.js';
import { HumanRenderer } from './actors/Humans.js';
import { VehicleSystem } from './vehicles/VehicleSystem.js';
import { RoadNav } from './ai/RoadNav.js';
import { Traffic } from './ai/Traffic.js';
import { Peds } from './ai/Peds.js';
import { Ambient } from './ai/Ambient.js';
import { GameState } from './gameplay/State.js';
import { Effects } from './render/Effects.js';
import { Combat } from './gameplay/Combat.js';
import { Wanted } from './gameplay/Wanted.js';
import { Weather } from './gameplay/Weather.js';
import { Audio } from './audio/Audio.js';
import { HUD } from './ui/HUD.js';
import { Menus } from './ui/Menus.js';
import { Phone } from './ui/Phone.js';
import { Markers } from './render/Markers.js';
import { Activities } from './gameplay/Activities.js';
import { Jobs } from './gameplay/Jobs.js';
import { Races } from './gameplay/Races.js';
import { MiniGames } from './gameplay/MiniGames.js';
import { Missions } from './gameplay/Missions.js';
import { Cheats } from './gameplay/Cheats.js';
import { LocalLights } from './render/LocalLights.js';
import { WaterReflection, CityProbe } from './render/Reflections.js';
import { ContactShadows } from './render/ContactShadows.js';
import { DebugRegistry } from './debug/DebugRegistry.js';
import { DebugMenu } from './debug/DebugMenu.js';
import { DebugLog, DebugOverlays } from './debug/DebugTools.js';
import { registerSections, teleport } from './debug/sections.js';
import { registerScenarios, registerLog, registerPhone } from './debug/scenarios.js';
import { registerRenderDebug } from './debug/renderSections.js';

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
    this.timeScale = 1;   // gameplay speed (slow motion / fast forward), from cheats and the debug menu
    this.events = new Events();
    this.debugLog = new DebugLog(this); // captures events and errors from the start
    this.weatherWet = 0;
  }

  async load(onProgress) {
    const step = async (p, label) => { onProgress?.(p, label); await new Promise((r) => setTimeout(r, 0)); };
    await step(0.02, 'Shaping the coastline');
    this.world = new WorldData();
    buildOcclusionMap(this.world.L.buildings);
    await step(0.3, 'Pouring concrete');

    this.gfx = new Renderer(this.container, this.quality);
    this.camera = this.gfx.camera;
    this.scene = new THREE.Scene();
    this.input = new Input(this.gfx.canvas);
    this.sky = new Sky(this.gfx.renderer, this.scene);
    this.sky.setShadowQuality(this.quality.shadowMap, this.quality.shadowRange);
    this.sky.setCascades(this.camera, this.quality.csm || 0, this.quality.csmFar || 1500, this.quality.csmSize || 2048);
    this.water = new Water(this.scene, this.world, this.quality.waterSegments);
    this.chunks = new ChunkManager(this.scene, this.world, this.quality);
    this.groundCover = new GroundCover(this.scene, this.world);
    this.groundCover.setEnabled(!!this.quality.groundCover);
    await step(0.31, 'Unpacking the skyline');
    try {
      this.models = await new ModelLibrary().load((p) => onProgress?.(0.31 + p * 0.05, 'Unpacking the skyline'));
      this.models.setAnisotropy(Math.min(8, this.gfx.renderer.capabilities.getMaxAnisotropy()));
      this.chunks.setModels(this.models);
    } catch (e) { console.warn('Building models failed to load, using procedural fallbacks', e); }
    await step(0.36, 'Mixing stucco');
    try {
      const q = this.quality;
      this.materials = await new MaterialLibrary().load((p) => onProgress?.(0.36 + p * 0.03, 'Mixing stucco'), q.matSize ?? 1024, q.matDataSize ?? 512);
      this.materials.setAnisotropy(Math.min(16, this.gfx.renderer.capabilities.getMaxAnisotropy()));
      this.applyMaterials();
    } catch (e) { console.warn('Surface materials failed to load, using procedural shading', e); }
    await step(0.39, 'Raising landmarks');
    this.landmarks = buildLandmarks(this.world, this.chunks.mats);
    this.scene.add(this.landmarks);
    this.lampPoints = buildLampPoints(this.world);
    this.scene.add(this.lampPoints);
    this.gfx.init(this.scene);
    // lighting & reflection features (quality-dependent, all toggleable in the debug menu)
    this.localLights = new LocalLights(this);
    this.waterReflection = new WaterReflection(this);
    this.water.attachReflection(this.waterReflection);
    this.cityProbe = new CityProbe(this);
    this.contactShadows = new ContactShadows(this);
    if (this.quality.ao) await this.gfx.setAO(true);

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
    // gameplay systems & UI
    this.state = new GameState();
    this.effects = new Effects(this.scene);
    this.combat = new Combat(this);
    this.wanted = new Wanted(this);
    this.weather = new Weather(this);
    this.audio = new Audio(this);
    this.world.computeLabels();
    this.hud = new HUD(this);
    this.menus = new Menus(this);
    this.ui = this.menus;
    this.cheats = new Cheats(this);
    this.markers = new Markers(this.scene);
    this.phone = new Phone(this);
    this.minigames = new MiniGames(this);
    this.jobs = new Jobs(this);
    this.races = new Races(this);
    this.missions = new Missions(this);
    this.activities = new Activities(this);
    this.ambient = new Ambient(this);
    // developer debug menu (F1 / `): every system registers its controls in game.debug
    this.debug = new DebugRegistry(this);
    this.debugOverlays = new DebugOverlays(this);
    this.debugSystems = [this.debugOverlays];
    this.debugTeleport = (x, z) => teleport(this, x, z);
    registerScenarios(this.debug, this);
    registerSections(this.debug, this);
    registerRenderDebug(this.debug, this);
    registerPhone(this.debug, this);
    registerLog(this.debug, this);
    this.debugMenu = new DebugMenu(this, this.debug);
    this.fps = 30; this.frameMs = 0;
    this.events.on('playerDied', () => this.onWasted());
    document.addEventListener('pointerlockchange', () => {
      if (!this.started || document.pointerLockElement || this.menus.blocking || this.player.dead) return;
      if (performance.now() - (this.input.unlockT || 0) < 600) return; // we released it ourselves (a panel opened)
      // Esc in photo mode releases the pointer (the key itself may never reach the page): leave photo mode
      if (this.photo) { this.photoMode(false); return; }
      if (this.controller === this.freeCam) return; // free camera: click to re-capture
      this.menus.toggle('Game');
    });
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
    this.sky.csm?.patchScene(this.scene);
    this.gfx.renderer.compile(this.scene, this.camera);
    onProgress?.(1, 'Ready');
  }

  // called from the start button (a user gesture): audio can start now
  onStart() {
    this.started = true;
    this.audio.start();
    if (this.state.hasSave()) this.loadSave(true);
    else this.hud.showHelp('Press <kbd>F</kbd> to get in your car. <kbd>M</kbd> map · <kbd>Esc</kbd> pause · <kbd>T</kbd> phone', 9);
  }

  loadSave(quiet = false) {
    if (!this.state.load()) return false;
    const d = this.state.data;
    if (d.hour != null) this.sky.hour = d.hour;
    for (const id of Object.keys(d.weapons)) this.combat.clips[id] = null;
    this.cheats._revealed = -1;
    if (d.maxHealth) { this.player.maxHealth = d.maxHealth; this.player.health = Math.min(this.player.health, d.maxHealth); }
    if (d.outfit) this.activities.wear(d.outfit);
    if (d.pos) { this.player.teleport(d.pos[0], d.pos[2]); this.cameraRig.yaw = this.player.heading + Math.PI; }
    this.wanted.reset();
    if (!quiet) this.hud.notify('Save loaded.');
    else this.hud.notify('Welcome back to ' + 'Port Solara' + '.');
    return true;
  }

  // respawn at the nearest hospital or police station
  respawn(kind) {
    const p = this.player, pos = p.vehicle ? p.vehicle.pos : p.pos;
    let best = null, bd = Infinity;
    for (const q of this.world.P.pois) if (q.type === kind) { const d = Math.hypot(q.x - pos.x, q.z - pos.z); if (d < bd) { bd = d; best = q; } }
    this.wanted.reset();
    p.dead = false; p.health = p.maxHealth; p.armor = 0; p.anim = 'idle';
    if (best) { p.teleport(best.x + Math.sin(best.heading) * 3, best.z + Math.cos(best.heading) * 3); p.heading = best.heading; this.cameraRig.yaw = best.heading + Math.PI; }
    this.sky.hour = (this.sky.hour + 4) % 24;
    this.gfx.grade.uniforms.uWasted.value = 0;
    this.chunks._queue = [];
    this.events.emit('respawn', { kind });
  }

  photoMode(on) {
    this.photo = on;
    document.getElementById('ui').classList.toggle('photo', on);
    if (on) {
      this.freeCam = new FreeCam(this.camera, this.input);
      this.controller = this.freeCam; this.input.lock();
      this.hud.showHelp('Photo mode · WASD / mouse to fly · Q/E up/down · Shift fast · <kbd>Esc</kbd> exit', 5);
    } else this.controller = this.player;
  }

  onWasted() {
    if (this.phone.isOpen) this.phone.close(true);
    this.hud.showBig('WASTED', 'Hospital bills: $300', 'wasted');
    this.audio.sfx('wasted');
    this.state.data.stats.deaths = (this.state.data.stats.deaths || 0) + 1;
    setTimeout(() => { this.state.addMoney(-Math.min(300, this.state.data.money)); this.respawn('hospital'); }, 4500);
  }

  // wakes, splashes, burning wrecks, tyre smoke
  updateVehicleFx(dt) {
    const fx = this.effects, c = this.cameraRig.focus;
    for (const v of this.vehicles.list) {
      const dx = v.pos.x - c.x, dz = v.pos.z - c.z;
      if (dx * dx + dz * dz > 200 * 200) continue;
      if (v.onFire > 0 && !v.destroyed) fx.fire(v.local(0, 0.9, (v.spec.L || 4) * 0.35), 0.7);
      if (v.destroyed && Math.random() < 0.3) fx.fire(v.local(0, 0.6, 0), 1.0);
      if (v.type === 'boat' && v.speed > 2 && Math.abs(v.pos.y) < 1.5) {
        const dir = { x: Math.sin(v.heading), z: Math.cos(v.heading) };
        fx.wake(v.local(0, 0, -(v.spec.L || 5) * 0.45), dir, v.speed);
        if (v.speed > 10 && Math.random() < 0.3) fx.wake(v.local(0, 0, (v.spec.L || 5) * 0.3), dir, v.speed * 0.5);
      }
      if (v.type === 'car' && v.grounded && v.driverIsPlayer) {
        const lat = Math.abs(v.vel.x * Math.cos(v.heading) - v.vel.z * Math.sin(v.heading));
        if (lat > 5 && Math.random() < 0.6) { fx.dust(v.local(0.8, 0.2, -(v.spec.L || 4) * 0.4), 1, [0.75, 0.75, 0.78]); fx.dust(v.local(-0.8, 0.2, -(v.spec.L || 4) * 0.4), 1, [0.75, 0.75, 0.78]); }
      }
      if (v.type !== 'boat' && v.inWater && !v._splashed) { v._splashed = true; fx.splash(v.pos, Math.min(10, v.speed + Math.abs(v.vy || 0))); this.audio.sfx('splash', v.pos); }
      if (!v.inWater) v._splashed = false;
    }
  }

  // hand the PBR material arrays to every shader that uses them (globals M)
  applyMaterials() {
    const lib = this.materials; if (!lib?.ready) return;
    MATU.tMatA.value = lib.tAlbedo; MATU.tMatN.value = lib.tNormal; MATU.tMatR.value = lib.tArm;
    const TINT = { stucco: 1, stucco2: 1, plaster: 1, concrete: 0.35, panel: 0.15, brick: 0, terrazzo: 0.3, corrugated: 1.0, rooftile: 0.25, rooftile2: 0.25 };
    lib.list.forEach((m, i) => {
      if (i >= MATU.uMatInfo.value.length) return;
      const c = lib.avg[i], lum = Math.max(0.05, c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722);
      MATU.uMatInfo.value[i].set(1 / m.size, TINT[m.key] ?? 0, 1 / lum, 0);
      MATU.uMatAvg.value[i].copy(c);
    });
    MATU.uMatOn.value = this.quality.buildingTextures === false ? 0 : 1;
  }

  setQuality(key) {
    if (!QUALITY_PRESETS[key]) return;
    this.qualityKey = key; this.quality = QUALITY_PRESETS[key];
    localStorage.setItem('pl.quality', key);
    this.gfx.setQuality(this.quality);
    this.sky.setShadowQuality(this.quality.shadowMap, this.quality.shadowRange);
    this.sky.setCascades(this.camera, this.quality.csm || 0, this.quality.csmFar || 1500, this.quality.csmSize || 2048);
    this.chunks.setQuality(this.quality);
    const q = this.quality;
    this.groundCover.setEnabled(!!q.groundCover);
    this.localLights.setCount(q.localLights ?? 0, !!q.headlightShadows);
    this.waterReflection.setScale(q.waterReflection || 0);
    this.cityProbe.setEnabled(!!q.cityReflections);
    this.contactShadows.enabled = !!q.contactShadows;
    this.gfx.setAO(!!q.ao);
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
    const realDt = dtOverride ?? Math.min((now - this._last) / 1000, 0.1);
    this.frameMs = damp(this.frameMs, (now - this._last), 5, realDt);
    this.fps = 1000 / Math.max(1, this.frameMs);
    this._last = now;
    // simulation step: real time scaled by the game speed (slow motion cheat, debug menu)
    const dt = Math.min(realDt * this.timeScale, 0.1);
    this.input.pollGamepad();
    if (this.photo && (this.input.ui('Escape') || this.input.ui('KeyT') || this.input.ui('F9'))) { this.photoMode(false); this.input.pressed.clear(); }
    this.debugMenu?.update(realDt);
    if (!this.minigames.active) this.menus.update();
    this.minigames.update(dt);
    this.phone.update();
    this.input.blocked = this.menus.panelOpen;
    if (this.started && this.input.click(0) && !this.menus.blocking && !this.input.mouse.locked) this.input.lock();
    for (const s of this.debugSystems || []) s.update?.(dt, this);
    if (!this.paused) {
      this.time += dt;
      G.uTime.value = this.time;
      if (this.input.hit('F9')) this.controller = this.controller === this.freeCam ? this.player : this.freeCam;
      if (this.controller === this.freeCam) this.freeCam.update(dt);
      else this.player.update(dt);
      if (!this.cheats.freezeAI) this.traffic.update(dt);
      this.vehicles.update(dt);
      this.player.syncSeat();
      if (!this.cheats.freezeAI) this.peds.update(dt);
      this.combat.update(dt);
      this.combat.updateProjectiles(dt);
      this.wanted.update(dt);
      this.activities.update(dt);
      this.races.idle(dt);
      this.missions.update(dt);
      this.jobs.update(dt);
      this.races.update(dt);
      this.weather.update(dt);
      this.ambient.update(dt);
      this.cheats.update(dt);
      this.effects.update(dt);
      this.updateVehicleFx(dt);
      for (const s of this.systems) s.update?.(dt, this);
      this.state.data.stats.timePlayed += dt;
      if (this.player.dead) this.gfx.grade.uniforms.uWasted.value = Math.min(1, this.gfx.grade.uniforms.uWasted.value + dt * 0.6);
      this.gfx.grade.uniforms.uDamage.value = damp(this.gfx.grade.uniforms.uDamage.value, this.player.dead ? 0 : clamp(1 - this.player.health / 45, 0, 1) * 0.8, 3, dt);
      if (this.controller !== this.freeCam) this.cameraRig.update(dt, this);
    }
    this.hud.update(realDt);
    this.audio.update(realDt);
    this.markers.update(dt, this.time, this.camera.position);
    const humans = this.peds.list.concat(this.wanted.officers, this.missions.hostiles);
    if (!this.player.hidden) humans.push(this.player);
    this.humans.update(humans, this.camera.position);
    const focus = this.controller === this.freeCam ? this.camera.position : this.cameraRig.focus;
    this.sky.update(this.paused ? 0 : dt, focus);
    this.groundCover?.update(this.camera.position);
    this.sky.updateEnv();
    this.water.update(this.camera.position);
    this.landmarks.userData.animate(this.time);
    const spd = this.controller === this.freeCam ? this.freeCam.speed : this.cameraRig.speed || 0;
    this.chunks.update(this.camera.position, this.loading ? 40 : 5, spd);
    if (!this.noRender) {
      this.localLights.update();
      this.contactShadows.update();
      // speed blur when driving / flying fast
      const pv = this.player.vehicle, spd = pv ? (pv.type === 'plane' ? (pv.airspeed || pv.speed) : pv.speed) : 0;
      this.gfx.grade.uniforms.uSpeed.value = damp(this.gfx.grade.uniforms.uSpeed.value, clamp((spd - 28) / 40, 0, 1), 3, realDt);
      this.camera.updateMatrixWorld();
      this.waterReflection.update();
      this.cityProbe.update(realDt);
      this.gfx.render(this.sky.exposure); // noRender: headless test runs skip all rendering
    }
    if (!dtOverride) this.gfx.adapt(realDt);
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
