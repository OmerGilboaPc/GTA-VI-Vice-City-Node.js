// The player: on-foot movement (walk/run/sprint/jump/swim/climb-step), entering and driving vehicles.
import * as THREE from 'three';
import { clamp, damp, dampAngle, wrapAngle } from '../core/math.js';
import { stepGait } from './Humans.js';
import { NAMES } from '../config/names.js';

const _s = { y: 0, deck: false, water: false, terrain: 0 };
const _hit = { px: 0, pz: 0, nx: 0, nz: 0, hit: false };
const OPEN_SEAT = { jetski: 'ride', kayak: 'paddle', cart: 'drive', airboat: 'sit', fishing: 'drive', speedboat: 'drive' };

export class Player {
  constructor(game, x, z) {
    this.game = game;
    this.name = NAMES.protagonist;
    this.pos = new THREE.Vector3(x, 0, z);
    this.vel = new THREE.Vector3();
    this.heading = 0; this.phase = 0; this.anim = 'idle';
    this.look = { skin: 0xc68e6a, hair: 0x1a1210, shirt: 0xf4f4f4, sleeve: 0xc68e6a, pants: 0x2a3a5a, legs: 0x2a3a5a, shoes: 0xf4f4f4, prop: 0x1a1a1a, height: 1.02, build: 1.05, bald: false };
    this.onGround = true; this.swimming = false; this.vy = 0;
    this.vehicle = null; this.enterT = 0;
    this.health = 100; this.maxHealth = 100; this.armor = 0;
    this.stamina = 1; this.oxygen = 1;
    this.dead = false; this.deadT = 0;
    this.speed = 0; this.focus = this.pos;
    this.armed = false; this.aimPitch = 0; this.actionT = 0;
    this.pitch = 0; this.roll = 0;
    this.settle();
  }

  settle() {
    const s = this.game.world.collision.surface(this.pos.x, this.pos.z, this.pos.y + 200, 400, _s);
    this.pos.y = Math.max(s.y, s.water ? -1.3 : s.y);
  }

  teleport(x, z, y) {
    if (this.vehicle) this.exitVehicle(true);
    this.pos.set(x, y ?? 300, z);
    if (y == null) this.settle();
    this.vel.set(0, 0, 0); this.vy = 0;
  }

  get hidden() { return this.camHidden || (!!this.vehicle && !OPEN_SEAT[this.vehicle.model]); }

  damage(amount, source) {
    if (this.dead || this.game.cheats?.god) return;
    if (this.armor > 0) { const a = Math.min(this.armor, amount * 0.7); this.armor -= a; amount -= a; }
    this.health -= amount;
    this.game.events.emit('playerHurt', { amount, source });
    if (this.health <= 0) this.die(source);
  }
  die(source) {
    if (this.dead) return;
    this.dead = true; this.deadT = 0; this.health = 0;
    if (this.vehicle) this.exitVehicle(true);
    this.game.events.emit('playerDied', { source });
  }

