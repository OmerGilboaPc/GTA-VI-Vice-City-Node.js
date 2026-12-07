// Vehicle simulation: arcade-but-weighty physics for cars, boats, helicopters and planes.
import * as THREE from 'three';
import { getModels } from './models.js';
import { clamp, damp, lerp, wrapAngle } from '../core/math.js';

const _s = { y: 0, deck: false, water: false, terrain: 0 };
const _hit = { px: 0, pz: 0, nx: 0, nz: 0, hit: false };
const GRAV0 = 22; // a bit stronger than real gravity: snappier arcade jumps
// tunable vehicle physics shared with cheats and the debug menu
export const VPHYS = { gravity: 1 };

let nextId = 1;
export class Vehicle {
  constructor(world, model, x, z, heading = 0, opts = {}) {
    const lib = getModels().models[model];
    this.id = nextId++;
    this.world = world;
    this.model = model; this.spec = lib.spec; this.type = lib.type;
    const paints = this.spec.paints;
    this.color = opts.color ?? paints[(opts.seed ?? this.id) % paints.length];
    this.pos = new THREE.Vector3(x, opts.y ?? 0, z);
    this.vel = new THREE.Vector3();
    this.heading = heading; this.pitch = 0; this.roll = 0;
    this.yawRate = 0; this.vy = 0;
    this.steerAngle = 0; this.wheelSpin = 0; this.rotorAngle = 0; this.rotorSpeed = 0;
    this.ctrl = { throttle: 0, brake: 0, steer: 0, handbrake: false, lift: 0, pitch: 0, roll: 0, yaw: 0 };
    this.driver = null; this.passengers = [];
    this.health = 1000; this.damage = 0; this.destroyed = false; this.onFire = 0;
    this.lightsOn = false; this.braking = false; this.sirenOn = false;
    this.grounded = true; this.inWater = false; this.sinking = 0;
    this.engineOn = !!opts.engineOn;
    this.radius = this.type === 'car' ? Math.max(this.spec.W, 1.2) / 2 + 0.1 : this.type === 'boat' ? this.spec.W / 2 + 0.2 : this.type === 'heli' ? 3.0 : 4;
    this.length = this.spec.L;
    this.tag = opts.tag || null; // 'traffic' | 'parked' | 'police' | 'mission' | 'player'
    this.persistent = !!opts.persistent;
    this.speedKmh = 0;
    this.airborneT = 0; this.lastImpact = 0;
    this.wheelOffsets = [0, 0, 0, 0];
    this.wheelPhase = 0;
    this.altitudeHold = 0;
    if (this.type === 'car') this.settle();
    else if (this.type === 'boat') this.pos.y = 0;
    else this.settle();
  }

