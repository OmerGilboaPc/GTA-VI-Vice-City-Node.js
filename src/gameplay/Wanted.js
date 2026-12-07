// Wanted level & police response: patrol cars that chase (road-graph pathing + direct pursuit),
// officers on foot (arrest or shoot), a spotlight helicopter, police boats on water,
// line-of-sight search zone, evasion cooldown, busted / wasted handling.
import * as THREE from 'three';
import { Ped } from '../ai/Peds.js';
import { stepGait } from '../actors/Humans.js';
import { clamp, damp, dampAngle, wrapAngle } from '../core/math.js';

const HEAT = { hitPed: 1, carjack: 1, assault: 1, stealCop: 2, gunshot: 1, murder: 2, robbery: 2, assaultCop: 2, shootCop: 3, killCop: 3, explosion: 2, destroyCop: 3 };
const UNITS = [0, 2, 3, 4, 6, 7];
const HELIS = [0, 0, 0, 1, 1, 2];
const COP_LOOK = { skin: 0xc68e6a, hair: 0x1a1210, shirt: 0x1d2b4a, sleeve: 0x1d2b4a, pants: 0x18213a, legs: 0x18213a, shoes: 0x0b0b0b, prop: 0x111111, height: 1.03, build: 1.1, bald: false };
const SKINS = [0xc68e6a, 0x8d5a3b, 0xe8c09a, 0x5a3825, 0xd9a47c];
const _s = { y: 0, deck: false, water: false, terrain: 0 };
const _r = { t: Infinity };
const _p = {};

export class Wanted {
  constructor(game) {
    this.game = game;
    this.level = 0; this.heat = 0;
    this.units = []; this.officers = []; this.helis = [];
    this.lastKnown = new THREE.Vector3();
    this.searching = false; this.unseenT = 0; this.coolT = 0;
    this.searchZone = null;
    this.spawnT = 0; this.bustT = 0; this.busted = false;
    this.spotLight = null;
    game.events.on('crime', (e) => this.crime(e));
    game.events.on('gunshot', (e) => { if (e.shooter === game.player) this.crime({ type: 'gunshot', pos: e.pos }); });
    game.events.on('pedKilled', (e) => { if (e.source === game.player || e.source === game.player.vehicle) this.crime({ type: 'murder', pos: e.ped.pos }); });
  }

  // a cop or a witness has to see a minor crime for it to count
  witnessed(pos, type) {
    if (HEAT[type] >= 2 || this.level > 0) return true;
    for (const u of this.units) if (u.pos.distanceTo(pos) < 70) return true;
    for (const v of this.game.traffic.cars) if (v.tag === 'police' && v.pos.distanceTo(pos) < 70) return true;
    return Math.random() < (type === 'gunshot' ? 0.6 : 0.3);
  }

  crime(e) {
    const g = this.game;
    if (g.cheats?.noWanted || g.player.dead) return;
    const h = HEAT[e.type] ?? 1;
    if (!this.witnessed(e.pos || g.player.pos, e.type)) return;
    this.heat += h;
    const target = clamp(Math.max(this.level, h >= 3 ? 2 : 1, Math.floor(this.heat / 4) + 1), 0, 5);
    this.setLevel(target);
    this.spot(g.player.pos);
  }

  setLevel(l) {
    const g = this.game;
    l = clamp(l, 0, 5);
    if (g.cheats?.noWanted && l > this.level) return; // never wanted also blocks scripted stars
    if (g.cheats?.freezeWanted && l !== this.level && !this._force) return;
    if (l > this.level) { g.audio?.sfx('wanted'); g.state.data.stats.wanted = Math.max(g.state.data.stats.wanted, l); }
    if (l === 0 && this.level > 0) { g.hud?.notify('You lost the cops.'); this.clear(); }
    this.level = l;
  }
  // set the level even when it is frozen (debug menu)
  forceLevel(l) { this._force = true; this.setLevel(l); this._force = false; }
  spot(p) { this.lastKnown.copy(p); this.searching = false; this.unseenT = 0; this.coolT = 0; this.searchZone = null; }

  clear() {
    this.heat = 0; this.searching = false; this.searchZone = null; this.coolT = 0;
    for (const u of this.units) { u.sirenOn = false; u.police.leave = true; }
    for (const o of this.officers) o.leave = true;
    for (const h of this.helis) h.police.leave = true;
  }