  update(dt) {
    const g = this.game, I = g.input;
    if (this.dead) { this.anim = 'dead'; this.deadT += dt; return; }
    if (this.vehicle) { this.updateInVehicle(dt); return; }
    if (g.cheats?.noclip) { this.updateNoclip(dt); return; }
    const cam = g.cameraRig;
    // movement input relative to camera
    let mx = I.axis('KeyA', 'KeyD') + I.padAxis(0), mz = I.axis('KeyS', 'KeyW') - I.padAxis(1);
    if (g.ui?.blocking) { mx = 0; mz = 0; }
    const mag = Math.min(1, Math.hypot(mx, mz));
    const yaw = cam.yaw;
    // camera forward on xz (camera looks along -z rotated by yaw)
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = -fz, rz = fx; // camera right
    let dx = fx * mz + -rx * -mx, dz = fz * mz + -rz * -mx;
    dx = fx * mz + rx * mx; dz = fz * mz + rz * mx;
    const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const sprint = (I.key('ShiftLeft') || I.padBtn(0)) && this.stamina > 0.05;
    const walk = I.key('AltLeft');
    let target = this.swimming ? (sprint ? 3.2 : 1.8) : walk ? 1.6 : sprint ? 8.2 : 5.4;
    if (g.cheats?.fastRun && sprint && !this.swimming) target *= 1.7;
    target *= g.cheats?.speedMul || 1;
    target *= mag;
    const aiming = g.combat?.aiming;
    if (aiming) target = Math.min(target, 2.4);
    if (sprint && mag > 0.1) this.stamina = Math.max(0, this.stamina - dt * (this.swimming ? 0.12 : 0.06) / (g.state.data.fitness || 1));
    else this.stamina = Math.min(1, this.stamina + dt * 0.15);

    const accel = this.onGround || this.swimming ? 14 : 2.5;
    const tvx = dx * target, tvz = dz * target;
    this.vel.x = damp(this.vel.x, mag > 0.05 ? tvx : 0, accel, dt);
    this.vel.z = damp(this.vel.z, mag > 0.05 ? tvz : 0, accel, dt);
    if (aiming) this.heading = dampAngle(this.heading, Math.atan2(fx, fz), 20, dt);
    else if (mag > 0.1) this.heading = dampAngle(this.heading, Math.atan2(dx, dz), this.swimming ? 4 : 12, dt);

    // jump
    if ((I.hit('Space') || I.padBtn(1)) && this.onGround && !this.swimming && !g.ui?.blocking) { this.vy = 6.4 * (g.cheats?.superJump ? 2.4 : 1); this.onGround = false; g.events.emit('jump'); }

    // integrate
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    const col = g.world.collision;
    col.collideCircle(this.pos.x, this.pos.z, this.pos.y + 0.35, 0.35, 1.4, _hit);
    if (_hit.hit) { this.pos.x += _hit.px; this.pos.z += _hit.pz; const vn = this.vel.x * _hit.nx + this.vel.z * _hit.nz; if (vn < 0) { this.vel.x -= vn * _hit.nx; this.vel.z -= vn * _hit.nz; } }
    // vehicles as obstacles
    for (const v of g.vehicles.nearby(this.pos, 8)) {
      const c = Math.cos(v.heading), s = Math.sin(v.heading);
      const lx = (this.pos.x - v.pos.x) * c - (this.pos.z - v.pos.z) * s, lz = (this.pos.x - v.pos.x) * s + (this.pos.z - v.pos.z) * c;
      const hw = (v.spec.W || 2) / 2 + 0.35, hl = v.spec.L / 2 + 0.35;
      if (Math.abs(lx) < hw && Math.abs(lz) < hl && this.pos.y < v.pos.y + 1.8) {
        const px = hw - Math.abs(lx), pz = hl - Math.abs(lz);
        let nlx = 0, nlz = 0;
        if (px < pz) nlx = Math.sign(lx) * px; else nlz = Math.sign(lz) * pz;
        this.pos.x += nlx * c + nlz * s; this.pos.z += -nlx * s + nlz * c;
        if (v.speed > 4 && !v.driverIsPlayer) { this.damage(v.speed * 2.2, v); this.knockback(v.vel, 0.6); }
      }
    }

    const surf = col.surface(this.pos.x, this.pos.z, this.pos.y, 0.7, _s);
    const water = g.water;
    const wl = surf.water ? water.heightAt(this.pos.x, this.pos.z, g.time) : -999;
    const depth = wl - surf.y;
    if (surf.water && depth > 1.3 && this.pos.y < wl - 0.9) {
      // swimming
      if (!this.swimming) g.events.emit('splash', { pos: this.pos.clone(), v: Math.max(2, -this.vy) });
      this.swimming = true; this.onGround = false;
      this.vy = damp(this.vy, 0, 4, dt);
      this.pos.y = damp(this.pos.y, wl - 1.25, 5, dt);
    } else {
      this.swimming = false;
      if (this.pos.y > surf.y + 0.05 || this.vy > 0) {
        this.vy -= 22 * dt; this.pos.y += this.vy * dt; this.onGround = false;
        if (this.pos.y <= surf.y) {
          if (this.vy < -16 && !g.cheats?.superJump) this.damage((-this.vy - 16) * 7, 'fall');
          this.pos.y = surf.y; this.vy = 0; this.onGround = true;
        }
      } else { this.pos.y = surf.y; this.vy = 0; this.onGround = true; }
      if (surf.water && this.pos.y < wl - 1.3) this.pos.y = wl - 1.3;
    }
    if (this.pos.y < -60) this.teleport(this.pos.x, this.pos.z);

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.swimming) { this.anim = this.speed > 0.4 ? 'swim' : 'tread'; this.phase += dt * (1.5 + this.speed); }
    else if (!this.onGround) this.anim = this.vy > 0 ? 'jump' : this.vy < -12 ? 'fall' : 'jump';
    else if (g.combat?.aiming) { stepGait(this, this.speed, dt); this.anim = g.combat.firing ? 'shoot' : 'aim'; }
    else if (this.actionT > 0) { this.anim = 'punch'; this.actionT -= dt * 3; if (this.actionT <= 0) this.actionT = 0; }
    else this.anim = stepGait(this, this.speed, dt);

