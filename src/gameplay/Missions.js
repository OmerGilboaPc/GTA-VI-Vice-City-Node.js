// Story missions: an original six-part heist chain built from reusable step primitives
// (dialogue, go-to, get-in-vehicle, collect, shoot-out, chase, wanted escape, timed holds).
import * as THREE from 'three';
import { Ped } from '../ai/Peds.js';
import { stepGait } from '../actors/Humans.js';
import { NAMES } from '../config/names.js';
import { clamp, dampAngle, formatMoney } from '../core/math.js';

const _s = { y: 0, deck: false, water: false, terrain: 0 };
const _p = {};
const GANG = [0x2a8a3a, 0x1a1a1a, 0x8a1a1a];
const ME = NAMES.protagonist.split(' ')[0];

export class Missions {
  constructor(game) {
    this.game = game;
    this.active = null; this.hostiles = []; this.blockingPrompt = false;
    this.list = this.define();
  }

  // ---------- locations ----------
  poi(type, name) { return this.game.world.P.pois.find((p) => p.type === type && (!name || p.name === name)) || this.game.world.P.pois.find((p) => p.type === type); }
  curb(x, z) {
    const nav = this.game.nav, nr = nav.nearest(x, z, 150, (r) => r.type !== 'service' && r.type !== 'highway' && !r.bridge);
    if (!nr) return { x, z, h: 0, y: Math.max(0, this.game.world.heightAt(x, z)) };
    nav.lanePos(nr.r, 1, nr.s, nr.r.lanes - 1, _p);
    return { x: _p.x, z: _p.z, h: Math.atan2(_p.tx, _p.tz), y: Math.max(0, this.game.world.heightAt(_p.x, _p.z)), sx: _p.x + _p.tz * 3, sz: _p.z - _p.tx * 3 };
  }

