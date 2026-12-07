// Third-person orbit / chase camera with collision, auto-centering behind vehicles and FOV kick.
import * as THREE from 'three';
import { clamp, damp, dampAngle, lerp } from './math.js';

const _r = { t: Infinity, nx: 0, ny: 0, nz: 0, obj: null };

export class CameraRig {
  constructor(camera, input) {
    this.camera = camera; this.input = input;
    this.yaw = 0; this.pitch = -0.18; this.dist = 4.6;
    this.target = new THREE.Vector3();
    this.idle = 0; this.shake = 0; this.mode = 0; // 0 = normal, 1 = far, 2 = first-person-ish hood
    this.baseFov = 62; this.fov = 62;
    this.sens = Number(localStorage.getItem('pl.sens') || 1);
    this.invertY = localStorage.getItem('pl.invY') === '1';
    this.focus = this.target;
  }

  update(dt, game) {
    const I = this.input, p = game.player;
    const v = p.vehicle;
    const mdx = I.mouse.dx * 0.0024 * this.sens, mdy = I.mouse.dy * 0.0024 * this.sens * (this.invertY ? -1 : 1);
    const pad = I.padAxis(2) * dt * 2.6, padY = I.padAxis(3) * dt * 2.0;
    const moved = Math.abs(mdx) + Math.abs(mdy) + Math.abs(pad) + Math.abs(padY) > 0.0001;
    this.yaw -= mdx + pad; this.pitch = clamp(this.pitch - mdy - padY, -1.35, 0.9);
    if (I.hit('KeyV')) this.mode = (this.mode + 1) % 3;
    if (moved) this.idle = 0; else this.idle += dt;

    let tgt, dist, height, fov = this.baseFov;
    if (v) {
      const big = v.spec.L;
      dist = [big * 1.25 + 3.5, big * 1.9 + 6, 0.01][this.mode];
      height = v.type === 'heli' ? 2.6 : v.type === 'plane' ? 2.2 : v.type === 'boat' ? 1.6 + big * 0.06 : 1.4 + big * 0.05;
      tgt = new THREE.Vector3(v.pos.x, v.pos.y + height, v.pos.z);
      if (this.mode === 2) tgt.copy(v.local(0, v.type === 'car' ? 1.15 : 1.6, v.type === 'car' ? 0.2 : 0.5));
      // auto-center behind the direction of travel
      const spd = v.speed;
      if (this.idle > 1.0 && (spd > 3 || v.type === 'plane')) {
        const dirYaw = v.type === 'heli' && spd < 5 ? v.heading : Math.atan2(v.vel.x, v.vel.z);
        const behind = (spd > 3 ? dirYaw : v.heading) + Math.PI;
        this.yaw = dampAngle(this.yaw, behind, 2.2, dt);
        this.pitch = damp(this.pitch, v.type === 'plane' ? -0.12 - v.pitch * 0.3 : -0.2, 1.5, dt);
      }
      if (this.mode === 2) { this.yaw = dampAngle(this.yaw, v.heading + Math.PI, 8, dt); }
      fov += clamp((spd - 15) * 0.35, 0, 16);
    } else {
      const aiming = game.combat?.aiming;
      dist = aiming ? 2.1 : this.mode === 1 ? 7 : this.mode === 2 ? 0.01 : 4.2;
      height = p.swimming ? 0.9 : 1.62 * p.look.height;
      tgt = new THREE.Vector3(p.pos.x, p.pos.y + height, p.pos.z);
      if (aiming) { // over-the-shoulder
        const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
        tgt.x += rx * 0.6; tgt.z += rz * 0.6; tgt.y += 0.05;
        fov = this.baseFov - 14;
      } else if (this.idle > 2.5 && p.speed > 2) {
        this.yaw = dampAngle(this.yaw, p.heading + Math.PI, 0.9, dt);
      }
    }
    this.fov = damp(this.fov, fov, 4, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.05) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
    this.dist = damp(this.dist, dist, 5, dt);
    if (this.target.lengthSq() === 0 || this.target.distanceToSquared(tgt) > 400) this.target.copy(tgt);
    else this.target.lerp(tgt, 1 - Math.exp(-(v ? 18 : 14) * dt));

    // orbit position
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, -sp, Math.cos(this.yaw) * cp); // from target to camera
    let d = this.dist;
    // collide with world
    const col = game.world.collision;
    col.raycast(this.target.x, this.target.y, this.target.z, dir.x, dir.y, dir.z, d + 0.4, _r);
    if (_r.t < d + 0.4) d = Math.max(0.4, _r.t - 0.4);
    const pos = this.target.clone().addScaledVector(dir, d);
    p.camHidden = !v && d < 0.9;
    // stay above ground / water
    const gy = Math.max(col.surface(pos.x, pos.z, pos.y, 0.5).y, game.water ? game.water.heightAt(pos.x, pos.z, game.time) : 0);
    if (pos.y < gy + 0.35) pos.y = gy + 0.35;
    // shake
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2);
      const s = this.shake * 0.25;
      pos.x += (Math.random() - 0.5) * s; pos.y += (Math.random() - 0.5) * s; pos.z += (Math.random() - 0.5) * s;
    }
    this.camera.position.copy(pos);
    if (d < 0.05) this.camera.rotation.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ');
    else this.camera.lookAt(this.target);
    this.focus = v ? v.pos : p.pos;
    this.speed = v ? v.speed : p.speed;
  }

  addShake(a) { this.shake = Math.min(2, this.shake + a); }
}