  // cancel everything instantly (respawn)
  reset() {
    const g = this.game;
    this.level = 0; this.heat = 0; this.searching = false; this.searchZone = null; this.coolT = 0; this.bustT = 0;
    for (const u of [...this.units, ...this.helis]) g.vehicles.remove(u);
    this.units = []; this.helis = []; this.officers = [];
  }

  // ---------- spawning ----------
  spawnCar() {
    const g = this.game, nav = g.nav, p = g.player.pos;
    const water = g.player.vehicle?.type === 'boat' || g.player.swimming;
    for (let tries = 0; tries < 12; tries++) {
      const a = Math.random() * Math.PI * 2, d = 110 + Math.random() * 90;
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (water) {
        if (g.world.heightAt(x, z) > -2.5) continue;
        const v = g.vehicles.spawn('policeboat', x, z, Math.atan2(p.x - x, p.z - z), { tag: 'police', engineOn: true });
        return this.addUnit(v, true);
      }
      const nr = nav.nearest(x, z, 60, (r) => r.type !== 'service');
      if (!nr) continue;
      const r = nr.r, dir = Math.random() < 0.5 ? 1 : -1;
      nav.lanePos(r, dir, dir > 0 ? nr.s : r.len - nr.s, 0, _p);
      if (Math.hypot(_p.x - p.x, _p.z - p.z) < 80) continue;
      const model = this.level >= 4 && Math.random() < 0.4 ? 'suv' : 'police';
      const v = g.vehicles.spawn(model, _p.x, _p.z, Math.atan2(_p.tx, _p.tz), { tag: 'police', engineOn: true, color: model === 'suv' ? 0x111418 : undefined });
      return this.addUnit(v, false);
    }
    return null;
  }
  addUnit(v, boat) {
    v.sirenOn = true; v.lightsOn = true; v.engineOn = true; v.isPolice = true;
    v.police = { boat, path: null, pathT: 0, wp: null, stuckT: 0, reverseT: 0, crew: 2, deployed: false, leave: false, roamT: 0, roam: null };
    this.units.push(v);
    return v;
  }
  spawnHeli() {
    const g = this.game, p = g.player.pos;
    const a = Math.random() * Math.PI * 2;
    const v = g.vehicles.spawn('policeheli', p.x + Math.cos(a) * 300, p.z + Math.sin(a) * 300, 0, { tag: 'police', y: 80, engineOn: true });
    v.kinematic = true; v.rotorSpeed = 1; v.isPolice = true; v.lightsOn = true;
    v.police = { leave: false, orbit: Math.random() * 6.28 };
    if (!this.spotLight) {
      this.spotLight = new THREE.SpotLight(0xe8f0ff, 0, 220, 0.12, 0.45, 2);
      this.spotLight.castShadow = false;
      g.scene.add(this.spotLight); g.scene.add(this.spotLight.target);
    }
    this.helis.push(v);
    return v;
  }
  spawnOfficer(v, side) {
    const g = this.game;
    const x = v.pos.x + Math.cos(v.heading) * 1.6 * side, z = v.pos.z - Math.sin(v.heading) * 1.6 * side;
    const s = g.world.collision.surface(x, z, v.pos.y + 3, 6, _s);
    const o = new Ped(x, s.y, z, { ...COP_LOOK, skin: SKINS[Math.floor(Math.random() * SKINS.length)] });
    o.cop = true; o.health = 120; o.car = v; o.state = 'chase'; o.shootT = 1 + Math.random(); o.heading = v.heading;
    o.armed = true;
    this.officers.push(o);
    return o;
  }

  hurtOfficer(o, dmg, source) {
    if (o.dead) return;
    o.health -= dmg;
    if (source === this.game.player) this.crime({ type: o.health <= 0 ? 'killCop' : 'assaultCop', pos: o.pos });
    if (o.health <= 0) { o.dead = true; o.deadT = 0; o.anim = 'dead'; if (source === this.game.player) this.game.state.data.stats.kills++; }
  }