  define() {
    const P = (t, n) => this.poi(t, n);
    const apt = P('property', 'Calle Sol Apartment'), customs = P('customs'), marina = P('marina', 'Bayside Marina'), grove = P('marina', 'Grove Harbour');
    const guns = P('guns'), yc = P('marina', 'North Shore Yacht Club'), keysM = P('marina', 'Marlin Key Marina');
    const aptC = this.curb(apt.x, apt.z), carLot = this.curb(-200, -900), custC = this.curb(customs.x, customs.z);
    const ware = this.curb(-1350, -2900), bank = this.curb(180, -160), yard = this.curb(-1500, -3400);
    return [
      {
        id: 'welcome', title: 'Welcome Back', giver: 'Mari', x: 2010, z: -40, reward: 1000,
        brief: `Fresh out after five years, ${ME} is back in Port Solara. Mari Vega — old friend, sharper than anyone — is waiting on Ocean Drive.`,
        steps: [
          { t: 'talk', lines: [['Mari', `Look who finally got out. Five years, ${ME}.`], [ME, 'Felt like fifty. Nice ride you left me.'], ['Mari', 'It\'s a loan. Follow me to Calle Sol — I got you a place.']] },
          { t: 'goto', x: aptC.x, z: aptC.z, r: 7, text: 'Drive to your new <b>apartment</b> in Calle Sol.', veh: true },
          { t: 'talk', lines: [['Mari', 'Home sweet home. Not much, but the cops don\'t know it.'], ['Mari', 'Rest, save, lay low here. Tomorrow we talk business.']] },
          { t: 'fn', fn: (g) => { if (!g.state.data.properties.includes(apt.id)) g.state.data.properties.push(apt.id); g.activities.refreshBlips(); } },
        ],
      },
      {
        id: 'wheels', title: 'Hot Wheels', giver: 'Mari', x: aptC.sx, z: aptC.sz, reward: 3000,
        brief: 'A collector wants a very specific supercar. It\'s sitting outside a Downtown office tower. Grab it, bring it to the garage. Keep the paint clean.',
        steps: [
          { t: 'talk', lines: [['Mari', 'A buyer wants a Stratos X. Pearl white. There\'s one parked Downtown.'], ['Mari', 'Deliver it to Tidal Customs. Scratch it and the price drops.']] },
          { t: 'spawn', id: 'car', model: 'super', x: carLot.x, z: carLot.z, h: carLot.h, color: 0xf2f2ee },
          { t: 'enter', id: 'car', text: 'Steal the <b>Stratos X</b> Downtown.' },
          { t: 'fn', fn: (g) => { g.wanted.setLevel(1); g.hud.notify('The alarm went off!'); } },
          { t: 'goto', x: custC.x, z: custC.z, r: 8, text: 'Lose the cops and deliver the car to <b>Tidal Customs</b>.', veh: 'car', noWanted: true },
          { t: 'fn', fn: (g, m) => { const v = m.vars.car; const bonus = Math.round((1 - v.damage) * 2000); g.state.addMoney(bonus); g.hud.notify(`Condition bonus: <b>${formatMoney(bonus)}</b>`); v.persistent = false; g.player.exitVehicle(); } },
          { t: 'talk', lines: [['Mari', 'Clean work. The buyer\'s happy. My uncle Teo wants to meet you.']] },
        ],
      },
      {
        id: 'teo', title: 'Uncle Teo\'s Run', giver: 'Teo', x: marina.x, z: marina.z, reward: 6000,
        brief: 'Teo runs "fishing charters." Somebody dumped his cargo in the bay when the coast guard showed up. Fish it out before they come back.',
        steps: [
          { t: 'talk', lines: [['Teo', 'So you\'re Mari\'s friend. You can drive a boat?'], [ME, 'I can drive anything.'], ['Teo', 'Three packages, floating in the bay. Bring them to Grove Harbour. Fast.']] },
          { t: 'spawn', id: 'boat', model: 'speedboat', x: marina.wx, z: marina.wz, h: marina.heading, color: 0xff3fa4 },
          { t: 'enter', id: 'boat', text: 'Get in Teo\'s <b>speedboat</b>.' },
          { t: 'collect', pts: [[1150, -1100], [1000, -300], [1180, 350]], text: 'Collect the floating <b>packages</b>.', time: 210 },
          { t: 'fn', fn: (g) => { g.wanted.setLevel(2); g.hud.showSubtitle('<b>Teo (radio):</b> Coast guard! Lose them, then come to Grove Harbour!'); } },
          { t: 'goto', x: grove.wx, z: grove.wz, r: 14, text: 'Lose the police and bring the cargo to <b>Grove Harbour</b>.', veh: 'boat', noWanted: true },
          { t: 'talk', lines: [['Teo', 'Ha! You\'re crazy. I like you. Mari says you two are planning something big.']] },
        ],
      },
      {
        id: 'ledger', title: 'Bad Company', giver: 'Mari', x: aptC.sx, z: aptC.sz, reward: 8000,
        brief: 'The Ironworks crew keeps a ledger of every bribed cop in the city. With it, nobody touches us. Without it, they own us. Go get it.',
        steps: [
          { t: 'talk', lines: [['Mari', 'The Ironworks crew has a ledger. Names, payoffs, everything.'], ['Mari', 'They\'re holed up in a warehouse up north. Here — you\'ll need this.']] },
          { t: 'fn', fn: (g) => { g.combat.give('pistol', 60); g.combat.give('smg', 120); g.combat.select('smg'); g.hud.notify('Received a <b>Pistol</b> and a <b>Micro SMG</b>.'); } },
          { t: 'goto', x: ware.x, z: ware.z, r: 25, text: 'Go to the <b>Ironworks warehouse</b>.' },
          { t: 'fight', x: ware.sx, z: ware.sz, n: 7, text: 'Take out the <b>Ironworks crew</b>.' },
          { t: 'collect', pts: [[ware.sx, ware.sz]], text: 'Grab the <b>ledger</b>.', foot: true },
          { t: 'fn', fn: (g) => g.wanted.setLevel(2) },
          { t: 'escape', text: 'Lose the <b>cops</b>.' },
          { t: 'talk', lines: [['Mari', 'Got it? Good. Now we own half the department.'], ['Mari', 'Rocco Lindqvist wants a word. He runs the yacht club... and the bank\'s security contract.']] },
        ],
      },
      {
        id: 'rocco', title: 'Yacht Rock', giver: 'Rocco', x: yc.x, z: yc.z, reward: 12000,
        brief: 'Rocco Lindqvist, yacht-club royalty, has the vault schedule for Coral Bank. He wants a favor first: someone is selling his secrets.',
        steps: [
          { t: 'talk', lines: [['Rocco', 'Dax Moreno. The man with the ledger. Champagne?'], ['Rocco', 'Someone in my club talks to the feds. He just left in a hurry.'], ['Rocco', 'Make sure he never reaches the courthouse. Then we discuss the bank.']] },
          { t: 'chase', model: 'sedan', from: [yc.x, yc.z], text: 'Stop the <b>informant</b> before he gets away.', time: 150 },
          { t: 'talk', lines: [['Rocco', 'Splendid. The vault opens for a cash transfer every Friday night.'], ['Rocco', 'Mari has the details. Don\'t disappoint me.']] },
        ],
      },
      {
        id: 'heist', title: 'Paradise Lost', giver: 'Mari', x: aptC.sx, z: aptC.sz, reward: 150000,
        brief: 'Coral Bank. Friday night. Mari on comms, Teo waiting with the boat. One shot at paradise.',
        steps: [
          { t: 'talk', lines: [['Mari', 'This is it. Van\'s outside. Drill\'s in the back.'], ['Mari', 'Get in, hold the vault ninety seconds, get out. Teo waits at Bayside Marina.']] },
          { t: 'spawn', id: 'van', model: 'van', x: aptC.x, z: aptC.z, h: aptC.h, color: 0x202428 },
          { t: 'fn', fn: (g) => { g.combat.give('rifle', 240); g.combat.select('rifle'); g.player.armor = 100; } },
          { t: 'enter', id: 'van', text: 'Get in the <b>van</b>.' },
          { t: 'goto', x: bank.x, z: bank.z, r: 10, text: 'Drive to <b>Coral Bank</b> Downtown.', veh: 'van' },
          { t: 'fight', x: bank.sx, z: bank.sz, n: 5, text: 'Neutralize the <b>security guards</b>.', guards: true },
          { t: 'hold', x: bank.sx, z: bank.sz, r: 7, time: 60, text: 'Hold the vault while the <b>drill</b> works.', waves: true },
          { t: 'fn', fn: (g) => { g.wanted.setLevel(4); g.hud.showSubtitle('<b>Mari:</b> We\'re in! Every cop in Solara is coming. GO!'); } },
          { t: 'goto', x: marina.x, z: marina.z, r: 10, text: 'Escape to <b>Bayside Marina</b>.' },
          { t: 'spawn', id: 'boat', model: 'speedboat', x: marina.wx, z: marina.wz, h: marina.heading, color: 0x18d0c0 },
          { t: 'enter', id: 'boat', text: 'Get in <b>Teo\'s boat</b>.' },
          { t: 'goto', x: keysM.wx, z: keysM.wz, r: 20, text: 'Run for <b>The Keys</b>.', veh: 'boat' },
          { t: 'escape', text: 'Lose the <b>police</b>.' },
          { t: 'talk', lines: [['Teo', 'Never seen so much money on one boat.'], ['Mari', 'Welcome to paradise, Dax.'], [ME, 'Paradise is what you take.']] },
        ],
      },
    ];
  }

