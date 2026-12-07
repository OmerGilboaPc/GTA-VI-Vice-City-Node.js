// Owns every vehicle: simulation, vehicle-vehicle collisions, spatial queries and streaming of
// parked cars, docked boats and aircraft around the player.
import * as THREE from 'three';
import { Vehicle } from './Vehicle.js';
import { VehicleRenderer } from './VehicleRenderer.js';
import { RNG, hash2 } from '../core/rng.js';

const CELL = 32;

export class VehicleSystem {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.renderer = new VehicleRenderer(game.scene);
    this.grid = new Map();
    this.parkedLive = new Map(); // parked index -> vehicle
    this.staticLive = new Map(); // static spawn key -> vehicle
    this.staticSpawns = this.buildStaticSpawns();
    this._t = 0;
  }

  add(v) { this.list.push(v); return v; }
  remove(v) {
    const i = this.list.indexOf(v); if (i >= 0) this.list.splice(i, 1);
    if (v.parkedIndex != null) this.parkedLive.delete(v.parkedIndex);
    if (v.staticKey != null) this.staticLive.delete(v.staticKey);
    v.removed = true;
  }
  spawn(model, x, z, heading, opts = {}) { return this.add(new Vehicle(this.game.world, model, x, z, heading, opts)); }

  // Boats at marinas, jet skis/kayaks at beach rentals, aircraft at heliports/airport, party boats offshore
  buildStaticSpawns() {
    const w = this.game.world, out = [];
    const rng = new RNG(777);
    for (const d of w.P.docks) {
      const px = -d.dz, pz = d.dx, h = Math.atan2(d.dx, d.dz);
      if (d.type === 'marina') {
        for (let t = 14, k = 0; t < d.len - 4; t += 14, k++) for (const s of [-1, 1]) {
          if (rng.chance(0.25)) continue;
          const model = rng.weighted([['speedboat', 0.4], ['cruiser', 0.25], ['fishing', 0.25], ['yacht', 0.1]]);
          const off = model === 'yacht' ? 12 : 7;
          out.push({ model, x: d.x + d.dx * (t + 6) + px * s * off, z: d.z + d.dz * (t + 6) + pz * s * off, h: h + Math.PI / 2 * s, seed: rng.int(0, 99) });
        }
      } else if (d.type === 'seaplane') {
        out.push({ model: 'seaplane', x: d.x + d.dx * (d.len + 8), z: d.z + d.dz * (d.len + 8), h, seed: 1 });
        out.push({ model: 'airboat', x: d.x + d.dx * 12 + px * 5, z: d.z + d.dz * 12 + pz * 5, h, seed: 2 });
      } else if (d.type === 'beachRental' || d.type === 'pier') {
        for (let k = 0; k < 3; k++) out.push({ model: k === 2 ? 'kayak' : 'jetski', x: d.x + d.dx * (10 + k * 4) + px * 6, z: d.z + d.dz * (10 + k * 4) + pz * 6, h, seed: rng.int(0, 99) });
      }
    }
    for (const p of w.P.pois) {
      if (p.type === 'heliport') out.push({ model: 'heli', x: p.x, z: p.z, h: 0, seed: 0, y: (p.y ?? undefined) });
      if (p.type === 'airport') { out.push({ model: 'stunt', x: -2420, z: -1500, h: Math.PI, seed: 0 }); out.push({ model: 'heli', x: -2200, z: -1700, h: 0, seed: 2 }); }
      if (p.type === 'police') out.push({ model: 'police', x: p.x + 14, z: p.z + 14, h: 0, seed: 0, tag: 'police' });
      if (p.type === 'hospital') out.push({ model: 'ambulance', x: p.x + 14, z: p.z - 14, h: 0, seed: 0 });
      if (p.type === 'speedway') for (let k = 0; k < 4; k++) out.push({ model: k % 2 ? 'super' : 'sports', x: p.x - 20 + k * 6, z: p.z - 150, h: Math.PI / 2, seed: k });
      if (p.type === 'property' && p.kind === 'safehouse') out.push({ model: 'sports', x: p.x + 10, z: p.z + 10, h: 0, seed: 3 });
    }
    // anchored party boats / yachts offshore off Coral Beach and in the bay
    for (let k = 0; k < 10; k++) {
      const x = 2250 + rng.float(0, 200), z = -3000 + k * 400 + rng.float(-80, 80);
      out.push({ model: rng.chance(0.5) ? 'yacht' : 'cruiser', x, z, h: rng.float(0, 6), seed: k, anchored: true });
    }
    for (let k = 0; k < 8; k++) out.push({ model: rng.pick(['speedboat', 'fishing', 'cruiser']), x: 1000 + rng.float(0, 450), z: -2400 + k * 330, h: rng.float(0, 6), seed: k, anchored: true });
    // golf carts at the north shore golf course
    for (const p of w.L.parcels) if (p.kind === 'golf' && rng.chance(0.5)) out.push({ model: 'cart', x: p.r[0] + 6, z: p.r[1] + 6, h: 0, seed: rng.int(0, 9) });
    // sanity: water vehicles need water, land vehicles need land
    return out.filter((s) => {
      const h = w.heightAt(s.x, s.z);
      const isWater = ['speedboat', 'cruiser', 'yacht', 'jetski', 'kayak', 'airboat', 'fishing', 'seaplane', 'policeboat'].includes(s.model);
      return isWater ? h < -0.8 : h > 0.2;
    });
  }

  nearby(pos, r) {
    const out = [];
    const r2 = r * r;
    for (const v of this.list) { const dx = v.pos.x - pos.x, dz = v.pos.z - pos.z; if (dx * dx + dz * dz < r2) out.push(v); }
    return out;
  }

  streamParked(center) {
    const w = this.game.world, P = w.P.parked;
    const R = 170, R2 = R * R, D2 = 260 * 260;
    // spawn
    if ((this._t++ % 15) === 0) {
      for (let i = 0; i < P.length; i++) {
        if (this.parkedLive.has(i)) continue;
        const p = P[i];
        const dx = p.x - center.x, dz = p.z - center.z;
        if (dx * dx + dz * dz > R2) continue;
        if (hash2(i, 9, 4) < 0.35) continue; // not every slot is occupied
        const zk = w.zoneKey(p.x, p.z);
        const model = pickModel(zk, p.seed);
        const v = this.spawn(model, p.x, p.z, p.heading, { seed: p.seed, tag: 'parked', y: p.y });
        v.parkedIndex = i; v.ctrl.handbrake = true;
        this.parkedLive.set(i, v);
      }
      for (let k = 0; k < this.staticSpawns.length; k++) {
        if (this.staticLive.has(k)) continue;
        const s = this.staticSpawns[k];
        const dx = s.x - center.x, dz = s.z - center.z;
        if (dx * dx + dz * dz > 600 * 600) continue;
        const v = this.spawn(s.model, s.x, s.z, s.h, { seed: s.seed, tag: s.tag || 'static', y: s.y });
        v.staticKey = k; v.anchored = !!s.anchored;
        if (s.tag === 'police') v.tag = 'police';
        this.staticLive.set(k, v);
      }
    }
    // despawn far, untouched vehicles
    for (const v of this.list.slice()) {
      if (v.persistent || v.driver) continue;
      const dx = v.pos.x - center.x, dz = v.pos.z - center.z, d2 = dx * dx + dz * dz;
      if (v.parkedIndex != null && d2 > D2) this.remove(v);
      else if (v.staticKey != null && d2 > 750 * 750) this.remove(v);
      else if (v.destroyed && d2 > 300 * 300) this.remove(v);
    }
  }

  update(dt) {
    const g = this.game;
    const center = g.cameraRig.focus;
    this.streamParked(center);
    const simR2 = 420 * 420;
    for (const v of this.list) {
      const dx = v.pos.x - center.x, dz = v.pos.z - center.z;
      if (dx * dx + dz * dz > simR2 && !v.driverIsPlayer) continue;
      if ((v.ai && !v.ai.physics) || v.kinematic) continue; // kinematic traffic / police heli are moved by their AI
      if (v.tag === 'parked' && !v.driver && v.speed < 0.05 && v.grounded && !v.disturbed) continue; // sleeping
      if (v.anchored && !v.driver) { v.vel.set(0, 0, 0); v.ctrl.throttle = 0; }
      v.update(dt, g);
    }
    this.collideVehicles(dt);
    this.renderer.update(this.list, g.camera.position);
  }

  // Oriented-box-ish collisions between vehicles using two circles each.
  collideVehicles(dt) {
    const g = this.game;
    this.grid.clear();
    const circles = [];
    for (const v of this.list) {
      if (v.type === 'plane' && v.pos.y > 20) continue;
      const r = v.radius, half = Math.max(0, v.length / 2 - r), fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      for (const s of half > 0.3 ? [half, -half] : [0]) {
        const c = { v, x: v.pos.x + fx * s, z: v.pos.z + fz * s, r };
        circles.push(c);
        const k = (Math.floor(c.x / CELL) * 73856093) ^ (Math.floor(c.z / CELL) * 19349663);
        let l = this.grid.get(k); if (!l) this.grid.set(k, (l = [])); l.push(c);
      }
    }
    for (const a of circles) {
      const cx = Math.floor(a.x / CELL), cz = Math.floor(a.z / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const l = this.grid.get(((cx + i) * 73856093) ^ ((cz + j) * 19349663)); if (!l) continue;
        for (const b of l) {
          if (b.v === a.v || b.v.id < a.v.id) continue;
          if (Math.abs(a.v.pos.y - b.v.pos.y) > 2.5) continue;
          const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), rr = a.r + b.r;
          if (d >= rr || d < 1e-4) continue;
          const nx = dx / d, nz = dz / d, pen = rr - d;
          const va = a.v, vb = b.v;
          const ma = massOf(va), mb = massOf(vb);
          const wa = mb / (ma + mb), wb = ma / (ma + mb);
          // wake kinematic traffic into physics when hit hard
          for (const v of [va, vb]) if (v.ai && !v.ai.physics) v.ai.hit = true;
          va.pos.x -= nx * pen * wa; va.pos.z -= nz * pen * wa;
          vb.pos.x += nx * pen * wb; vb.pos.z += nz * pen * wb;
          const rv = (vb.vel.x - va.vel.x) * nx + (vb.vel.z - va.vel.z) * nz;
          if (rv < 0) {
            const j = -(1.3) * rv;
            va.vel.x -= nx * j * wa; va.vel.z -= nz * j * wa;
            vb.vel.x += nx * j * wb; vb.vel.z += nz * j * wb;
            va.yawRate += (Math.random() - 0.5) * j * 0.05; vb.yawRate += (Math.random() - 0.5) * j * 0.05;
            va.disturbed = vb.disturbed = true;
            if (-rv > 5) {
              va.applyDamage((-rv - 5) * 6 * wa, g); vb.applyDamage((-rv - 5) * 6 * wb, g);
              g.events.emit('crash', { vehicle: va, other: vb, impact: -rv });
            }
          }
        }
      }
    }
  }
}

