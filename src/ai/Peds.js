// Pedestrians: sidewalk walkers, beach crowds (sunbathing, strolling, dancing), street life,
// with reactions to danger (flee, cower, hands up), getting hit by cars and dying.
import * as THREE from 'three';
import { randomLook, stepGait } from '../actors/Humans.js';
import { RNG, mulberry32 } from '../core/rng.js';
import { GROUND } from '../world/gen/terrain.js';
import { clamp, damp, dampAngle, wrapAngle } from '../core/math.js';

const _p = {}, _s = { y: 0, deck: false, water: false, terrain: 0 };
const _hit = { px: 0, pz: 0, nx: 0, nz: 0, hit: false };
const BEACH_ZONES = new Set(['deco', 'midbeach', 'northbeach', 'keys', 'grove']);

let pid = 1;
export class Ped {
  constructor(x, y, z, look) {
    this.id = pid++;
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3();
    this.heading = 0; this.look = look; this.anim = 'idle'; this.phase = Math.random() * 6;
    this.state = 'walk'; this.speed = 0; this.health = 100; this.dead = false; this.deadT = 0;
    this.fear = 0; this.from = null; this.timer = 0; this.vy = 0;
    this.road = null; this.dir = 1; this.d = 0; this.side = 0; this.transit = null;
  }
}

export class Peds {
  constructor(game) {
    this.game = game; this.nav = game.nav;
    this.list = [];
    this.rng = mulberry32(99);
    this.spawnTimer = 0;
    this.density = 1;
    game.events.on('gunshot', (e) => this.panic(e.pos, 45, e.shooter));
    game.events.on('explosion', (e) => this.panic(e.pos, 70));
    game.events.on('crash', (e) => { if (e.impact > 12) this.panic(e.vehicle.pos, 18); });
    game.events.on('playerAttack', (e) => this.panic(e.pos, 14));
  }

  get target() {
    const g = this.game;
    const night = g.sky ? g.sky.isNight : false;
    return Math.round(g.quality.pedCount * this.density * (night ? 0.6 : 1) * (g.weather?.raining ? 0.4 : 1));
  }

  nearby(pos, r) {
    const out = [], r2 = r * r;
    for (const p of this.list) { if (p.dead) continue; const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z; if (dx * dx + dz * dz < r2) out.push(p); }
    return out;
  }

  spawnAt(x, z, opts = {}) {
    const s = this.game.world.collision.surface(x, z, 100, 200, _s);
    const p = new Ped(x, s.y, z, opts.look || randomLook(new RNG(Math.floor(this.rng() * 1e6))));
    if (opts.flee) { p.state = 'flee'; p.fear = 1; p.from = opts.from || p.pos.clone(); p.timer = 15; }
    this.list.push(p);
    return p;
  }

  spawnOne(center) {
    const g = this.game, w = g.world, rnd = this.rng, nav = this.nav;
    const day = !g.sky.isNight;
    for (let attempt = 0; attempt < 5; attempt++) {
      const a = rnd() * Math.PI * 2, dist = 50 + rnd() * 140;
      const x = center.x + Math.cos(a) * dist, z = center.z + Math.sin(a) * dist;
      const zk = w.zoneKey(x, z);
      const k = w.idx(x, z);
      const seed = Math.floor(rnd() * 1e6);
      const rng = new RNG(seed);
      // beach crowd
      if (day && BEACH_ZONES.has(zk) && w.T.ground[k] === GROUND.sand && w.T.sd[k] > 5 && !g.weather?.raining) {
        const p = new Ped(x, w.heightAt(x, z), z, randomLook(rng, { beach: true, female: rng.chance(0.5) }));
        const r = rng.next();
        p.state = r < 0.4 ? 'beachLie' : r < 0.6 ? 'beachStand' : r < 0.67 ? 'beachDance' : 'beachWalk';
        p.home = p.pos.clone(); p.heading = rng.float(0, 6.28);
        this.list.push(p);
        return p;
      }
      const roads = w.chunkRoads[w.chunkKey(x, z)];
      if (!roads.length) continue;
      const r = roads[Math.floor(rnd() * roads.length)];
      if (!r.sidewalk || r.hasDeck || r.len < 20) continue;
      const dir = rnd() < 0.5 ? 1 : -1;
      const d = rnd() * r.len;
      const side = r.width / 2 + r.sidewalk * (0.3 + rnd() * 0.45);
      nav.lanePos(r, dir, d, -0.5, _p, side);
      if (Math.hypot(_p.x - center.x, _p.z - center.z) < 45) continue;
      const p = new Ped(_p.x, _p.y + 0.16, _p.z, randomLook(rng, { female: rng.chance(0.5) }));
      p.road = r; p.dir = dir; p.d = d; p.side = side;
      p.walkSpeed = 1.1 + rnd() * 0.6;
      if (rnd() < 0.08) { p.state = 'phone'; p.timer = 5 + rnd() * 15; }
      this.list.push(p);
      return p;
    }
    return null;
  }

