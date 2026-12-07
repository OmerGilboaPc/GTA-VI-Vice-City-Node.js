// Ambient traffic: kinematic lane-following cars that obey signals, keep distance, turn at
// junctions, honk, and switch to full physics when hit (then try to rejoin the road).
import * as THREE from 'three';
import { signalState } from './RoadNav.js';
import { pickModel } from '../vehicles/VehicleSystem.js';
import { clamp, damp, lerp, wrapAngle } from '../core/math.js';
import { mulberry32 } from '../core/rng.js';
import { randomLook } from '../actors/Humans.js';
import { RNG } from '../core/rng.js';

const _p = {}, _q = {};

export class Traffic {
  constructor(game) {
    this.game = game;
    this.nav = game.nav;
    this.rng = mulberry32(4242);
    this.cars = [];
    this.spawnTimer = 0;
    this.density = 1;
  }

  get target() { return Math.round(this.game.quality.trafficCount * this.density); }

  spawnOne(center) {
    const w = this.game.world, nav = this.nav, rnd = this.rng;
    for (let attempt = 0; attempt < 6; attempt++) {
      const a = rnd() * Math.PI * 2, d = 140 + rnd() * 240;
      const x = center.x + Math.cos(a) * d, z = center.z + Math.sin(a) * d;
      const roads = w.chunkRoads[w.chunkKey(x, z)];
      if (!roads.length) continue;
      const r = roads[Math.floor(rnd() * roads.length)];
      if (r.type === 'service' || r.len < 30) continue;
      const dir = rnd() < 0.5 ? 1 : -1, lane = Math.floor(rnd() * r.lanes);
      const dist = (dir > 0 ? r.trimA : r.trimB) + rnd() * Math.max(1, r.len - r.trimA - r.trimB);
      nav.lanePos(r, dir, dist, lane, _p);
      const dd = Math.hypot(_p.x - center.x, _p.z - center.z);
      if (dd < 120) continue;
      // don't pop in right in front of the camera
      const cam = this.game.camera;
      const toX = _p.x - cam.position.x, toZ = _p.z - cam.position.z;
      const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
      if (dd < 220 && (toX * fwd.x + toZ * fwd.z) / (dd || 1) > 0.5) continue;
      if (this.game.vehicles.nearby(new THREE.Vector3(_p.x, 0, _p.z), 14).length) continue;
      const zk = w.zoneKey(_p.x, _p.z);
      const seed = Math.floor(rnd() * 1e6);
      let model = pickModel(zk, seed);
      const roll = rnd();
      if (roll < 0.04) model = 'police'; else if (roll < 0.06 && r.type !== 'rural') model = 'bus'; else if (roll < 0.075) model = 'ambulance';
      const v = this.game.vehicles.spawn(model, _p.x, _p.z, Math.atan2(_p.tx, _p.tz), { seed, tag: model === 'police' ? 'police' : 'traffic', y: _p.y });
      v.engineOn = true;
      if (this.game.cheats?.pinkTraffic) { v._origColor = v.color; v.color = 0xff3fa4; }
      v.ai = { road: r, dir, d: dist, lane, speed: r.speed * 0.6, aggr: 0.85 + rnd() * 0.35, junction: null, waitT: 0, honkT: 0, physics: false, hit: false, calmT: 0, rng: rnd };
      v.driverPed = { look: randomLook(new RNG(seed)) };
      v.wasOccupied = true;
      v.driver = v.driverPed;
      this.cars.push(v);
      return v;
    }
    return null;
  }

  ejectDriver(v) {
    const ped = v.driverPed;
    if (!ped) return;
    v.driverPed = null; v.driver = null;
    if (v.ai) { v.ai = null; const i = this.cars.indexOf(v); if (i >= 0) this.cars.splice(i, 1); }
    const side = (v.spec.W || 2) / 2 + 0.8;
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    this.game.peds?.spawnAt(v.pos.x + c * side, v.pos.z - s * side, { look: ped.look, flee: true, from: v.pos.clone() });
  }