function massOf(v) { return v.spec.mass || 1500; }

const DISTRICT_CARS = {
  downtown: [['sedan', 3], ['suv', 2], ['sports', 1.2], ['taxi', 1.5], ['super', 0.4], ['van', 0.6]],
  heights: [['suv', 2], ['sports', 2], ['super', 1], ['sedan', 2]],
  deco: [['sports', 2.5], ['super', 1], ['muscle', 1.5], ['sedan', 1.5], ['taxi', 1], ['suv', 1]],
  midbeach: [['suv', 2], ['sports', 2], ['sedan', 2], ['super', 0.6]],
  northbeach: [['suv', 2], ['sedan', 2], ['sports', 1]],
  callesol: [['sedan', 3], ['muscle', 2], ['pickup', 1], ['van', 1]],
  eastside: [['sedan', 3], ['muscle', 2], ['pickup', 1.5], ['van', 1]],
  industrial: [['pickup', 3], ['van', 3], ['sedan', 1]],
  suburbs: [['suv', 3], ['sedan', 3], ['pickup', 1.5], ['van', 0.5]],
  grove: [['suv', 2], ['sedan', 2], ['sports', 1], ['cart', 0.3]],
  isles: [['super', 1.5], ['sports', 2], ['suv', 2]],
  keys: [['pickup', 2], ['suv', 1.5], ['sedan', 1], ['cart', 1]],
  swamp: [['pickup', 3], ['suv', 1], ['muscle', 1]],
  rural: [['pickup', 3], ['sedan', 1], ['muscle', 1]],
};
export function pickModel(zone, seed) {
  const list = DISTRICT_CARS[zone] || DISTRICT_CARS.downtown;
  const rng = new RNG(seed * 7 + 3);
  return rng.weighted(list);
}