  // danger at pos: nearby peds flee or cower
  panic(pos, radius, shooter) {
    const r2 = radius * radius;
    for (const p of this.list) {
      if (p.dead) continue;
      const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z;
      if (dx * dx + dz * dz > r2) continue;
      p.fear = 1; p.from = pos.clone(); p.timer = 10 + Math.random() * 10;
      p.state = Math.random() < 0.25 ? 'cower' : 'flee';
      p.road = null;
    }
  }

  hurt(p, amount, impulse, source) {
    if (p.dead) return;
    p.health -= amount;
    if (impulse) { p.vel.add(impulse); p.vy = Math.min(8, impulse.length() * 0.35); }
    if (p.health <= 0) { p.dead = true; p.deadT = 0; p.anim = 'dead'; this.game.events.emit('pedKilled', { ped: p, source }); }
    else { p.state = 'flee'; p.fear = 1; p.from = source?.pos?.clone?.() || p.pos.clone(); p.timer = 15; p.road = null; }
    this.panic(p.pos, 12);
  }

  update(dt) {
    const g = this.game;
    const center = g.cameraRig.focus;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 0.15;
      let alive = 0; for (const p of this.list) if (!p.dead) alive++;
      if (alive < this.target) this.spawnOne(center);
    }
    const col = g.world.collision;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      const dc = Math.hypot(p.pos.x - center.x, p.pos.z - center.z);
      if ((dc > 260 && !p.keep) || (p.dead && p.deadT > 40) || p.gone) { this.list.splice(i, 1); continue; }
      if (p.dead) { p.deadT += dt; p.anim = 'dead'; this.fall(p, dt); continue; }
      if (dc > 160) continue; // freeze far peds (cheap)
      this.think(p, dt);
      // vehicles hitting peds
      for (const v of g.vehicles.nearby(p.pos, 6)) {
        if (v.speed < 3 || Math.abs(v.pos.y - p.pos.y) > 2) continue;
        const c = Math.cos(v.heading), s = Math.sin(v.heading);
        const dx = p.pos.x - v.pos.x, dz = p.pos.z - v.pos.z;
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (Math.abs(lx) < (v.spec.W || 2) / 2 + 0.3 && Math.abs(lz) < v.length / 2 + 0.3) {
          const imp = v.vel.clone().multiplyScalar(0.9); imp.y = 0;
          this.hurt(p, v.speed * 7, imp, v);
          if (v.driverIsPlayer) g.events.emit('crime', { type: 'hitPed', pos: p.pos.clone(), severity: p.dead ? 2 : 1 });
        } else if (v.speed > 8 && Math.abs(lx) < 4 && lz > 0 && lz < 18 && p.state !== 'dodge') {
          // dodge an incoming car
          const vf = v.vel.clone().normalize();
          const side = Math.sign(-dx * vf.z + dz * vf.x) || 1;
          p.vel.set(-vf.z * side * 6, 0, vf.x * side * 6); p.vy = 3.5; p.state = 'dodge'; p.timer = 0.8; p.road = null;
        }
      }
      // ground & buildings
      if (!p.road) {
        col.collideCircle(p.pos.x, p.pos.z, p.pos.y + 0.3, 0.3, 1.4, _hit);
        if (_hit.hit) { p.pos.x += _hit.px; p.pos.z += _hit.pz; if (p.state === 'flee') p.heading += 0.8; }
      }
      this.fall(p, dt);
    }
  }

  fall(p, dt) {
    if (p.road && !p.transit && p.vy === 0) return;
    const s = this.game.world.collision.surface(p.pos.x, p.pos.z, p.pos.y, 0.8, _s);
    let gy = s.y;
    if (s.water) gy = Math.max(gy, -1.2);
    p.pos.x += p.vel.x * dt; p.pos.z += p.vel.z * dt;
    p.vel.x = damp(p.vel.x, 0, p.dead ? 2.5 : 6, dt); p.vel.z = damp(p.vel.z, 0, p.dead ? 2.5 : 6, dt);
    if (p.pos.y > gy || p.vy > 0) { p.vy -= 22 * dt; p.pos.y += p.vy * dt; if (p.pos.y <= gy) { p.pos.y = gy; p.vy = 0; } }
    else p.pos.y = damp(p.pos.y, gy, 15, dt);
  }

  think(p, dt) {
    const g = this.game, nav = this.nav;
    p.timer -= dt;
    // player aiming a gun at them -> hands up / flee
    const cb = g.combat;
    if (cb?.aiming && cb.armed && !g.player.vehicle) {
      const dx = p.pos.x - g.player.pos.x, dz = p.pos.z - g.player.pos.z, d = Math.hypot(dx, dz);
      const yaw = g.cameraRig.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      if (d < 25 && (dx * fx + dz * fz) / d > 0.96 && p.state !== 'flee') { p.state = 'hands'; p.timer = 3; p.road = null; p.heading = Math.atan2(-dx, -dz); }
    }
    switch (p.state) {
      case 'walk': {
        if (!p.road) { p.state = 'wander'; break; }
        const r = p.road;
        if (p.transit) {
          const T = p.transit; T.u += (p.walkSpeed * dt) / T.len;
          const u = Math.min(1, T.u);
          p.pos.set(T.A.x + (T.B.x - T.A.x) * u, T.A.y + (T.B.y - T.A.y) * u, T.A.z + (T.B.z - T.A.z) * u);
          p.heading = dampAngle(p.heading, Math.atan2(T.B.x - T.A.x, T.B.z - T.A.z), 8, dt);
          if (T.u >= 1) { p.road = T.next; p.dir = T.dir; p.d = 1; p.transit = null; }
        } else {
          p.d += p.walkSpeed * dt;
          if (p.d >= p.road.len - 1) {
            const nodeId = p.dir > 0 ? r.b : r.a;
            const next = nav.nextRoad(nodeId, r, this.rng, { filter: (rr) => rr.sidewalk > 0 && !rr.hasDeck });
            const ndir = next === r ? -p.dir : next.a === nodeId ? 1 : -1;
            const A = { ...nav.lanePos(r, p.dir, p.road.len - 1, -0.5, {}, p.side) };
            const B = { ...nav.lanePos(next, ndir, 1, -0.5, {}, next.width / 2 + (next.sidewalk || 2) * 0.5) };
            A.y += 0.16; B.y += 0.16;
            p.transit = { A, B, next, dir: ndir, u: 0, len: Math.max(1, Math.hypot(B.x - A.x, B.z - A.z)) };
            p.side = next.width / 2 + (next.sidewalk || 2) * 0.5;
          } else {
            nav.lanePos(r, p.dir, p.d, -0.5, _p, p.side);
            p.pos.set(_p.x, _p.y + 0.16, _p.z);
            p.heading = dampAngle(p.heading, Math.atan2(_p.tx, _p.tz), 8, dt);
          }
        }
        p.speed = p.walkSpeed;
        p.anim = stepGait(p, p.speed, dt);
        if (this.rng() < dt * 0.01) { p.state = 'phone'; p.timer = 4 + this.rng() * 8; }
        break;
      }
      case 'phone': case 'idle':
        p.speed = 0; p.anim = p.state === 'phone' ? 'phone' : 'idle'; p.phase += dt * 2;
        if (p.timer <= 0) p.state = p.road ? 'walk' : 'wander';
        break;
      case 'wander': {
        if (p.timer <= 0) { p.heading += (this.rng() - 0.5) * 2; p.timer = 3 + this.rng() * 5; }
        // try to rejoin a sidewalk
        const nr = nav.nearest(p.pos.x, p.pos.z, 20, (r) => r.sidewalk > 0 && !r.hasDeck);
        if (nr && nr.d < 12 && this.rng() < dt) {
          p.road = nr.r; p.dir = this.rng() < 0.5 ? 1 : -1; p.d = p.dir > 0 ? nr.s : nr.r.len - nr.s; p.side = nr.r.width / 2 + nr.r.sidewalk * 0.5; p.walkSpeed = p.walkSpeed || 1.3; p.state = 'walk';
          break;
        }
        this.move(p, 1.2, dt);
        break;
      }
      case 'flee': {
        if (p.timer <= 0) { p.state = 'wander'; p.fear = 0; break; }
        const dx = p.pos.x - p.from.x, dz = p.pos.z - p.from.z;
        p.heading = dampAngle(p.heading, Math.atan2(dx, dz), 5, dt);
        this.move(p, 6.2, dt);
        break;
      }
      case 'dodge':
        p.anim = 'jump';
        if (p.timer <= 0) { p.state = 'flee'; p.from = p.pos.clone().sub(p.vel); p.timer = 6; }
        break;
      case 'cower':
        p.anim = 'cower'; p.speed = 0;
        if (p.timer <= 0) { p.state = 'flee'; p.timer = 8; }
        break;
      case 'hands':
        p.anim = 'hands'; p.speed = 0;
        if (p.timer <= 0) { p.state = 'flee'; p.timer = 10; p.from = g.player.pos.clone(); }
        break;
      case 'beachLie': p.anim = 'lie'; p.speed = 0; break;
      case 'beachStand': p.anim = p.id % 3 ? 'idle' : 'phone'; p.phase += dt * 2; if (p.timer <= 0) { p.timer = 5 + this.rng() * 10; p.heading += (this.rng() - 0.5); } break;
      case 'beachDance': p.anim = 'dance'; p.phase += dt * 4.4; break;
      case 'beachWalk': {
        if (p.timer <= 0 || p.pos.distanceTo(p.home) > 40) { p.heading = Math.atan2(p.home.x - p.pos.x + (this.rng() - 0.5) * 40, p.home.z - p.pos.z + (this.rng() - 0.5) * 40); p.timer = 6 + this.rng() * 8; }
        this.move(p, 1.1, dt);
        break;
      }
    }
  }

  move(p, speed, dt) {
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    // avoid walking into water
    const ahead = this.game.world.heightAt(p.pos.x + fx * 2, p.pos.z + fz * 2);
    if (ahead < -0.6) { p.heading += Math.PI * 0.6; return; }
    p.pos.x += fx * speed * dt; p.pos.z += fz * speed * dt;
    p.speed = speed;
    p.anim = stepGait(p, speed, dt);
  }
}