  get next() { const d = this.game.state.data.missions.done; return this.list.find((m) => !d.includes(m.id)); }
  blips() { const m = this.next; return m && !this.active ? [{ x: m.x, z: m.z, type: 'mission', label: m.title }] : []; }
  briefHTML() {
    const d = this.game.state.data.missions.done, m = this.active?.m || this.next;
    return `${m ? `<p><b>${this.active ? 'Current' : 'Next'}: ${m.title}</b> (${m.giver})</p><p>${m.brief}</p>` : '<p>The story is complete. Port Solara is yours.</p>'}
      <p class="muted">Completed: ${d.length}/${this.list.length}${d.length ? ' — ' + this.list.filter((x) => d.includes(x.id)).map((x) => x.title).join(', ') : ''}</p>`;
  }

  start(m) {
    const g = this.game;
    if (g.jobs.active) g.jobs.end(false);
    if (g.races.active) return;
    this.active = { m, i: -1, vars: {}, t: 0 };
    g.state.data.missions.current = m.id;
    g.hud.showBig(m.title.toUpperCase(), '', 'mission', 3);
    g.markers.remove('mstart');
    this.advance();
  }

  advance() {
    const g = this.game, a = this.active;
    a.i++; a.t = 0; a.st = {};
    g.markers.clear('mis'); g.hud.missionBlip = null; g.hud.setTimer(null);
    const s = a.m.steps[a.i];
    if (!s) return this.pass();
    switch (s.t) {
      case 'talk': a.st.line = -1; a.st.lt = 0; g.hud.setObjective(null); break;
      case 'goto': g.hud.setObjective(s.text); g.hud.missionBlip = { x: s.x, z: s.z, gps: true, label: 'Destination' }; g.hud.updateRoute(true); g.markers.set('mis', s.x, Math.max(0, g.world.heightAt(s.x, s.z)), s.z, { r: s.r * 0.6, h: 3 }); break;
      case 'spawn': {
        const v = g.vehicles.spawn(s.model, s.x, s.z, s.h, { tag: 'mission', persistent: true, color: s.color });
        v.persistent = true; a.vars[s.id] = v; return this.advance();
      }
      case 'enter': g.hud.setObjective(s.text); break;
      case 'fn': s.fn(g, a); return this.active && this.advance();
      case 'collect': a.st.left = s.pts.map((p) => ({ x: p[0], z: p[1] })); a.st.timer = s.time; g.hud.setObjective(s.text); break;
      case 'fight': this.spawnHostiles(s.x, s.z, s.n, s.guards); g.hud.setObjective(s.text); break;
      case 'hold': a.st.timer = s.time; a.st.wave = 6; g.hud.setObjective(s.text); g.markers.set('mis', s.x, Math.max(0, g.world.heightAt(s.x, s.z)), s.z, { r: s.r, h: 1.5, color: 0xff4060 }); break;
      case 'chase': {
        const c = this.curb(s.from[0] + 60, s.from[1] + 60);
        const v = g.vehicles.spawn(s.model, c.x, c.z, c.h, { tag: 'suspect', persistent: true, color: 0x7a7a80 });
        const nr = g.nav.nearest(c.x, c.z, 60);
        if (nr) { v.ai = { road: nr.r, dir: 1, d: nr.s, lane: 0, speed: 12, aggr: 2.1, junction: null, waitT: 0, honkT: 0, physics: false, hit: false, calmT: 0, rng: Math.random, suspect: true }; v.engineOn = true; g.traffic.cars.push(v); }
        a.vars.target = v; a.st.timer = s.time; g.hud.setObjective(s.text);
        break;
      }
      case 'escape': g.hud.setObjective(s.text); break;
    }
  }

