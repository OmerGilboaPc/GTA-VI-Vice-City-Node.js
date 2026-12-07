// Side jobs: taxi fares, pizza delivery, vigilante pursuits, paramedic pickups and lifeguard rescues.
// Each job runs in levels; payouts grow with each completed level. J (or leaving the vehicle) ends a job.
import * as THREE from 'three';
import { formatMoney } from '../core/math.js';

const JOBS = {
  taxi: { name: 'Taxi', vehicle: 'taxi', color: 0xffd020 },
  delivery: { name: 'Pizza Delivery', vehicle: 'van', color: 0xff8030 },
  vigilante: { name: 'Vigilante', vehicle: 'police', color: 0x4a7aff },
  paramedic: { name: 'Paramedic', vehicle: 'ambulance', color: 0xff5050 },
  lifeguard: { name: 'Lifeguard', vehicle: 'jetski', color: 0x40e0d0 },
};
const _p = {};

export class Jobs {
  constructor(game) {
    this.game = game; this.active = null;
    // sitting in a job vehicle offers the job (J to start)
    game.events.on('enterVehicle', ({ vehicle }) => {
      const type = this.jobFor(vehicle);
      if (type && !this.active && !game.missions?.active && !game.races?.active) game.hud.showHelp(`Press <kbd>J</kbd> to start the <b>${JOBS[type].name}</b> job.`, 5);
    });
  }
  jobFor(v) { return v && Object.keys(JOBS).find((k) => k !== 'lifeguard' && JOBS[k].vehicle === v.model) || null; }
  get types() { return Object.keys(JOBS); }

  start(type, poi) {
    const g = this.game, P = g.player, J = JOBS[type];
    if (this.active) this.end(false);
    if (g.missions?.active) { g.hud.notify('Finish your current mission first.'); return; }
    let v = P.vehicle;
    if (!v || v.model !== J.vehicle) {
      // a job vehicle waiting nearby
      const base = poi || P.pos;
      let x = base.x + Math.sin(poi?.heading || 0) * 8, z = base.z + Math.cos(poi?.heading || 0) * 8, h = poi?.heading || 0;
      if (type === 'lifeguard') { x = poi?.wx ?? x; z = poi?.wz ?? z; }
      else { const nr = g.nav.nearest(x, z, 80, (r) => r.type !== 'service'); if (nr) { g.nav.lanePos(nr.r, 1, nr.s, nr.r.lanes - 1, _p); x = _p.x; z = _p.z; h = Math.atan2(_p.tx, _p.tz); } }
      v = g.vehicles.spawn(J.vehicle, x, z, h, { tag: 'player', persistent: true });
      v.persistent = true;
      P.teleport(x - Math.cos(h) * 2.5, z + Math.sin(h) * 2.5);
      P.enterVehicle(v);
    }
    this.active = { type, J, v, level: 0, stage: 'find', target: null, timer: 0, earned: 0, outT: 0 };
    g.hud.showBig(J.name.toUpperCase(), 'Press <kbd>J</kbd> to quit the job', 'job', 3);
    this.next();
  }

  end(success = true) {
    const g = this.game, a = this.active; if (!a) return;
    if (a.ped) { a.ped.gone = true; }
    if (a.suspect && !a.suspect.removed) { a.suspect.police = null; }
    g.markers.clear('job'); g.hud.missionBlip = null; g.hud.setObjective(null); g.hud.setTimer(null);
    g.hud.notify(`${a.J.name} finished. Levels: <b>${a.level}</b> · earned <b>${formatMoney(a.earned)}</b>`);
    const d = g.state.data.jobs; d[a.type] = Math.max(d[a.type] || 0, a.level);
    if (!success) g.audio.sfx('fail');
    this.active = null;
  }