  update(dt) {
    const g = this.game;
    const center = g.cameraRig.focus;
    // spawn / despawn
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 0.25;
      if (this.cars.length < this.target) this.spawnOne(center);
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const v = this.cars[i];
      const d = Math.hypot(v.pos.x - center.x, v.pos.z - center.z);
      if (v.removed || ((d > 480 || (v.destroyed && d > 200)) && !v.persistent && !v.driverIsPlayer)) {
        this.cars.splice(i, 1);
        if (!v.removed) g.vehicles.remove(v);
        continue;
      }
      if (v.driverIsPlayer || !v.ai) { this.cars.splice(i, 1); continue; }
      this.drive(v, dt);
    }
  }

  drive(v, dt) {
    const ai = v.ai, nav = this.nav, g = this.game;
    if (ai.hit && !ai.physics) {
      // switch to dynamic simulation; the vehicle system integrates it
      ai.physics = true; ai.calmT = 0;
      v.ctrl.throttle = 0; v.ctrl.steer = 0; v.ctrl.handbrake = false; v.grounded = true;
      if (v.driverPed && Math.random() < 0.15) { this.ejectDriver(v); return; }
    }
    if (ai.physics) {
      // coast to a stop, then try to rejoin the lane network
      v.ctrl.throttle = 0; v.ctrl.brake = 1;
      ai.calmT += dt;
      if (ai.calmT > 3 && v.speed < 1 && !v.destroyed) {
        const nr = nav.nearest(v.pos.x, v.pos.z, 10, (r) => r.type !== 'service');
        if (nr) {
          const r = nr.r, fwdDot = Math.sin(v.heading) * (r.pts[3] - r.pts[0]) + Math.cos(v.heading) * (r.pts[5] - r.pts[2]);
          ai.road = r; ai.dir = fwdDot >= 0 ? 1 : -1; ai.d = ai.dir > 0 ? nr.s : r.len - nr.s; ai.lane = 0; ai.junction = null;
          ai.physics = false; ai.hit = false; ai.speed = 0; v.ctrl.brake = 0;
          if (v.driverPed) g.events.emit('angryDriver', { vehicle: v });
        } else if (ai.calmT > 12) { v.ai = null; }
      }
      return;
    }

    // ----- kinematic lane following -----
    const r = ai.road;
    let limit = r.speed * ai.aggr * (g.weather?.raining ? 0.8 : 1);
    if (v.sirenOn) limit *= 1.3;
    // look ahead for obstacles (vehicles, player, peds)
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let gap = Infinity;
    const look = 10 + ai.speed * 1.6;
    for (const o of g.vehicles.nearby(v.pos, look + 6)) {
      if (o === v) continue;
      const dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z;
      const along = dx * fx + dz * fz, lat = Math.abs(-dx * fz + dz * fx);
      if (along > 0 && lat < 2.2 + (o.spec.W || 2) * 0.3 && Math.abs(o.pos.y - v.pos.y) < 3) gap = Math.min(gap, along - (o.length + v.length) / 2);
    }
    const peds = g.peds?.nearby(v.pos, look) || [];
    if (!g.player.vehicle) peds.push(g.player);
    for (const p of peds) {
      const dx = p.pos.x - v.pos.x, dz = p.pos.z - v.pos.z;
      const along = dx * fx + dz * fz, lat = Math.abs(-dx * fz + dz * fx);
      if (along > 0 && lat < 2.0 && Math.abs(p.pos.y - v.pos.y) < 3) {
        gap = Math.min(gap, along - v.length / 2 - 1.5);
        if (along < 14 && p === g.player && ai.honkT <= 0) { ai.honkT = 3; g.events.emit('horn', { vehicle: v }); }
      }
    }
    ai.honkT -= dt;

    let target = limit;
    if (gap < Infinity) target = Math.min(target, Math.max(0, (gap - 3) * 0.9));
    // signals at the end of this road
    if (!ai.junction) {
      const endNode = nav.nodes[ai.dir > 0 ? r.b : r.a];
      const trimEnd = ai.dir > 0 ? r.trimB : r.trimA;
      const toEnd = r.len - trimEnd - ai.d;
      if (endNode.signal && toEnd < 45 && toEnd > -0.5) {
        nav.lanePos(r, ai.dir, Math.max(0, r.len - trimEnd - 2), ai.lane, _q);
        const st = signalState(endNode, nav.axisOf(_q.tx, _q.tz), g.time);
        const stopDist = toEnd - 3;
        if (!ai.suspect && (st === 2 || (st === 1 && stopDist > ai.speed * 0.8))) target = Math.min(target, Math.max(0, stopDist * 0.7));
      }
      // slow for turns
      if (toEnd < 25 && endNode.edges.length > 2) target = Math.min(target, Math.max(7, toEnd * 0.5 + 6));
    }
    const accel = target > ai.speed ? 3.2 : 7.5;
    ai.speed = damp(ai.speed, target, accel / Math.max(1, Math.abs(target - ai.speed)) * 2, dt);
    if (Math.abs(ai.speed - target) < 0.3) ai.speed = target;
    v.braking = target < ai.speed - 0.5 || ai.speed < 0.3;
    const step = ai.speed * dt;

    // advance
    if (ai.junction) {
      const J = ai.junction;
      J.u += step / J.len;
      if (J.u >= 1) {
        ai.road = J.next; ai.dir = J.dir; ai.d = J.d0; ai.lane = J.lane; ai.junction = null;
      }
    } else {
      ai.d += step;
      const trimEnd = ai.dir > 0 ? r.trimB : r.trimA;
      if (ai.d >= r.len - trimEnd) {
        const nodeId = ai.dir > 0 ? r.b : r.a;
        const next = nav.nextRoad(nodeId, r, ai.rng, { filter: (rr) => rr.type !== 'service' });
        const ndir = next.a === nodeId ? 1 : -1;
        const nlane = Math.min(ai.lane, next.lanes - 1);
        const d0 = ndir > 0 ? next.trimA : next.trimB;
        const A = nav.lanePos(r, ai.dir, r.len - trimEnd, ai.lane, {});
        const B = nav.lanePos(next, ndir, d0, nlane, {});
        if (next === r) { // dead end: U-turn handled as a short arc
          ai.dir = -ai.dir; ai.d = (ai.dir > 0 ? r.trimA : r.trimB); ai.speed = 3;
        } else {
          const L = Math.hypot(B.x - A.x, B.z - A.z);
          ai.junction = { A, B, next, dir: ndir, d0, lane: nlane, u: 0, len: Math.max(2, L * 1.15), k: L * 0.5 };
        }
      }
    }
    // place
    let px, py, pz, tx, tz, slope = 0;
    if (ai.junction) {
      const { A, B, u, k } = ai.junction;
      // cubic Hermite between lane endpoints
      const u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      px = h00 * A.x + h10 * A.tx * k + h01 * B.x + h11 * B.tx * k;
      pz = h00 * A.z + h10 * A.tz * k + h01 * B.z + h11 * B.tz * k;
      py = lerp(A.y, B.y, u);
      const d00 = 6 * u2 - 6 * u, d10 = 3 * u2 - 4 * u + 1, d01 = -6 * u2 + 6 * u, d11 = 3 * u2 - 2 * u;
      tx = d00 * A.x + d10 * A.tx * k + d01 * B.x + d11 * B.tx * k;
      tz = d00 * A.z + d10 * A.tz * k + d01 * B.z + d11 * B.tz * k;
    } else {
      nav.lanePos(ai.road, ai.dir, ai.d, ai.lane, _p);
      px = _p.x; py = _p.y; pz = _p.z; tx = _p.tx; tz = _p.tz; slope = _p.slope;
    }
    const nh = Math.atan2(tx, tz);
    const prevH = v.heading;
    v.heading = wrapAngle(prevH + wrapAngle(nh - prevH) * (1 - Math.exp(-12 * dt)));
    v.yawRate = wrapAngle(v.heading - prevH) / Math.max(dt, 1e-4);
    v.steerAngle = clamp(-v.yawRate * 0.25, -0.5, 0.5);
    v.vel.set(Math.sin(v.heading) * ai.speed, 0, Math.cos(v.heading) * ai.speed);
    v.pos.set(px, py + 0.02, pz);
    v.pitch = damp(v.pitch, -Math.atan(slope), 8, dt);
    v.roll = 0;
    v.wheelSpin += (ai.speed / (v.spec.wheelR || 0.35)) * dt;
    v.lightsOn = g.sky.isNight || !!g.weather?.raining;
    v.grounded = true;
  }
}