  // ---------- debug / testing ----------
  // a short label for each step (debug menu)
  stepLabel(s, i) {
    const t = s.t, txt = (s.text || '').replace(/<[^>]+>/g, '');
    if (t === 'talk') return `${i}: talk — ${s.lines[0][0]}`;
    if (t === 'spawn') return `${i}: spawn ${s.model}`;
    if (t === 'fn') return `${i}: script`;
    return `${i}: ${t}${txt ? ' — ' + txt.slice(0, 38) : ''}`;
  }
  // Start mission m (if needed) and jump to step k. Skipped steps that set things up are replayed:
  // vehicles are spawned, scripted steps (weapons, wanted level) run and "get in" steps seat the
  // player, so the target step works exactly as if it had been reached by playing.
  jumpTo(m, k) {
    const g = this.game;
    if (g.races.active) g.races.end(null, false);
    k = Math.max(0, Math.min(k, m.steps.length - 1));
    // restart the mission when it is not running or the target step is behind the current one
    if (!this.active || this.active.m !== m || k <= this.active.i) {
      if (this.active) { this.cleanup(); this.active = null; }
      this.start(m);
    }
    const a = this.active;
    if (!a || k <= a.i) return; // already there (step 0 or steps that run instantly)
    for (let i = a.i + 1; i < k; i++) {
      const s = m.steps[i];
      if (s.t === 'spawn' && !a.vars[s.id]) { const v = g.vehicles.spawn(s.model, s.x, s.z, s.h, { tag: 'mission', persistent: true, color: s.color }); v.persistent = true; a.vars[s.id] = v; }
      else if (s.t === 'fn') s.fn(g, a);
      else if (s.t === 'enter') { const v = a.vars[s.id]; if (v && g.player.vehicle !== v) { g.player.teleport(v.pos.x + 3, v.pos.z); g.player.enterVehicle(v); } }
      else if (s.t === 'goto' || s.t === 'collect') { const x = s.x ?? s.pts?.[s.pts.length - 1]?.[0], z = s.z ?? s.pts?.[s.pts.length - 1]?.[1]; if (x != null) this.moveTo(x, z); }
    }
    const t = m.steps[k];
    if (['fight', 'hold'].includes(t.t)) this.moveTo(t.x + 12, t.z + 12);
    if (!this.active) return;
    a.i = k - 1;
    this.advance();
  }
  // move the player (and their vehicle) next to a point
  moveTo(x, z) {
    const g = this.game, v = g.player.vehicle;
    if (v) { const y = v.type === 'boat' ? 0 : Math.max(0, g.world.heightAt(x, z)) + 0.8; v.pos.set(x, y, z); v.vel.set(0, 0, 0); v.vy = 0; }
    else g.player.teleport(x, z);
    g.chunks._queue = [];
  }

