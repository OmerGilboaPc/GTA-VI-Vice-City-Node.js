// Weapons, aiming, hitscan shooting (on foot and drive-by), melee and explosions.
import * as THREE from 'three';
import { clamp } from '../core/math.js';

export const WEAPONS = {
  fist: { id: 'fist', name: 'Fists', slot: 1, melee: true, damage: 18, rate: 2.2, range: 1.8 },
  bat: { id: 'bat', name: 'Baseball Bat', slot: 1, melee: true, damage: 40, rate: 1.5, range: 2.2, price: 120 },
  pistol: { id: 'pistol', name: 'Pistol', slot: 2, damage: 28, rate: 4, clip: 12, range: 120, spread: 0.01, price: 600, ammoPrice: 60, ammoPack: 36 },
  smg: { id: 'smg', name: 'Micro SMG', slot: 3, damage: 16, rate: 12, clip: 30, range: 80, spread: 0.035, auto: true, driveBy: true, price: 1800, ammoPrice: 120, ammoPack: 90 },
  shotgun: { id: 'shotgun', name: 'Pump Shotgun', slot: 4, damage: 14, pellets: 8, rate: 1.1, clip: 8, range: 40, spread: 0.07, price: 2400, ammoPrice: 140, ammoPack: 24 },
  rifle: { id: 'rifle', name: 'Carbine Rifle', slot: 5, damage: 26, rate: 8, clip: 30, range: 200, spread: 0.015, auto: true, price: 4200, ammoPrice: 200, ammoPack: 90 },
  launcher: { id: 'launcher', name: 'Rocket Launcher', slot: 6, damage: 300, rate: 0.6, clip: 1, range: 300, rocket: true, price: 12000, ammoPrice: 800, ammoPack: 3 },
};

const _r = { t: Infinity, nx: 0, ny: 0, nz: 0, obj: null };

export class Combat {
  constructor(game) {
    this.game = game;
    this.aiming = false; this.firing = false; this.cool = 0; this.reloadT = 0;
    this.clips = {};
    this.rockets = [];
    this.recoil = 0;
  }
  get armed() { return this.current && !this.current.melee; }
  get current() {
    const d = this.game.state.data;
    const w = WEAPONS[d.weapon] || WEAPONS.fist;
    if (!w.melee && this.clips[w.id] == null) this.clips[w.id] = Math.min(w.clip, d.weapons[w.id]?.ammo ?? 0);
    return { ...w, clip: this.clips[w.id] ?? 0 };
  }
  give(id, ammo = 0) {
    const d = this.game.state.data;
    if (!d.weapons[id]) d.weapons[id] = { ammo: 0 };
    d.weapons[id].ammo += ammo;
    if (this.clips[id] == null || this.clips[id] === 0) this.clips[id] = Math.min(WEAPONS[id].clip || 0, d.weapons[id].ammo);
  }
  select(id) {
    const d = this.game.state.data;
    if (!d.weapons[id]) return;
    d.weapon = id;
    this.game.audio?.sfx('equip');
  }
  cycle(dir) {
    const d = this.game.state.data;
    const owned = Object.values(WEAPONS).filter((w) => d.weapons[w.id] && (w.melee || d.weapons[w.id].ammo > 0 || this.clips[w.id] > 0)).sort((a, b) => a.slot - b.slot);
    const i = owned.findIndex((w) => w.id === d.weapon);
    this.select(owned[(i + dir + owned.length) % owned.length].id);
  }