  // ---------- update ----------
  update(dt) {
    const g = this.game, P = g.player;
    const target = P.vehicle ? P.vehicle.pos : P.pos;
    // visibility
    let seen = false;
    if (this.level > 0 && !P.dead) {
      for (const u of this.units) if (!u.destroyed && this.canSee(u.pos, target, 85)) { seen = true; break; }
      if (!seen) for (const o of this.officers) if (!o.dead && this.canSee(o.pos, target, 60, 1.6)) { seen = true; break; }
      if (!seen) for (const h of this.helis) if (h.pos.distanceTo(target) < 140) { seen = true; break; }
      if (seen) this.spot(target);
      else {
        this.unseenT += dt;
        if (this.unseenT > 9) {
          this.searching = true;
          if (!this.searchZone) this.searchZone = { x: this.lastKnown.x, z: this.lastKnown.z, r: 80 + this.level * 45 };
          const inside = Math.hypot(target.x - this.searchZone.x, target.z - this.searchZone.z) < this.searchZone.r;
          if (!inside && !g.cheats?.freezeWanted) { this.coolT += dt; if (this.coolT > 8 + this.level * 3) this.setLevel(0); }
          else this.coolT = Math.max(0, this.coolT - dt * 0.5);
        }
      }
    }
    // spawn reinforcements
    this.spawnT -= dt;
    if (this.level > 0 && this.spawnT <= 0 && !P.dead && !g.cheats?.noPolice) {
      this.spawnT = 3;
      const cars = this.units.filter((u) => !u.destroyed && !u.police.leave).length;
      if (cars < UNITS[this.level]) this.spawnCar();
      const helis = this.helis.filter((h) => !h.destroyed && !h.police.leave).length;
      if (helis < HELIS[this.level]) this.spawnHeli();
    }
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (u.removed || u.police.recycle || (u.police.leave && u.pos.distanceTo(g.cameraRig.focus) > 220) || u.pos.distanceTo(g.cameraRig.focus) > 600) {
        if (!u.removed && u.driver !== P) g.vehicles.remove(u);
        this.units.splice(i, 1); continue;
      }
      if (u.driverIsPlayer || u.destroyed) { u.sirenOn = u.driverIsPlayer ? u.sirenOn : false; continue; }
      this.driveUnit(u, target, dt);
    }
    for (let i = this.helis.length - 1; i >= 0; i--) {
      const h = this.helis[i];
      if (h.removed || h.destroyed) { if (h.destroyed) h.kinematic = false; this.helis.splice(i, 1); continue; }
      if (this.flyHeli(h, target, dt)) { g.vehicles.remove(h); this.helis.splice(i, 1); }
    }
    if (this.spotLight) {
      const h = this.helis.find((x) => !x.police.leave);
      const on = !!h && g.sky.isNight;
      this.spotLight.intensity = damp(this.spotLight.intensity, on ? 2600 : 0, 3, dt);
      if (h) { this.spotLight.position.copy(h.pos).y -= 1.5; this.spotLight.target.position.lerp(this.searching ? new THREE.Vector3(this.lastKnown.x + Math.sin(g.time * 0.7) * 25, this.lastKnown.y, this.lastKnown.z + Math.cos(g.time * 0.5) * 25) : target, 1 - Math.exp(-4 * dt)); }
    }
    this.updateOfficers(dt, target);
    // busted: an officer next to a slow, unarmed-looking player at level 1, or any level when stopped
    if (this.level > 0 && !P.dead && !this.busted) {
      let near = false;
      const pv = P.vehicle;
      for (const o of this.officers) {
        if (o.dead) continue;
        const d = Math.hypot(o.pos.x - target.x, o.pos.z - target.z);
        if (d < (pv ? 3.2 : 1.9) && (pv ? pv.speed < 1.2 : P.speed < 1.6)) { near = true; break; }
      }
      this.bustT = near ? this.bustT + dt : Math.max(0, this.bustT - dt * 2);
      if (this.bustT > (pv ? 2.2 : 1.4)) this.bust();
    }
  }

  canSee(from, to, range, eye = 1.2) {
    const dx = to.x - from.x, dy = to.y + 1 - (from.y + eye), dz = to.z - from.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > range) return false;
    this.game.world.collision.raycast(from.x, from.y + eye, from.z, dx / d, dy / d, dz / d, d, _r);
    return _r.t >= d - 1;
  }

  driveUnit(u, target, dt) {
    const g = this.game, ai = u.police, c = u.ctrl;
    let goal = target;
    if (ai.leave || this.level === 0) {
      ai.leave = true;
      // drive away from the player
      if (!ai.roam || u.pos.distanceTo(ai.roam) < 20) ai.roam = new THREE.Vector3(u.pos.x + (u.pos.x - target.x) * 3, 0, u.pos.z + (u.pos.z - target.z) * 3);
      goal = ai.roam;
    } else if (this.searching && this.searchZone) {
      ai.roamT -= dt;
      if (!ai.roam || ai.roamT <= 0 || u.pos.distanceTo(ai.roam) < 15) {
        const a = Math.random() * 6.28, r = Math.random() * this.searchZone.r;
        ai.roam = new THREE.Vector3(this.searchZone.x + Math.cos(a) * r, 0, this.searchZone.z + Math.sin(a) * r); ai.roamT = 12;
      }
      goal = ai.roam;
    }
    const dist = Math.hypot(goal.x - u.pos.x, goal.z - u.pos.z);
    // no progress for a long time (wedged somewhere): recycle the unit when nobody is looking
    ai.progT = (ai.progT || 0) + dt;
    if (ai.best == null || dist < ai.best - 5) { ai.best = dist; ai.progT = 0; }
    if (ai.progT > 12 && !ai.deployed && u.pos.distanceTo(g.camera.position) > 60) { ai.leave = true; u.police.recycle = true; }
    // boats: straight line
    let aim = goal;
    ai.losT = (ai.losT || 0) - dt;
    if (ai.losT <= 0) { ai.losT = 0.5; ai.los = dist < 90 && this.canSee(u.pos, goal, 90, 1.0); }
    if (!ai.boat && !(ai.los && dist < 90)) {
      ai.pathT -= dt;
      if (ai.pathT <= 0 || !ai.path) {
        ai.pathT = 2.5;
        const a = g.nav.nearestNode(u.pos.x, u.pos.z), b = g.nav.nearestNode(goal.x, goal.z);
        ai.path = a !== b ? g.nav.path(a, b, 4000) : null;
        // drop the start node when the car is already past it, heading to the next one
        if (ai.path && ai.path.length > 1) {
          const n0 = g.nav.nodes[ai.path[0]], n1 = g.nav.nodes[ai.path[1]];
          if (Math.hypot(n1.x - u.pos.x, n1.z - u.pos.z) < Math.hypot(n1.x - n0.x, n1.z - n0.z)) ai.path.shift();
        }
      }
      if (ai.path) {
        while (ai.path.length) { const n = g.nav.nodes[ai.path[0]]; if (Math.hypot(n.x - u.pos.x, n.z - u.pos.z) < 12) ai.path.shift(); else break; }
        if (ai.path.length) { const n = g.nav.nodes[ai.path[0]]; aim = { x: n.x, z: n.z }; }
        else ai.path = null;
      }
    }
    const want = Math.atan2(aim.x - u.pos.x, aim.z - u.pos.z);
    let diff = wrapAngle(want - u.heading);
    // stuck → reverse
    if (ai.reverseT > 0) {
      ai.reverseT -= dt;
      c.throttle = 0; c.brake = 1; c.steer = clamp(diff * 2, -1, 1); c.handbrake = false;
      return;
    }
    if (c.throttle > 0.5 && u.speed < 1.2) ai.stuckT += dt; else ai.stuckT = Math.max(0, ai.stuckT - dt);
    if (ai.stuckT > 2.2) { ai.stuckT = 0; ai.reverseT = 1.6; }
    // deploy officers when close to an on-foot / stopped player
    const stuckNear = ai.progT > 5 && u.pos.distanceTo(target) < 70 && !ai.leave;
    const close = (!ai.leave && !this.searching && dist < 22) || stuckNear;
    const P = g.player;
    if (close && !ai.boat && !ai.deployed && (stuckNear || !P.vehicle || P.vehicle.speed < 4) && u.speed < 6) {
      ai.deployed = true; this.spawnOfficer(u, 1); if (this.level >= 2) this.spawnOfficer(u, -1);
    }
    if (ai.deployed && !ai.leave) { c.throttle = 0; c.brake = 1; c.steer = 0; c.handbrake = true; u.sirenOn = true; return; }
    const fast = this.level >= 3 ? 1 : 0.85;
    const onFoot = !P.vehicle;
    let throttle = dist > 12 ? fast : dist > 6 ? 0.3 : 0;
    // approach people on foot carefully: brake to stop beside them; ram only vehicles at 3+ stars
    if (onFoot && !ai.leave && !this.searching && dist < 40) throttle = Math.min(throttle, u.speed > dist * 0.45 ? 0 : 0.5);
    // ram at 3+ stars; otherwise slow down near the target
    if (Math.abs(diff) > 1.3 && u.speed > 12) throttle = 0.2;
    c.steer = clamp(-diff * 2.2, -1, 1);
    c.throttle = throttle; c.brake = (dist < 6 && (this.level < 3 || onFoot)) || (onFoot && !this.searching && u.speed > dist * 0.5 && dist < 40) ? 1 : 0; c.handbrake = Math.abs(diff) > 1.6 && u.speed > 10;
    if (ai.boat) { c.throttle = dist > 15 ? 1 : 0; c.steer = clamp(-diff * 2, -1, 1); }
  }

  flyHeli(h, target, dt) {
    const g = this.game, ai = h.police;
    h.rotorSpeed = 1; h.rotorAngle = (h.rotorAngle || 0) + 32 * dt;
    let gx, gz, gy;
    if (ai.leave || this.level === 0) {
      ai.leave = true;
      gx = h.pos.x + Math.sin(h.heading) * 200; gz = h.pos.z + Math.cos(h.heading) * 200; gy = 160;
      if (h.pos.distanceTo(g.cameraRig.focus) > 650) return true;
    } else {
      const c = this.searching ? this.lastKnown : target;
      ai.orbit += dt * 0.25;
      gx = c.x + Math.cos(ai.orbit) * 45; gz = c.z + Math.sin(ai.orbit) * 45;
      gy = Math.max(g.world.heightAt(gx, gz), 0) + 55;
      // stay above buildings
      const s = g.world.collision.surface(gx, gz, 600, 600, _s); gy = Math.max(gy, s.y + 25);
    }
    const dx = gx - h.pos.x, dz = gz - h.pos.z, dy = gy - h.pos.y;
    const d = Math.hypot(dx, dz), sp = Math.min(38, d * 0.8);
    const vx = d > 0.1 ? dx / d * sp : 0, vz = d > 0.1 ? dz / d * sp : 0;
    h.vel.x = damp(h.vel.x, vx, 1.2, dt); h.vel.z = damp(h.vel.z, vz, 1.2, dt);
    h.vy = damp(h.vy || 0, clamp(dy, -8, 8), 1.5, dt);
    h.pos.x += h.vel.x * dt; h.pos.z += h.vel.z * dt; h.pos.y += h.vy * dt;
    const look = ai.leave ? Math.atan2(h.vel.x, h.vel.z) : Math.atan2(target.x - h.pos.x, target.z - h.pos.z);
    h.heading = dampAngle(h.heading, look, 1.2, dt);
    const fwd = h.vel.x * Math.sin(h.heading) + h.vel.z * Math.cos(h.heading);
    const lat = h.vel.x * Math.cos(h.heading) - h.vel.z * Math.sin(h.heading);
    h.pitch = damp(h.pitch, clamp(fwd / 90, -0.25, 0.25), 2, dt);
    h.roll = damp(h.roll, clamp(-lat / 90, -0.25, 0.25), 2, dt);
    // a sniper on board at 4+ stars
    if (!ai.leave && this.level >= 4 && !this.searching) {
      ai.shootT = (ai.shootT ?? 2) - dt;
      if (ai.shootT <= 0) { ai.shootT = 1.2 + Math.random(); this.copShoot(h.pos.clone().add(new THREE.Vector3(0, -1.5, 0)), target, 0.05, 9, h); }
    }
    return false;
  }

  copShoot(from, target, spread, dmg, shooter) {
    const g = this.game;
    const dir = new THREE.Vector3(target.x - from.x, target.y + 1.1 - from.y, target.z - from.z).normalize();
    dir.x += (Math.random() - 0.5) * spread * 2; dir.y += (Math.random() - 0.5) * spread * 2; dir.z += (Math.random() - 0.5) * spread * 2; dir.normalize();
    g.effects.muzzle(from, dir);
    g.audio?.gun('pistol', from);
    const hit = g.combat.hitscan(from, dir, 120, dmg, shooter, from);
    if (hit?.kind === 'vehicle' && hit.v === g.player.vehicle) g.player.damage(dmg * 0.15, shooter);
  }

  updateOfficers(dt, target) {
    const g = this.game, P = g.player, col = g.world.collision;
    for (let i = this.officers.length - 1; i >= 0; i--) {
      const o = this.officers[i];
      const dc = o.pos.distanceTo(g.cameraRig.focus);
      if (dc > 250 || (o.dead && o.deadT > 30)) { this.officers.splice(i, 1); continue; }
      if (o.dead) { o.deadT += dt; o.anim = 'dead'; continue; }
      o.timer -= dt; o.shootT -= dt;
      const dx = target.x - o.pos.x, dz = target.z - o.pos.z, d = Math.hypot(dx, dz);
      if (o.leave || this.level === 0) {
        // walk back to the car and get in
        const car = o.car;
        if (!car || car.removed || car.destroyed) { o.heading += dt; this.walk(o, 1.4, dt); }
        else {
          const cd = Math.hypot(car.pos.x - o.pos.x, car.pos.z - o.pos.z);
          if (cd < 2.5) { this.officers.splice(i, 1); car.police.deployed = this.officers.some((x) => x.car === car); continue; }
          o.heading = dampAngle(o.heading, Math.atan2(car.pos.x - o.pos.x, car.pos.z - o.pos.z), 6, dt);
          this.walk(o, 3, dt);
        }
      } else if (this.searching) {
        if (!o.roam || o.timer <= 0) { o.roam = new THREE.Vector3(this.lastKnown.x + (Math.random() - 0.5) * 40, 0, this.lastKnown.z + (Math.random() - 0.5) * 40); o.timer = 6; }
        o.heading = dampAngle(o.heading, Math.atan2(o.roam.x - o.pos.x, o.roam.z - o.pos.z), 4, dt);
        this.walk(o, 2.4, dt);
      } else {
        o.heading = dampAngle(o.heading, Math.atan2(dx, dz), 8, dt);
        const lethal = this.level >= 2 || g.combat?.aiming || (g.combat?.armed && this.level >= 1 && this.heat > 2);
        if (lethal && d < 45 && this.canSee(o.pos, target, 50, 1.5)) {
          // stop and shoot
          o.anim = o.shootT < 0.15 ? 'shoot' : 'aim'; o.speed = 0;
          if (o.shootT <= 0) { o.shootT = 0.6 + Math.random() * 0.8; const muzzle = o.pos.clone().add(new THREE.Vector3(Math.sin(o.heading) * 0.6, 1.35, Math.cos(o.heading) * 0.6)); this.copShoot(muzzle, target, 0.035 + d * 0.0015, 7 + this.level, o); }
          if (d > 14) this.walk(o, 3.2, dt);
        } else if (d > 1.4) this.walk(o, d > 6 ? 5.6 : 2.5, dt);
        else { o.anim = 'aim'; o.speed = 0; }
      }
      // ground
      const s = col.surface(o.pos.x, o.pos.z, o.pos.y + 1.5, 4, _s);
      o.pos.y = damp(o.pos.y, s.y, 12, dt);
      // pushed by vehicles
      for (const v of g.vehicles.nearby(o.pos, 4)) {
        const vd = Math.hypot(v.pos.x - o.pos.x, v.pos.z - o.pos.z);
        if (vd < (v.spec.W || 2) * 0.7 && v.speed > 4) { this.hurtOfficer(o, v.speed * 6, v.driverIsPlayer ? P : v); o.vel.copy(v.vel).multiplyScalar(0.6); }
      }
    }
  }

  walk(o, speed, dt) {
    const fx = Math.sin(o.heading), fz = Math.cos(o.heading);
    const nx = o.pos.x + fx * speed * dt, nz = o.pos.z + fz * speed * dt;
    const hit = { px: 0, pz: 0, nx: 0, nz: 0, hit: false };
    this.game.world.collision.collideCircle(nx, nz, o.pos.y, 0.35, 1.7, hit);
    o.pos.x = nx + (hit.hit ? hit.px : 0); o.pos.z = nz + (hit.hit ? hit.pz : 0);
    o.speed = speed;
    o.anim = stepGait(o, speed, dt);
  }

  bust() {
    const g = this.game;
    this.busted = true;
    g.hud?.showBig('BUSTED', 'Bail and confiscated weapons cost you money', 'busted');
    g.audio?.sfx('busted');
    g.events.emit('playerBusted', {});
    setTimeout(() => {
      const fine = Math.min(g.state.data.money, 500 + this.level * 400);
      g.state.addMoney(-fine);
      for (const k of Object.keys(g.state.data.weapons)) if (k !== 'fist') delete g.state.data.weapons[k];
      g.state.data.weapon = 'fist';
      g.respawn('police');
      this.busted = false;
    }, 3500);
  }
}