  randomRoadPoint(cx, cz, minD, maxD, onlyLand = true) {
    const nav = this.game.nav;
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2, d = minD + Math.random() * (maxD - minD);
      const nr = nav.nearest(cx + Math.cos(a) * d, cz + Math.sin(a) * d, 80, (r) => r.type !== 'service' && r.type !== 'highway' && !r.bridge);
      if (!nr) continue;
      nav.lanePos(nr.r, 1, nr.s, nr.r.lanes - 1, _p);
      // curbside point beside the lane
      const x = _p.x + _p.tz * 2.4, z = _p.z - _p.tx * 2.4;
      const D = Math.hypot(x - cx, z - cz);
      if (D < minD * 0.7 || D > maxD * 1.3) continue;
      if (onlyLand && this.game.world.heightAt(x, z) < 0.3) continue;
      return { x, z, y: Math.max(0, this.game.world.heightAt(x, z)), road: nr.r };
    }
    return null;
  }
  seaPoint(cx, cz, minD, maxD) {
    const w = this.game.world;
    for (let i = 0; i < 80; i++) {
      const a = Math.random() * Math.PI * 2, d = minD + Math.random() * (maxD - minD), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (w.heightAt(x, z) < -2) return { x, z, y: 0 };
    }
    return { x: cx + 100, z: cz, y: 0 };
  }

  setTarget(t, label, timer, color) {
    const g = this.game, a = this.active;
    a.target = t; a.timer = timer;
    g.hud.missionBlip = { x: t.x, z: t.z, gps: true, label };
    g.hud.updateRoute(true);
    g.markers.set('job', t.x, t.y, t.z, { color: color ?? a.J.color, r: a.type === 'lifeguard' ? 5 : 3, h: 2.5 });
  }

  next() {
    const g = this.game, a = this.active, P = g.player, pos = a.v.pos;
    a.level++;
    const L = a.level;
    switch (a.type) {
      case 'taxi': {
        const t = this.randomRoadPoint(pos.x, pos.z, 120, 450);
        if (!t) return this.end(false);
        const ped = g.peds.spawnAt(t.x, t.z, {}); ped.state = 'fare'; ped.anim = 'wave'; ped.keep = true; ped.heading = Math.atan2(pos.x - t.x, pos.z - t.z);
        a.ped = ped; a.stage = 'pickup';
        this.setTarget(t, 'Fare', 60 + L * 3);
        g.hud.setObjective(`Pick up the <b>fare</b> waving at the curb.`);
        break;
      }
      case 'delivery': {
        a.stage = 'drop'; a.left = a.left ?? 3;
        const t = this.randomRoadPoint(pos.x, pos.z, 200, 650);
        if (!t) return this.end(false);
        this.setTarget(t, 'Delivery', 45 + Math.hypot(t.x - pos.x, t.z - pos.z) / 9);
        g.hud.setObjective(`Deliver the <b>pizza</b> while it's hot. (${a.left} left in the van)`);
        break;
      }
      case 'vigilante': {
        const t = this.randomRoadPoint(pos.x, pos.z, 180, 380);
        if (!t) return this.end(false);
        // a criminal driving fast through the streets (traffic AI with a heavy foot)
        const nr = g.nav.nearest(t.x, t.z, 60);
        const sus = g.vehicles.spawn(['muscle', 'sports', 'suv', 'sedan'][L % 4], t.x, t.z, 0, { tag: 'suspect' });
        if (nr) { sus.ai = { road: nr.r, dir: 1, d: nr.s, lane: 0, speed: 10, aggr: 1.7, junction: null, waitT: 0, honkT: 0, physics: false, hit: false, calmT: 0, rng: Math.random, suspect: true }; sus.engineOn = true; g.traffic.cars.push(sus); }
        sus.health = 1000; sus.isSuspect = true;
        a.suspect = sus; a.stage = 'chase'; a.timer = 120 + L * 10;
        g.hud.setObjective('Stop the <b>suspect vehicle</b> — wreck it.');
        break;
      }
      case 'paramedic': {
        const t = this.randomRoadPoint(pos.x, pos.z, 150, 500);
        if (!t) return this.end(false);
        const ped = g.peds.spawnAt(t.x, t.z, {}); ped.state = 'beachLie'; ped.anim = 'lie'; ped.keep = true; ped.health = 40;
        a.ped = ped; a.stage = 'pickup';
        this.setTarget(t, 'Patient', 70 + L * 2, 0xff5050);
        g.hud.setObjective('Reach the <b>injured person</b>.');
        break;
      }
      case 'lifeguard': {
        const t = this.seaPoint(pos.x, pos.z, 120, 380);
        a.stage = 'pickup';
        this.setTarget(t, 'Swimmer', 60 + L * 2, 0xff5050);
        g.hud.setObjective('A swimmer is in trouble! Reach them on the <b>jet ski</b>.');
        break;
      }
    }
  }

  pay(base) {
    const g = this.game, a = this.active;
    const amt = Math.round((base + a.level * 25 + Math.max(0, a.timer) * 2) / 5) * 5;
    a.earned += amt; g.state.addMoney(amt); g.audio.sfx('cash');
    g.hud.notify(`${a.J.name} level ${a.level}: <b>+${formatMoney(amt)}</b>`);
    if (a.level % 5 === 0) { const bonus = a.level * 100; g.state.addMoney(bonus); a.earned += bonus; g.hud.showBig(`LEVEL ${a.level} COMPLETE`, `Bonus ${formatMoney(bonus)}`, 'pass', 3); g.audio.sfx('pass'); }
  }

  update(dt) {
    const g = this.game, P = g.player, I = g.input;
    const a = this.active;
    if (!a) {
      const type = this.jobFor(P.vehicle);
      if (type && I.hit('KeyJ') && !g.missions?.active && !g.races?.active) this.start(type, null);
      return;
    }
    if (I.hit('KeyJ') && !g.ui.blocking) return this.end(true);
    // leaving the job vehicle for too long ends it
    if (P.vehicle !== a.v) { a.outT += dt; g.hud.setObjective(`Get back in your <b>${a.v.spec.name}</b>.`); if (a.outT > 25 || a.v.destroyed) return this.end(false); return; }
    a.outT = 0;
    a.timer -= dt;
    g.hud.setTimer(a.timer > 0 ? `${Math.ceil(a.timer)}s` : '0s');
    if (a.timer <= 0) { g.hud.showBig('TIME\'S UP', '', 'fail', 2.5); return this.end(false); }
    const v = a.v, t = a.target;
    const dist = t ? Math.hypot(v.pos.x - t.x, v.pos.z - t.z) : Infinity;
    const stopped = v.speed < 2.5;
    switch (a.type) {
      case 'taxi':
        if (a.stage === 'pickup' && dist < 9 && stopped) {
          a.ped.gone = true; a.ped = null; a.stage = 'ride';
          g.audio.sfx('door');
          const d = this.randomRoadPoint(v.pos.x, v.pos.z, 400, 1300);
          if (!d) return this.end(false);
          a.fare = Math.hypot(d.x - v.pos.x, d.z - v.pos.z);
          this.setTarget(d, 'Destination', 25 + a.fare / 12);
          g.hud.showSubtitle(['<b>Fare:</b> Take me there, and step on it!', '<b>Fare:</b> I\'m late for the party, go go go!', '<b>Fare:</b> Nice ride. Downtown, please.', '<b>Fare:</b> Just follow the GPS, my friend.'][a.level % 4]);
          g.hud.setObjective('Drive the fare to their <b>destination</b>.');
        } else if (a.stage === 'ride' && dist < 9 && stopped) { this.pay(30 + a.fare * 0.12); this.next(); }
        break;
      case 'delivery':
        if (dist < 9 && stopped) {
          a.left--; this.pay(25 + a.level * 5);
          if (a.left <= 0) { a.left = 3; g.hud.notify('Out of pizzas — new batch loaded.'); }
          this.next();
        }
        break;
      case 'vigilante': {
        const s = a.suspect;
        if (s.removed) return this.next();
        g.hud.missionBlip = { x: s.pos.x, z: s.pos.z, gps: false, label: 'Suspect' };
        g.markers.set('job', s.pos.x, s.pos.y + 2.5, s.pos.z, { kind: 'diamond', color: 0xff3030, scale: 1.5 });
        const sd = Math.hypot(s.pos.x - v.pos.x, s.pos.z - v.pos.z);
        if (sd < 90 && s.ai) s.ai.aggr = 2.4; // panic: floor it, run the lights
        if (s.health < 550 || s.destroyed) { this.pay(150 + a.level * 40); s.isSuspect = false; if (!s.destroyed && s.ai) { s.ai.physics = true; s.ctrl.throttle = 0; s.ctrl.brake = 1; } this.next(); }
        else if (sd > 700) { g.hud.notify('The suspect got away.'); s.isSuspect = false; this.next(); }
        break;
      }
      case 'paramedic':
        if (a.stage === 'pickup' && dist < 9 && stopped) {
          a.ped.gone = true; a.ped = null; a.stage = 'hospital';
          let best = null, bd = Infinity;
          for (const q of g.world.P.pois) if (q.type === 'hospital') { const d = Math.hypot(q.x - v.pos.x, q.z - v.pos.z); if (d < bd) { bd = d; best = q; } }
          const nr = g.nav.nearest(best.x, best.z, 80); let hx = best.x, hz = best.z;
          if (nr) { g.nav.lanePos(nr.r, 1, nr.s, nr.r.lanes - 1, _p); hx = _p.x; hz = _p.z; }
          this.setTarget({ x: hx, z: hz, y: best.y }, 'Hospital', 30 + bd / 14, 0xff5050);
          g.hud.setObjective('Rush the patient to the <b>hospital</b>. Drive smooth!');
          a.hp = 100; v.dmgAccum = 0;
        } else if (a.stage === 'hospital') {
          if (v.dmgAccum > 0) { a.hp -= v.dmgAccum * 0.15; v.dmgAccum = 0; }
          if (a.hp <= 0) { g.hud.showBig('PATIENT DIED', '', 'fail', 2.5); return this.end(false); }
          if (dist < 10 && stopped) { this.pay(80 + a.level * 30); this.next(); }
        }
        break;
      case 'lifeguard':
        if (a.stage === 'pickup') {
          if (Math.random() < 0.3) g.effects.splash(new THREE.Vector3(t.x, 0, t.z), 2);
          if (dist < 6) {
            a.stage = 'return'; g.audio.sfx('splash', v.pos);
            const home = this.seaPoint(v.pos.x, v.pos.z, 0, 1); let best = null, bd = Infinity;
            for (const q of g.world.P.pois) if (q.type === 'beachRental' || q.type === 'pier' || q.type === 'marina') { const d = Math.hypot(q.wx - v.pos.x, q.wz - v.pos.z); if (d < bd) { bd = d; best = q; } }
            this.setTarget(best ? { x: best.wx, z: best.wz, y: 0 } : home, 'Shore', 30 + bd / 10, 0x40e0d0);
            g.hud.setObjective('Bring the swimmer back to <b>shore</b>.');
          }
        } else if (dist < 12) { this.pay(70 + a.level * 30); this.next(); }
        break;
    }
  }
}