  fail(reason) {
    const g = this.game, a = this.active; if (!a) return;
    g.hud.showBig('MISSION FAILED', reason, 'fail', 4); g.audio.sfx('fail');
    this.cleanup(); this.active = null; g.state.data.missions.current = null;
    g.activities.refreshBlips();
  }
  pass() {
    const g = this.game, a = this.active, m = a.m;
    g.state.addMoney(m.reward);
    g.state.data.missions.done.push(m.id); g.state.data.missions.current = null;
    g.hud.showBig('MISSION PASSED', `${m.title} · ${formatMoney(m.reward)}`, 'pass', 5); g.audio.sfx('pass');
    this.cleanup(); this.active = null;
    g.activities.refreshBlips();
    g.state.save(g);
    if (!this.next) setTimeout(() => g.hud.showBig('THE END?', `${NAMES.city} is yours. Keep playing — jobs, races, properties and secrets await.`, 'pass', 7), 5500);
  }
  cleanup() {
    const g = this.game, a = this.active;
    g.markers.clear('mis'); g.hud.missionBlip = null; g.hud.setObjective(null); g.hud.setTimer(null);
    for (const h of this.hostiles) h.gone = true;
    this.hostiles = [];
    for (const v of Object.values(a.vars)) if (v?.isVehicle !== false && v.persistent !== undefined && v !== g.player.vehicle) v.persistent = false;
  }