    // enter vehicle
    if (I.hit('KeyF') || I.padBtn(3)) this.tryEnter();
  }

  // debug fly mode: no collision, camera-relative flight (Space up, Ctrl down, Shift fast)
  updateNoclip(dt) {
    const g = this.game, I = g.input, yaw = g.cameraRig.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = -fz, rz = fx;
    const mx = I.axis('KeyA', 'KeyD'), mz = I.axis('KeyS', 'KeyW'), my = I.axis('ControlLeft', 'Space');
    const sp = I.key('ShiftLeft') ? 90 : 22;
    this.pos.x += (fx * mz + rx * mx) * sp * dt; this.pos.z += (fz * mz + rz * mx) * sp * dt; this.pos.y += my * sp * dt;
    this.vel.set(0, 0, 0); this.vy = 0; this.onGround = false; this.swimming = false;
    if (mx || mz) this.heading = Math.atan2(fx * mz + rx * mx, fz * mz + rz * mx);
    this.speed = 0; this.anim = 'fall';
    if (I.hit('KeyF')) this.tryEnter();
  }

  syncSeat() {
    const v = this.vehicle; if (!v) return;
    this.pos.copy(v.pos);
    this.heading = v.heading; this.pitch = v.pitch; this.roll = v.roll;
    this.speed = v.speed;
    const seat = OPEN_SEAT[v.model];
    this.anim = seat || 'drive';
    if (seat) {
      const lift = v.model === 'kayak' ? 0.05 : v.model === 'jetski' ? 0.35 : v.model === 'cart' ? 0.3 : 0.9 + v.spec.L * 0.035 - 0.25;
      v.local(0, lift, v.model === 'jetski' ? -0.25 : v.model === 'kayak' ? -0.1 : -0.6, this.pos);
    }
  }

  knockback(v, s) { this.vel.x += v.x * s; this.vel.z += v.z * s; this.vy = 4; this.onGround = false; }

  tryEnter() {
    const g = this.game;
    let best = null, bd = 4.5;
    for (const v of g.vehicles.nearby(this.pos, 14)) {
      if (v.destroyed) continue;
      const d = Math.hypot(v.pos.x - this.pos.x, v.pos.z - this.pos.z) - (v.type === 'car' ? v.spec.L * 0.3 : v.spec.L * 0.35);
      if (d < bd && Math.abs(v.pos.y - this.pos.y) < 4) { bd = d; best = v; }
    }
    if (best) this.enterVehicle(best);
  }

  enterVehicle(v) {
    const g = this.game;
    if (v.driver && v.driver !== this) {
      // carjacking: throw the driver out
      const ped = v.driver;
      g.events.emit('carjack', { vehicle: v, ped });
      g.traffic?.ejectDriver(v);
    }
    this.vehicle = v; v.driver = this; v.driverIsPlayer = true; v.engineOn = true; v.tag = v.tag === 'police' ? 'police' : 'player';
    v.persistent = true;
    if (g.cameraRig) g.cameraRig.yaw = v.heading + Math.PI;
    if (v.stolenCheck !== false && (v.tag === 'police' || v.wasOccupied)) g.events.emit('crime', { type: v.tag === 'police' ? 'stealCop' : 'steal', pos: v.pos.clone() });
    g.events.emit('enterVehicle', { vehicle: v });
  }

  exitVehicle(force = false) {
    const v = this.vehicle; if (!v) return;
    const g = this.game;
    if (!force && v.speed > 9 && v.type === 'car') return;
    if (!force && (v.type === 'heli' || v.type === 'plane') && v.pos.y - g.world.collision.surface(v.pos.x, v.pos.z, v.pos.y, 1, _s).y > 4) {
      // bail out mid-air
    }
    v.driver = null; v.driverIsPlayer = false;
    if (v.type !== 'boat') v.ctrl.throttle = 0;
    v.ctrl.steer = 0; v.ctrl.handbrake = v.type === 'car';
    const side = v.type === 'boat' ? 0 : (v.spec.W || 2) / 2 + 0.7;
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    this.pos.set(v.pos.x + c * side, v.pos.y + 1.2, v.pos.z - s * side);
    this.heading = v.heading;
    this.vel.copy(v.vel).multiplyScalar(0.5); this.vy = 0;
    this.vehicle = null;
    g.events.emit('exitVehicle', { vehicle: v });
  }

  updateInVehicle(dt) {
    const g = this.game, I = g.input, v = this.vehicle;
    const c = v.ctrl;
    const blocked = g.ui?.blocking;
    const ax = (a, b) => (blocked ? 0 : I.axis(a, b));
    const padT = I.padVal(7) - I.padVal(6);
    if (v.type === 'car' || v.type === 'boat') {
      c.throttle = clamp(ax('KeyS', 'KeyW') + padT, -1, 1);
      c.steer = clamp(ax('KeyA', 'KeyD') + I.padAxis(0), -1, 1);
      c.handbrake = !blocked && (I.key('Space') || I.padBtn(2));
      c.brake = 0;
      if (v.spec.kayak) { // paddle strokes
        this.phase += dt * (Math.abs(c.throttle) > 0 ? 5 : 0.5);
        c.throttle *= 0.55 + 0.45 * Math.abs(Math.sin(this.phase));
      }
      v.lightsOn = g.sky.isNight || g.weather?.raining;
      if (v.spec.police && I.hit('KeyH')) v.sirenOn = !v.sirenOn;
      if (!v.spec.police && I.hit('KeyH')) g.events.emit('horn', { vehicle: v });
    } else if (v.type === 'heli') {
      c.lift = ax('ControlLeft', 'Space') + (I.padBtn(5) ? 1 : 0) - (I.padBtn(4) ? 1 : 0);
      c.pitch = ax('KeyS', 'KeyW') - I.padAxis(1) + ax('ArrowDown', 'ArrowUp');
      c.roll = ax('KeyA', 'KeyD') + I.padAxis(0) + ax('ArrowLeft', 'ArrowRight');
      c.yaw = ax('KeyQ', 'KeyE') + I.padAxis(2);
      v.lightsOn = g.sky.isNight;
    } else if (v.type === 'plane') {
      c.throttle = ax('ShiftLeft', 'KeyW') * 1 + padT - (I.key('KeyS') ? 1 : 0);
      c.brake = I.key('KeyS') || I.key('Space') ? 1 : 0;
      c.pitch = ax('ArrowUp', 'ArrowDown') - I.padAxis(3) + (I.mouse.locked && I.btn(2) ? 0 : 0);
      c.roll = ax('KeyA', 'KeyD') + I.padAxis(0) + ax('ArrowLeft', 'ArrowRight');
      c.yaw = ax('KeyQ', 'KeyE') + I.padAxis(2);
      v.lightsOn = true;
    }
    this.syncSeat();
    this.steer = c.steer;
    if ((I.hit('KeyF') || I.padBtn(3)) && !blocked) this.exitVehicle();
    if (v.destroyed && v.type === 'car') this.exitVehicle(true);
    if (v.sinking > 2) this.exitVehicle(true);
  }
}