  get forward() { return new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)); }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get fwdSpeed() { return this.vel.x * Math.sin(this.heading) + this.vel.z * Math.cos(this.heading); }

  settle() {
    const s = this.world.collision.surface(this.pos.x, this.pos.z, this.pos.y + 50, 60, _s);
    this.pos.y = Math.max(s.y, this.type === 'car' ? s.y : 0);
  }

  // local offset to world
  local(lx, ly, lz, out = new THREE.Vector3()) {
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    return out.set(this.pos.x + lx * c + lz * s, this.pos.y + ly, this.pos.z - lx * s + lz * c);
  }

  applyDamage(amount, game) {
    if (this.destroyed || this.invuln || (this.driverIsPlayer && game?.cheats?.vehInvuln)) return;
    this.health -= amount; this.dmgAccum = (this.dmgAccum || 0) + amount;
    this.damage = clamp(1 - this.health / 1000, 0, 1);
    if (this.health < 250 && !this.onFire) this.onFire = 0.01;
    if (this.health <= 0) this.explode(game);
  }
  explode(game) {
    if (this.destroyed) return;
    this.destroyed = true; this.health = 0; this.damage = 1; this.engineOn = false;
    this.color = 0x1a1a1a;
    this.vy = 6; this.vel.multiplyScalar(0.3);
    game?.events?.emit('explosion', { pos: this.pos.clone(), vehicle: this, radius: 9 });
  }

  update(dt, game) {
    if (this.onFire > 0 && !this.destroyed) { this.onFire += dt; if (this.onFire > 6) this.explode(game); }
    switch (this.type) {
      case 'car': this.updateCar(dt, game); break;
      case 'boat': this.updateBoat(dt, game); break;
      case 'heli': this.updateHeli(dt, game); break;
      case 'plane': this.updatePlane(dt, game); break;
    }
    this.speedKmh = this.speed * 3.6;
  }

  // ---------------- cars ----------------
  updateCar(dt, game) {
    const sp = this.spec, c = this.ctrl;
    const live = !this.destroyed && this.engineOn && !this.inWater;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = fz, rz = -fx; // local +x
    let vLong = this.vel.x * fx + this.vel.z * fz;
    let vLat = this.vel.x * rx + this.vel.z * rz;

    if (this.grounded) {
      // engine & brakes
      const throttle = live ? c.throttle : 0;
      const accelMax = (sp.power / sp.mass) * 26; // m/s^2 scale
      const top = sp.maxSpeed;
      this.braking = false;
      if (throttle > 0) {
        if (vLong < -0.5) { vLong += 18 * throttle * dt; this.braking = true; }
        else vLong += throttle * accelMax * Math.max(0, 1 - Math.pow(Math.max(0, vLong) / top, 2)) * dt;
      } else if (throttle < 0) {
        if (vLong > 0.5) { vLong -= 16 * -throttle * dt; this.braking = true; }
        else vLong = Math.max(-top * 0.3, vLong + throttle * accelMax * 0.6 * dt);
      }
      if (c.brake > 0) { vLong = damp(vLong, 0, 3 * c.brake, dt); this.braking = true; }
      if (c.handbrake) { vLong = damp(vLong, 0, 1.4, dt); this.braking = true; }
      // rolling resistance + aero drag
      vLong -= Math.sign(vLong) * Math.min(Math.abs(vLong), (0.35 + 0.0016 * vLong * vLong) * dt * (throttle === 0 ? 2.2 : 1));
      // lateral grip (drift with handbrake / low grip at speed)
      const grip = sp.grip * (c.handbrake ? 0.18 : 1) * (1 - game?.weatherWet * 0.25 || 1);
      vLat = damp(vLat, 0, 9 * grip, dt);
      // steering
      const maxSteer = lerp(0.62, 0.16, clamp(Math.abs(vLong) / 45, 0, 1));
      this.steerAngle = damp(this.steerAngle, -c.steer * maxSteer, 10, dt);
      const targetYaw = (vLong / (sp.wb || 2.6)) * Math.tan(this.steerAngle) * (c.handbrake ? 1.5 : 1);
      this.yawRate = damp(this.yawRate, targetYaw, c.handbrake ? 5 : 9, dt);
      this.vel.x = fx * vLong + rx * vLat; this.vel.z = fz * vLong + rz * vLat;
    } else {
      // airborne: keep momentum, slight air control
      this.yawRate = damp(this.yawRate, 0, 1.2, dt);
      this.braking = false;
    }
    this.heading = wrapAngle(this.heading + this.yawRate * dt);
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    this.wheelSpin += (vLong / (sp.wheelR || 0.35)) * dt;

    // ground following using 4 wheel probes
    const hx = (sp.track || 1.6) / 2, hz = (sp.wb || 2.6) / 2;
    const yRef = this.pos.y + 0.6;
    const pts = [[-hx, hz], [hx, hz], [-hx, -hz], [hx, -hz]];
    let sum = 0, ys = [], water = 0;
    const cs = Math.cos(this.heading), sn = Math.sin(this.heading);
    for (const [lx, lz] of pts) {
      const wx = this.pos.x + lx * cs + lz * sn, wz = this.pos.z - lx * sn + lz * cs;
      const s = this.world.collision.surface(wx, wz, yRef, 1.2, _s);
      ys.push(s.y); sum += s.y; if (s.water) water++;
    }
    const gy = sum / 4;
    const front = (ys[0] + ys[1]) / 2, rear = (ys[2] + ys[3]) / 2, left = (ys[0] + ys[2]) / 2, right = (ys[1] + ys[3]) / 2;
    const tPitch = -Math.atan2(front - rear, sp.wb || 2.6), tRoll = Math.atan2(right - left, sp.track || 1.6);
    if (this.pos.y > gy + 0.25 || this.vy > 0.5) {
      // airborne
      this.grounded = false; this.airborneT += dt;
      this.vy -= GRAV0 * VPHYS.gravity * dt;
      this.pos.y += this.vy * dt;
      this.pitch = damp(this.pitch, clamp(-this.vy * 0.02, -0.4, 0.4), 1.5, dt);
      if (this.pos.y <= gy) {
        const impact = -this.vy;
        this.pos.y = gy; this.vy = 0; this.grounded = true;
        if (impact > 12) this.applyDamage((impact - 12) * 18, game);
        if (this.airborneT > 0.5) game?.events?.emit('landed', { vehicle: this, air: this.airborneT });
        this.airborneT = 0;
      }
    } else {
      // on the ground: follow terrain; detect ramps launching us
      const newY = gy;
      const climb = (newY - this.pos.y) / Math.max(dt, 1e-4);
      this.pos.y = newY;
      this.grounded = true; this.airborneT = 0;
      this.vy = climb > 3 ? Math.min(climb, 14) : 0;
      if (this.vy > 3) { this.grounded = false; this.pos.y += 0.05; }
      this.pitch = damp(this.pitch, tPitch, 12, dt);
      this.roll = damp(this.roll, tRoll + clamp(-this.yawRate * vLong * 0.004, -0.06, 0.06), 10, dt);
    }
    // body bounce
    for (let i = 0; i < 4; i++) this.wheelOffsets[i] = damp(this.wheelOffsets[i], 0, 10, dt);

    // water
    this.inWater = water >= 3 && this.pos.y < -0.6;
    if (water >= 3 && this.pos.y < -0.3) {
      this.vel.multiplyScalar(Math.exp(-2.5 * dt));
      this.sinking += dt;
      this.engineOn = false;
    }

    this.collideStatic(dt, game);
  }

  collideStatic(dt, game) {
    const r = this.radius;
    const half = Math.max(0, this.length / 2 - r);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    for (const s of half > 0.2 ? [half, -half, 0] : [0]) {
      const cx = this.pos.x + fx * s, cz = this.pos.z + fz * s;
      this.world.collision.collideCircle(cx, cz, this.pos.y + 0.3, r, 1.4, _hit);
      if (!_hit.hit) continue;
      this.pos.x += _hit.px; this.pos.z += _hit.pz;
      const vn = this.vel.x * _hit.nx + this.vel.z * _hit.nz;
      if (vn < 0) {
        const bounce = this.type === 'boat' ? 0.3 : 0.25;
        this.vel.x -= (1 + bounce) * vn * _hit.nx; this.vel.z -= (1 + bounce) * vn * _hit.nz;
        this.vel.multiplyScalar(0.85);
        const impact = -vn;
        if (impact > 6) {
          this.applyDamage((impact - 6) * 9, game);
          this.yawRate += (Math.random() - 0.5) * impact * 0.08;
          if (performance.now() - this.lastImpact > 300) { this.lastImpact = performance.now(); game?.events?.emit('crash', { vehicle: this, impact }); }
        }
      }
    }
  }

  // ---------------- boats ----------------
  updateBoat(dt, game) {
    const sp = this.spec, c = this.ctrl;
    const live = !this.destroyed && (this.engineOn || sp.kayak);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = fz, rz = -fx;
    let vLong = this.vel.x * fx + this.vel.z * fz;
    let vLat = this.vel.x * rx + this.vel.z * rz;
    const water = game?.water;
    const t = game?.time || 0;
    const wh = (x, z) => (water ? water.heightAt(x, z, t) : 0);
    const depth = -this.world.heightAt(this.pos.x, this.pos.z);
    const aground = depth < sp.draft * 0.8;

    if (live) {
      const accel = sp.kayak ? 2.2 : (sp.power / sp.mass) * 18 + 2;
      if (c.throttle > 0) vLong += c.throttle * accel * Math.max(0, 1 - Math.pow(Math.max(0, vLong) / sp.maxSpeed, 2)) * dt;
      else if (c.throttle < 0) vLong = Math.max(-sp.maxSpeed * 0.3, vLong + c.throttle * accel * 0.5 * dt);
    }
    vLong = damp(vLong, 0, aground ? 3 : 0.25 + (c.throttle === 0 ? 0.25 : 0), dt);
    vLat = damp(vLat, 0, sp.jetski ? 2.2 : 1.6, dt);
    const turnAuthority = clamp(Math.abs(vLong) / 6, sp.kayak ? 0.6 : 0.15, 1) * Math.sign(vLong || 1);
    this.yawRate = damp(this.yawRate, -c.steer * sp.turn * turnAuthority * (live ? 1 : 0.2), 3, dt);
    // carving: some lateral velocity when turning hard
    vLat += this.yawRate * vLong * 0.05 * dt;
    this.heading = wrapAngle(this.heading + this.yawRate * dt);
    this.vel.x = fx * vLong + rx * vLat; this.vel.z = fz * vLong + rz * vLat;
    const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    // beaching: refuse to move onto dry land
    const nd = -this.world.heightAt(nx + fx * sp.L * 0.4, nz + fz * sp.L * 0.4);
    if (nd < 0.15 && !sp.airboat) {
      this.vel.multiplyScalar(0.2);
      if (Math.abs(vLong) > 8) game?.events?.emit('crash', { vehicle: this, impact: Math.abs(vLong) });
    } else { this.pos.x = nx; this.pos.z = nz; }

    // buoyancy: sample wave height at bow/stern/sides
    const L = sp.L * 0.4, W = sp.W * 0.45;
    const hB = wh(this.pos.x + fx * L, this.pos.z + fz * L), hS = wh(this.pos.x - fx * L, this.pos.z - fz * L);
    const hL = wh(this.pos.x + rx * W, this.pos.z + rz * W), hR = wh(this.pos.x - rx * W, this.pos.z - rz * W);
    const planing = clamp(Math.abs(vLong) / sp.maxSpeed, 0, 1);
    const targetY = (hB + hS + hL + hR) / 4 + planing * (sp.kayak ? 0 : 0.35) - (this.sinking > 0 ? this.sinking * 0.4 : 0);
    if (this.pos.y > targetY + 0.3) { this.vy -= GRAV0 * VPHYS.gravity * dt; this.pos.y += this.vy * dt; if (this.pos.y < targetY) { if (this.vy < -6) game?.events?.emit('splash', { pos: this.pos.clone(), v: -this.vy }); this.vy = 0; this.pos.y = targetY; } }
    else { this.vy = (targetY - this.pos.y) * 6; this.pos.y = damp(this.pos.y, targetY, 6, dt); if (this.vy > 3 && planing > 0.6) { this.pos.y += 0.05; } }
    const tPitch = -Math.atan2(hB - hS, sp.L * 0.8) - planing * 0.12 * (sp.kayak ? 0 : 1) * (c.throttle > 0 ? 1 : 0.4);
    const tRoll = Math.atan2(hL - hR, sp.W * 0.9) + this.yawRate * planing * (sp.jetski ? 0.55 : 0.3);
    this.pitch = damp(this.pitch, tPitch, 4, dt);
    this.roll = damp(this.roll, tRoll, 4, dt);
    if (sp.airboat) this.rotorAngle += (live ? 25 + c.throttle * 40 : 0) * dt;
    this.inWater = true;
    this.collideStatic(dt, game);
  }

  // ---------------- helicopters ----------------
  updateHeli(dt, game) {
    const c = this.ctrl;
    const live = !this.destroyed && this.engineOn;
    this.rotorSpeed = damp(this.rotorSpeed, live ? 1 : 0, live ? 0.6 : 0.3, dt);
    this.rotorAngle += this.rotorSpeed * 32 * dt;
    const power = this.rotorSpeed > 0.85 ? 1 : 0;
    const ground = this.world.collision.surface(this.pos.x, this.pos.z, this.pos.y + 1, 1.5, _s);
    const gy = Math.max(ground.y, ground.water ? 0 : ground.y);
    const onGround = this.pos.y <= gy + 0.05;
    // attitude from controls
    const tPitch = power ? c.pitch * 0.4 : 0, tRoll = power ? c.roll * 0.35 : 0;
    this.pitch = damp(this.pitch, onGround ? 0 : tPitch, 2.5, dt);
    this.roll = damp(this.roll, onGround ? 0 : tRoll, 2.5, dt);
    this.yawRate = damp(this.yawRate, power ? -c.yaw * 1.4 : 0, 3, dt);
    if (!onGround) this.heading = wrapAngle(this.heading + this.yawRate * dt);
    // horizontal acceleration from tilt
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = fz, rz = -fx;
    const ax = (fx * this.pitch + rx * -this.roll) * 38, az = (fz * this.pitch + rz * -this.roll) * 38;
    this.vel.x += ax * dt * power; this.vel.z += az * dt * power;
    this.vel.x = damp(this.vel.x, 0, 0.45, dt); this.vel.z = damp(this.vel.z, 0, 0.45, dt);
    const hs = this.speed; if (hs > this.spec.maxSpeed) { this.vel.x *= this.spec.maxSpeed / hs; this.vel.z *= this.spec.maxSpeed / hs; }
    // vertical
    const lift = power ? c.lift * 14 : 0;
    this.vy = damp(this.vy, lift, power ? 1.8 : 0, dt);
    if (!power) this.vy -= GRAV0 * VPHYS.gravity * 0.6 * dt;
    if (this.pos.y > 900) this.vy = Math.min(this.vy, 0);
    this.pos.x += this.vel.x * dt; this.pos.y += this.vy * dt; this.pos.z += this.vel.z * dt;
    if (this.pos.y < gy) {
      if (this.vy < -12) this.applyDamage(400, game);
      this.pos.y = gy; this.vy = Math.max(0, this.vy);
      this.vel.multiplyScalar(Math.exp(-4 * dt));
    }
    // obstacle collision (buildings)
    this.world.collision.collideCircle(this.pos.x, this.pos.z, this.pos.y, 3.0, 2.5, _hit);
    if (_hit.hit) {
      this.pos.x += _hit.px; this.pos.z += _hit.pz;
      const sp = this.speed; this.vel.multiplyScalar(-0.3);
      if (sp > 8) this.applyDamage(sp * 25, game);
    }
    if (ground.water && this.pos.y < 0.2 && this.destroyed) this.sinking += dt;
  }

  // ---------------- planes ----------------
  updatePlane(dt, game) {
    const sp = this.spec, c = this.ctrl;
    const live = !this.destroyed && this.engineOn;
    this.throttleLevel = clamp((this.throttleLevel || 0) + (live ? c.throttle : -1) * 0.5 * dt, 0, 1);
    this.rotorAngle += (0.3 + this.throttleLevel) * 50 * dt * (live ? 1 : 0);
    this.pitchUp ??= 0;
    const fwd = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(-this.pitchUp, this.heading, this.roll, 'YXZ'));
    let v = this.vel.dot(fwd);
    const surf = this.world.collision.surface(this.pos.x, this.pos.z, this.pos.y + 1, 1.5, _s);
    const gy = sp.floats ? Math.max(surf.y, 0) : surf.y;
    const onGround = this.pos.y <= gy + 0.1;
    const waterBelow = surf.y < 0;
    // thrust and drag along heading
    v += (this.throttleLevel * 16 - 0.002 * v * v - (onGround ? (waterBelow && sp.floats ? 0.6 : 0.3) : 0)) * dt;
    if (onGround && c.brake > 0) v = damp(v, 0, 1.5, dt);
    v = clamp(v, -2, sp.maxSpeed);
    const lift = clamp((v - sp.minSpeed * 0.6) / (sp.minSpeed * 0.6), 0, 1.3);
    // control surfaces (authority scales with airspeed)
    const auth = clamp(v / sp.minSpeed, 0, 1.2);
    if (!onGround) {
      this.roll = clamp(this.roll + -c.roll * 1.6 * auth * dt, -1.3, 1.3);
      this.roll = damp(this.roll, 0, c.roll === 0 ? 0.8 : 0, dt);
      this.pitchUp = clamp(this.pitchUp + c.pitch * 0.9 * auth * dt, -1.1, 1.1);
      // banked turn
      this.heading = wrapAngle(this.heading - Math.sin(this.roll) * 0.9 * auth * dt - c.yaw * 0.4 * auth * dt);
      // stall: nose drops
      if (lift < 0.5) this.pitchUp = damp(this.pitchUp, -0.5, 0.8, dt);
    } else {
      this.roll = damp(this.roll, 0, 4, dt);
      this.heading = wrapAngle(this.heading - c.yaw * 0.8 * clamp(v / 8, -1, 1) * dt - c.roll * 0.5 * clamp(v / 8, 0, 1) * dt);
      if (lift > 0.9 && c.pitch > 0) this.pitchUp = clamp(this.pitchUp + c.pitch * 0.6 * dt, 0, 0.3);
      else this.pitchUp = damp(this.pitchUp, 0, 3, dt);
    }
    const nf = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(-this.pitchUp, this.heading, 0, 'YXZ'));
    this.vel.copy(nf).multiplyScalar(v);
    this.vy = this.vel.y - GRAV0 * VPHYS.gravity * (1 - Math.min(1, lift)) * (onGround ? 0 : 1) * 0.6;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt; this.pos.y += this.vy * dt;
    if (this.pos.y < gy) {
      const impact = -this.vy;
      this.pos.y = gy;
      const badLanding = (!sp.floats && waterBelow) || (sp.floats && !waterBelow && v > 15) || impact > 9 || Math.abs(this.roll) > 0.5;
      if (badLanding && v > 6) this.applyDamage(impact * 30 + v * 10, game);
      if (this.pitchUp < 0) this.pitchUp = 0;
    }
    this.world.collision.collideCircle(this.pos.x, this.pos.z, this.pos.y, 4, 2.5, _hit);
    if (_hit.hit && v > 10) { this.applyDamage(1000, game); this.pos.x += _hit.px; this.pos.z += _hit.pz; this.vel.set(0, 0, 0); }
    this.airspeed = v;
    this.pitch = -this.pitchUp;
  }
}