  update(dt) {
    const g = this.game, I = g.input, p = g.player;
    const d = g.state.data;
    this.cool -= dt; this.recoil = Math.max(0, this.recoil - dt * 4);
    const blocked = g.ui?.blocking || p.dead || (g.started && !I.mouse.locked && !I.gamepad);
    // weapon switching
    for (let k = 1; k <= 6; k++) if (I.hit('Digit' + k)) { const w = Object.values(WEAPONS).find((w) => w.slot === k && d.weapons[w.id]); if (w) this.select(w.id); }
    if (I.wheel && !p.vehicle) this.cycle(Math.sign(I.wheel));
    const w = this.current;
    const inVeh = !!p.vehicle;
    this.aiming = !blocked && !p.swimming && (I.btn(2) || I.padVal(6) > 0.5) && !w.melee && !inVeh;
    const wantFire = !blocked && (I.btn(0) || I.padVal(7) > 0.5) && (!inVeh || (w.driveBy || w.id === 'pistol'));
    const trigger = !blocked && (I.click(0) || (I.padVal(7) > 0.5 && !this._padFired));
    this._padFired = I.padVal(7) > 0.5;
    this.firing = false;
    // reload
    if (g.cheats?.infAmmo && !w.melee && this.clips[w.id] <= 0) { d.weapons[w.id].ammo = Math.max(d.weapons[w.id].ammo, w.clip); this.clips[w.id] = w.clip; }
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.finishReload(w); return; }
    if (I.hit('KeyR') && !w.melee) this.startReload(w);
    if (inVeh && (p.vehicle.type === 'heli' || p.vehicle.type === 'plane')) return;
    if (w.melee) {
      if (trigger && !inVeh && this.cool <= 0 && !p.swimming) this.melee(w);
      return;
    }
    if ((w.auto ? wantFire : trigger) && this.cool <= 0 && (this.aiming || inVeh || I.btn(0))) {
      if (this.clips[w.id] <= 0) { if (d.weapons[w.id].ammo > 0) this.startReload(w); else { g.audio?.sfx('empty'); this.cool = 0.3; } return; }
      this.fire(w);
    }
  }

  startReload(w) {
    const d = this.game.state.data;
    if (w.melee || this.clips[w.id] >= w.clip || d.weapons[w.id].ammo <= this.clips[w.id]) return;
    this.reloadT = w.rocket ? 1.6 : 1.2; this.game.audio?.sfx('reload');
  }
  finishReload(w) {
    const d = this.game.state.data;
    this.clips[w.id] = Math.min(w.clip, d.weapons[w.id].ammo);
  }

  aimRay() {
    const cam = this.game.camera;
    const o = cam.position.clone();
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    return { o, dir };
  }

  fire(w) {
    const g = this.game, p = g.player, d = g.state.data;
    this.cool = 1 / w.rate; this.firing = true;
    if (!g.cheats?.infAmmo) { this.clips[w.id]--; d.weapons[w.id].ammo--; }
    this.recoil = Math.min(1, this.recoil + 0.25);
    const { o, dir } = this.aimRay();
    const muzzle = p.vehicle ? p.vehicle.local(0.9, 1.2, 0.4) : new THREE.Vector3(p.pos.x + Math.sin(p.heading) * 0.55 + Math.cos(p.heading) * -0.2, p.pos.y + 1.35, p.pos.z + Math.cos(p.heading) * 0.55 - Math.sin(p.heading) * -0.2);
    g.effects.muzzle(muzzle, dir);
    g.audio?.gun(w.id, muzzle);
    g.events.emit('gunshot', { pos: muzzle.clone(), shooter: p, weapon: w.id });
    if (w.rocket) { this.rockets.push({ pos: muzzle.clone(), vel: dir.clone().multiplyScalar(60), life: 5, owner: p }); return; }
    const pellets = w.pellets || 1;
    for (let k = 0; k < pellets; k++) {
      const s = (w.spread || 0) * (1 + this.recoil * 2) * (this.aiming ? 1 : 2.5);
      const dd = dir.clone().add(new THREE.Vector3((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2)).normalize();
      this.hitscan(o, dd, w.range, w.damage, p, muzzle);
    }
  }

  // Ray against world, vehicles and humans. Applies damage to the first thing hit.
  hitscan(o, dir, range, damage, shooter, muzzleFrom) {
    const g = this.game;
    let best = range, hit = null;
    g.world.collision.raycast(o.x, o.y, o.z, dir.x, dir.y, dir.z, range, _r);
    if (_r.t < best) { best = _r.t; hit = { kind: 'world' }; }
    // humans (capsule approximated by spheres)
    const targets = g.peds.nearby(o, range).concat(g.wanted?.officers || [], g.missions?.hostiles || []);
    if (shooter !== g.player && !g.player.dead) targets.push(g.player);
    for (const h of targets) {
      if (h === shooter || h.dead) continue;
      for (const hy of [0.5, 1.0, 1.5]) {
        const cx = h.pos.x - o.x, cy = h.pos.y + hy - o.y, cz = h.pos.z - o.z;
        const t = cx * dir.x + cy * dir.y + cz * dir.z;
        if (t < 0.3 || t > best) continue;
        const d2 = cx * cx + cy * cy + cz * cz - t * t;
        if (d2 < 0.36 * 0.36) { best = t; hit = { kind: 'human', h, head: hy > 1.4 }; break; }
      }
    }
    for (const v of g.vehicles.nearby(o, range)) {
      if (shooter?.vehicle === v || v === shooter) continue;
      const cx = v.pos.x - o.x, cy = v.pos.y + 0.8 - o.y, cz = v.pos.z - o.z;
      const t = cx * dir.x + cy * dir.y + cz * dir.z;
      if (t < 0.5 || t > best) continue;
      const d2 = cx * cx + cy * cy + cz * cz - t * t, rr = (v.spec.W || 2) * 0.6;
      if (d2 < rr * rr) {
        // refine against OBB-ish shape: sample along length
        best = t; hit = { kind: 'vehicle', v };
      }
    }
    const end = o.clone().addScaledVector(dir, best);
    g.effects.tracer(muzzleFrom || o, end);
    if (!hit) return null;
    if (hit.kind === 'world') g.effects.sparks(end, 5, [0.9, 0.8, 0.6]);
    else if (hit.kind === 'vehicle') { g.effects.sparks(end, 8); hit.v.applyDamage(damage * 0.6, g); g.audio?.sfx('ping', end); if (shooter === g.player) this.onPlayerHitVehicle(hit.v); }
    else if (hit.kind === 'human') {
      const h = hit.h, dmg = this.playerDamage(damage * (hit.head ? 2.5 : 1), shooter);
      g.effects.blood(end);
      if (h === g.player) g.player.damage(dmg * 0.55, shooter);
      else if (h.cop) g.wanted.hurtOfficer(h, dmg, shooter);
      else if (h.hostile) { if (shooter === g.player || shooter?.cop) g.missions.hurtHostile(h, dmg); }
      else g.peds.hurt(h, dmg, dir.clone().multiplyScalar(2), shooter);
      if (shooter === g.player) { g.hud.crosshair.classList.add('hit'); setTimeout(() => g.hud.crosshair.classList.remove('hit'), 120); }
      if (shooter === g.player && h.dead && !h.cop && !h.hostile) { g.state.data.stats.kills++; g.events.emit('crime', { type: 'murder', pos: h.pos.clone() }); }
    }
    return hit;
  }

  // damage dealt by the player, scaled by debug multipliers / one-shot
  playerDamage(dmg, shooter) {
    const c = this.game.cheats;
    if (shooter !== this.game.player || !c) return dmg;
    return c.oneShot ? 9999 : dmg * (c.damageMul || 1);
  }

  onPlayerHitVehicle(v) {
    if (v.tag === 'police') this.game.events.emit('crime', { type: 'shootCop', pos: v.pos.clone() });
  }

  melee(w) {
    const g = this.game, p = g.player;
    this.cool = 1 / w.rate; p.actionT = 1;
    g.audio?.sfx('swing');
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const targets = g.peds.nearby(p.pos, 3).concat(g.wanted?.officers || [], g.missions?.hostiles || []);
    for (const h of targets) {
      if (h.dead) continue;
      const dx = h.pos.x - p.pos.x, dz = h.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > w.range || (dx * fx + dz * fz) / (d || 1) < 0.5) continue;
      const imp = new THREE.Vector3(fx * 4, 0, fz * 4), dmg = this.playerDamage(w.damage, p);
      g.audio?.sfx('punch', h.pos);
      if (h.cop) g.wanted.hurtOfficer(h, dmg, p);
      else if (h.hostile) g.missions.hurtHostile(h, dmg);
      else g.peds.hurt(h, dmg, imp, p);
      if (g.cheats?.explosiveFists && w.id === 'fist') this.explode(h.pos.clone().setY(h.pos.y + 0.8), 5, 120, 'self-safe');
      g.events.emit('crime', { type: h.cop ? 'assaultCop' : 'assault', pos: h.pos.clone() });
      g.events.emit('playerAttack', { pos: p.pos.clone() });
      if (h.dead && !h.cop) g.state.data.stats.kills++;
      break;
    }
  }

  explode(pos, radius, damage, source) {
    const g = this.game;
    g.effects.explosion(pos, radius);
    g.audio?.sfx('explosion', pos);
    g.cameraRig.addShake(clamp(2 - pos.distanceTo(g.camera.position) / 60, 0, 2));
    g.events.emit('explosion', { pos: pos.clone(), radius });
    for (const v of g.vehicles.nearby(pos, radius * 1.5)) {
      const d = v.pos.distanceTo(pos), f = 1 - d / (radius * 1.5);
      if (f <= 0) continue;
      v.applyDamage(damage * f * 3, g);
      const dir = v.pos.clone().sub(pos).normalize();
      v.vel.addScaledVector(dir, 12 * f); v.vy += 8 * f; v.grounded = false;
      if (v.ai) v.ai.hit = true;
    }
    for (const h of g.peds.nearby(pos, radius)) { const f = 1 - h.pos.distanceTo(pos) / radius; g.peds.hurt(h, damage * f, h.pos.clone().sub(pos).normalize().multiplyScalar(10 * f), source); }
    for (const o of g.wanted?.officers || []) { const d = o.pos.distanceTo(pos); if (d < radius) g.wanted.hurtOfficer(o, damage * (1 - d / radius), source); }
    for (const o of g.missions?.hostiles || []) { const d = o.pos.distanceTo(pos); if (d < radius) g.missions.hurtHostile(o, damage * (1 - d / radius)); }
    const pd = g.player.pos.distanceTo(pos);
    if (pd < radius && source !== 'self-safe') g.player.damage(damage * (1 - pd / radius) * 0.6, 'explosion');
  }

  updateProjectiles(dt) {
    const g = this.game;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.life -= dt;
      const step = r.vel.clone().multiplyScalar(dt);
      const len = step.length(), dir = step.clone().normalize();
      g.world.collision.raycast(r.pos.x, r.pos.y, r.pos.z, dir.x, dir.y, dir.z, len, _r);
      let boom = _r.t < len;
      for (const v of g.vehicles.nearby(r.pos, 4)) if (v !== r.owner?.vehicle) boom = true;
      r.pos.add(step);
      g.effects.fire(r.pos, 0.3);
      if (r.pos.y < g.world.heightAt(r.pos.x, r.pos.z)) boom = true;
      if (boom || r.life <= 0) { this.explode(r.pos, 9, 260, r.owner); this.rockets.splice(i, 1); }
    }
  }
}