  spawnHostiles(x, z, n, guards) {
    const g = this.game;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, r = 6 + Math.random() * 10;
      const hx = x + Math.cos(a) * r, hz = z + Math.sin(a) * r;
      const s = g.world.collision.surface(hx, hz, 200, 400, _s);
      const col = guards ? 0x3a3a48 : GANG[i % GANG.length];
      const h = new Ped(hx, s.y, hz, { skin: [0xc68e6a, 0x8d5a3b, 0xe8c09a, 0x5a3825][i % 4], hair: 0x111111, shirt: col, sleeve: col, pants: 0x1a1a22, legs: 0x1a1a22, shoes: 0x0a0a0a, prop: 0x111111, height: 1, build: 1.1, bald: i % 3 === 0 });
      h.hostile = true; h.health = guards ? 90 : 70; h.shootT = 1 + Math.random() * 2; h.armed = true;
      this.hostiles.push(h);
    }
  }
  hurtHostile(h, dmg) {
    if (h.dead) return;
    h.health -= dmg; h.alert = true;
    if (h.health <= 0) { h.dead = true; h.deadT = 0; h.anim = 'dead'; this.game.state.data.stats.kills++; }
  }
  updateHostiles(dt) {
    const g = this.game, P = g.player, tgt = P.vehicle ? P.vehicle.pos : P.pos;
    for (const h of this.hostiles) {
      if (h.dead) { h.deadT += dt; h.anim = 'dead'; continue; }
      const dx = tgt.x - h.pos.x, dz = tgt.z - h.pos.z, d = Math.hypot(dx, dz);
      if (d < 60) h.alert = true;
      if (!h.alert) { h.anim = 'idle'; continue; }
      h.heading = dampAngle(h.heading, Math.atan2(dx, dz), 8, dt);
      h.shootT -= dt;
      const see = d < 55 && g.wanted.canSee(h.pos, tgt, 55, 1.5);
      if (see) {
        h.anim = h.shootT < 0.15 ? 'shoot' : 'aim'; h.speed = 0;
        if (h.shootT <= 0) { h.shootT = 0.7 + Math.random() * 0.9; const mz = h.pos.clone().add(new THREE.Vector3(Math.sin(h.heading) * 0.6, 1.35, Math.cos(h.heading) * 0.6)); g.wanted.copShoot(mz, tgt, 0.05 + d * 0.002, 6, h); }
      } else if (d > 3) g.wanted.walk(h, 4.2, dt);
      const s = g.world.collision.surface(h.pos.x, h.pos.z, h.pos.y + 1.5, 4, _s); h.pos.y = s.y;
    }
  }

  // ---------- per-frame ----------
  update(dt) {
    const g = this.game, P = g.player, I = g.input;
    this.updateHostiles(dt);
    if (!this.active) {
      const m = this.next;
      if (!m || g.races.active) return;
      const c = g.cameraRig.focus;
      if (Math.hypot(m.x - c.x, m.z - c.z) < 200) g.markers.set('mstart', m.x, Math.max(0, g.world.heightAt(m.x, m.z)), m.z, { r: 1.6, h: 2.6, color: 0xffd23a }); else g.markers.remove('mstart');
      const pos = P.vehicle ? P.vehicle.pos : P.pos;
      if (!P.dead && Math.hypot(m.x - pos.x, m.z - pos.z) < (P.vehicle ? 5 : 2.2) && !g.ui.blocking) {
        g.hud.setPrompt(`<kbd>E</kbd> Start mission: <b>${m.title}</b> <small>${m.giver}</small>`);
        if (I.hit('KeyE')) this.start(m);
      }
      return;
    }
    const a = this.active, s = a.m.steps[a.i];
    a.t += dt;
    if (P.dead) return this.fail('You died.');
    if (g.wanted.busted) return this.fail('You got busted.');
    for (const [k, v] of Object.entries(a.vars)) if (v?.destroyed && ['car', 'van', 'boat'].includes(k) && a.i < a.m.steps.length) return this.fail('The vehicle was destroyed.');
    const pos = P.vehicle ? P.vehicle.pos : P.pos;
    switch (s.t) {
      case 'talk': {
        a.st.lt -= dt;
        if (a.st.lt <= 0 || I.hit('Space') && a.st.line >= 0 && !P.vehicle) {
          a.st.line++;
          const L = s.lines[a.st.line];
          if (!L) return this.advance();
          const dur = 1.6 + L[1].length * 0.045;
          g.hud.showSubtitle(`<b>${L[0]}:</b> ${L[1]}`, dur); a.st.lt = dur;
          g.audio.blip(L[0] === ME ? 520 : 760, 0.04, 0.05, 'triangle');
        }
        break;
      }
      case 'goto': {
        if (s.veh === true && !P.vehicle) g.hud.setObjective(s.text + ' <small>(in a vehicle)</small>');
        const need = typeof s.veh === 'string' ? a.vars[s.veh] : null;
        if (need && P.vehicle !== need) { g.hud.setObjective(`Get back in the <b>${need.spec.name}</b>.`); g.hud.missionBlip = { x: need.pos.x, z: need.pos.z, gps: true, label: need.spec.name }; break; }
        if (need || s.veh === true) { g.hud.setObjective(s.text); g.hud.missionBlip = { x: s.x, z: s.z, gps: true, label: 'Destination' }; }
        if (s.noWanted && g.wanted.level > 0) { g.hud.setObjective(`Lose your <b>wanted level</b> first. ${g.wanted.searching ? '(they lost sight of you)' : ''}`); break; }
        if (Math.hypot(pos.x - s.x, pos.z - s.z) < s.r && (!P.vehicle || P.vehicle.speed < 4)) return this.advance();
        break;
      }
      case 'enter': {
        const v = a.vars[s.id];
        g.hud.missionBlip = { x: v.pos.x, z: v.pos.z, gps: true, label: v.spec.name };
        g.markers.set('mis', v.pos.x, v.pos.y + (v.spec.H || 1.5) + 1.2, v.pos.z, { kind: 'diamond', color: 0x40a0ff });
        if (P.vehicle === v) return this.advance();
        break;
      }
      case 'collect': {
        if (s.time) { a.st.timer -= dt; g.hud.setTimer(`${Math.ceil(a.st.timer)}s`); if (a.st.timer <= 0) return this.fail('Out of time.'); }
        let best = null, bd = Infinity;
        a.st.left.forEach((p, i) => { const d = Math.hypot(p.x - pos.x, p.z - pos.z); g.markers.set('mis' + i, p.x, Math.max(0, g.world.heightAt(p.x, p.z)) + (s.foot ? 0.6 : 0.8), p.z, { kind: 'diamond', color: 0x40ff90 }); if (d < bd) { bd = d; best = p; } });
        if (best) g.hud.missionBlip = { x: best.x, z: best.z, gps: !!s.foot, label: 'Pickup' };
        if (best && bd < (s.foot ? 2 : 7)) {
          a.st.left.splice(a.st.left.indexOf(best), 1); g.markers.clear('mis'); g.audio.sfx('pickup');
          g.hud.notify(`Picked up (${a.m.steps[a.i].pts.length - a.st.left.length}/${a.m.steps[a.i].pts.length})`);
          if (!a.st.left.length) return this.advance();
        }
        break;
      }
      case 'fight': {
        const alive = this.hostiles.filter((h) => !h.dead);
        alive.forEach((h, i) => g.markers.set('mis' + i, h.pos.x, h.pos.y + 2.4, h.pos.z, { kind: 'diamond', color: 0xff3030, scale: 0.5 }));
        for (let i = alive.length; i < 12; i++) g.markers.remove('mis' + i);
        if (alive[0]) g.hud.missionBlip = { x: alive[0].pos.x, z: alive[0].pos.z, gps: false, label: 'Enemy' };
        g.hud.setObjective(`${s.text} (${alive.length} left)`);
        if (!alive.length) return this.advance();
        break;
      }
      case 'hold': {
        const inside = Math.hypot(pos.x - s.x, pos.z - s.z) < s.r;
        if (inside) a.st.timer -= dt;
        g.hud.setTimer(`DRILL ${Math.max(0, Math.ceil(a.st.timer))}s`);
        g.hud.setObjective(inside ? s.text : 'Get back to the <b>vault</b>!');
        if (s.waves && a.st.timer < a.st.wave * 10 && a.st.wave > 0) { a.st.wave--; this.spawnHostiles(s.x + 25, s.z + 25, 2, true); }
        if (a.st.timer <= 0) { for (const h of this.hostiles) if (!h.dead) h.gone = true; this.hostiles = this.hostiles.filter((h) => !h.gone); return this.advance(); }
        break;
      }
      case 'chase': {
        const v = a.vars.target;
        a.st.timer -= dt; g.hud.setTimer(`${Math.ceil(a.st.timer)}s`);
        if (a.st.timer <= 0) return this.fail('The informant reached the courthouse.');
        if (v.removed || Math.hypot(v.pos.x - pos.x, v.pos.z - pos.z) > 650) return this.fail('The informant got away.');
        if (v.ai && Math.hypot(v.pos.x - pos.x, v.pos.z - pos.z) < 100) v.ai.aggr = 2.6;
        g.hud.missionBlip = { x: v.pos.x, z: v.pos.z, gps: false, label: 'Target' };
        g.markers.set('mis', v.pos.x, v.pos.y + 3, v.pos.z, { kind: 'diamond', color: 0xff3030, scale: 1.4 });
        if (v.destroyed || v.health < 400) { v.persistent = false; return this.advance(); }
        break;
      }
      case 'escape': if (g.wanted.level === 0) return this.advance(); break;
    }
  }
}
