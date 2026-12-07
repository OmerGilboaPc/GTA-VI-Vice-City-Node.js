// Interactions with the world: shops (guns, clothes, customs, stores, food, gym), rentals
// (boats, jet skis, kayaks, aircraft), properties & income, store robberies, collectibles
// (seashells, graffiti tags), stunt bonuses and entry points to jobs, races and mini-games.
import * as THREE from 'three';
import { BLIPS } from '../ui/MapImage.js';
import { WEAPONS } from './Combat.js';
import { formatMoney } from '../core/math.js';

export const OUTFITS = [
  { name: 'Tank & Jeans', price: 0, look: { shirt: 0xf4f4f4, sleeve: 'skin', pants: 0x2a3a5a, legs: 0x2a3a5a, shoes: 0xf4f4f4 } },
  { name: 'Flamingo Print Shirt', price: 180, look: { shirt: 0xff5fa8, sleeve: 0xff5fa8, pants: 0xe8e0d0, legs: 'skin', shoes: 0xf0f0f0 } },
  { name: 'White Linen Suit', price: 1200, look: { shirt: 0xf3efe6, sleeve: 0xf3efe6, pants: 0xf3efe6, legs: 0xf3efe6, shoes: 0xb08060 } },
  { name: 'Neon Track Suit', price: 450, look: { shirt: 0x24e0d0, sleeve: 0x24e0d0, pants: 0x24e0d0, legs: 0x24e0d0, shoes: 0xffffff } },
  { name: 'All Black', price: 600, look: { shirt: 0x151515, sleeve: 0x151515, pants: 0x151515, legs: 0x151515, shoes: 0x0a0a0a } },
  { name: 'Sunset Hawaiian', price: 260, look: { shirt: 0xff8a3a, sleeve: 0xff8a3a, pants: 0x3a5a8a, legs: 'skin', shoes: 0x8a5a3a } },
  { name: 'Beach Shorts', price: 60, look: { shirt: 'skin', sleeve: 'skin', pants: 0x30a0ff, legs: 'skin', shoes: 'skin' } },
  { name: 'Purple Velvet', price: 2400, look: { shirt: 0x6a2a9a, sleeve: 0x6a2a9a, pants: 0x1a1a2a, legs: 0x1a1a2a, shoes: 0x0a0a0a } },
];
export const PAINTS = [
  ['Hot Pink', 0xff3fa4], ['Miami Teal', 0x18d0c0], ['Sunset Orange', 0xff7a2a], ['Pearl White', 0xf2f2ee], ['Midnight Black', 0x111216],
  ['Electric Purple', 0x8a3aff], ['Lime', 0x9aff3a], ['Candy Red', 0xd81020], ['Chrome Silver', 0xb8c0c8], ['Gold', 0xd8a838], ['Baby Blue', 0x7ac0ff], ['Mint', 0x9af0c8],
];
const RENTALS = {
  marina: [['speedboat', 'Speedboat', 250], ['cruiser', 'Cabin Cruiser', 600], ['fishing', 'Fishing Boat', 180], ['yacht', 'Luxury Yacht', 2500]],
  beachRental: [['jetski', 'Jet Ski', 60], ['kayak', 'Kayak', 20], ['speedboat', 'Speedboat', 250]],
  seaplane: [['seaplane', 'Seaplane', 900], ['airboat', 'Airboat', 150]],
  heliport: [['heli', 'Helicopter', 1200]],
  airport: [['stunt', 'Stunt Plane', 1500], ['seaplane', 'Seaplane', 900], ['heli', 'Helicopter', 1200]],
};
const ACTION = {
  store: 'Shop', guns: 'Browse weapons', clothes: 'Change clothes', customs: 'Customize vehicle', hospital: 'Hospital', police: 'Police station',
  bar: 'Have a drink', arcade: 'Play arcade', pizza: 'Order pizza', taxi: 'Cab company', gym: 'Work out', gas: 'Gas station',
  court: 'Shoot hoops', marina: 'Rent a boat', beachRental: 'Rent watercraft', pier: 'Go fishing', seaplane: 'Rentals', heliport: 'Rent a helicopter',
  airport: 'Rent an aircraft', speedway: 'Speedway', property: 'Property',
};
const VEH_OK = new Set(['customs', 'gas', 'speedway']);
const _v = new THREE.Vector3();

export class Activities {
  constructor(game) {
    this.game = game;
    const P = game.world.P;
    this.points = P.pois.filter((p) => ACTION[p.type]);
    this.robbery = null;
    this.air = { t: 0, start: null, maxH: 0, flips: 0 };
    this.incomeT = 0;
    this.rented = null;
    this.refreshBlips();
  }

  refreshBlips() {
    const g = this.game, d = g.state.data, seen = new Set();
    const blips = [];
    for (const p of this.points) {
      if (p.type === 'store' && seen.has('store' + Math.round(p.x / 600) + Math.round(p.z / 600))) continue;
      seen.add(p.type + Math.round(p.x / 600) + Math.round(p.z / 600));
      const type = p.type === 'property' && d.properties.includes(p.id) ? 'safehouse' : p.type;
      blips.push({ x: p.x, z: p.z, type, label: p.name || ACTION[p.type] });
    }
    g.hud.blips = blips.concat(g.missions?.blips() || [], g.races?.blips() || []);
  }

  near(maxD) {
    const g = this.game, P = g.player, pos = P.vehicle ? P.vehicle.pos : P.pos;
    let best = null, bd = maxD;
    for (const p of this.points) {
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d >= bd || Math.abs((p.y || 0) - pos.y) > 6) continue;
      if (P.vehicle && !VEH_OK.has(p.type)) continue;
      if (!P.vehicle && (p.type === 'customs' || p.type === 'gas')) continue;
      bd = d; best = p;
    }
    return best;
  }

  update(dt) {
    const g = this.game, P = g.player, I = g.input, mk = g.markers;
    const busy = g.ui.blocking || P.dead || g.minigames?.active || g.races?.active;
    // markers for nearby points
    const c = g.cameraRig.focus;
    for (const p of this.points) {
      const d = Math.hypot(p.x - c.x, p.z - c.z), id = 'poi' + p.id;
      if (d < 140 && !g.missions?.active) mk.set(id, p.x, p.y || 0, p.z, { color: BLIPS[p.type]?.c || '#ffffff', r: VEH_OK.has(p.type) ? 3.5 : 1.1, h: 1.6 });
      else if (mk.has(id)) mk.remove(id);
    }
    this.collectibles(dt);
    this.stunts(dt);
    this.updateRobbery(dt);
    // property income every 8 real minutes
    this.incomeT += dt;
    if (this.incomeT > 480) {
      this.incomeT = 0;
      const inc = g.world.P.pois.filter((p) => p.type === 'property' && g.state.data.properties.includes(p.id)).reduce((a, p) => a + (p.income || 0), 0);
      if (inc > 0) { g.state.addMoney(inc); g.hud.notify(`Business income: <b>${formatMoney(inc)}</b>`); g.audio.sfx('cash'); }
    }
    if (busy || this.robbery) { if (!this.robbery) g.hud.setPrompt(null); return; }
    const p = this.near(P.vehicle ? 6 : 2.6);
    if (p && !g.missions?.blockingPrompt) {
      let label = ACTION[p.type];
      if (p.type === 'property') label = g.state.data.properties.includes(p.id) ? 'Save & rest' : `Buy ${p.name} (${formatMoney(p.price)})`;
      if (p.type === 'store' && g.combat.armed) label = 'Shop · <kbd>G</kbd> Rob the register';
      g.hud.setPrompt(`<kbd>E</kbd> ${label}${p.name && p.type !== 'property' ? ` <small>${p.name}</small>` : ''}`);
      if (I.hit('KeyE')) this.interact(p);
      if (p.type === 'store' && I.hit('KeyG') && g.combat.armed) this.startRobbery(p);
    } else g.hud.setPrompt(null);
  }

  interact(p) {
    const g = this.game, M = g.menus, st = g.state, d = st.data, P = g.player;
    g.audio.ui('select');
    const buy = (price, fn) => { if (!st.spend(price)) { g.hud.notify('Not enough money.'); g.audio.ui('error'); return true; } g.audio.sfx('cash'); fn(); return true; };
    switch (p.type) {
      case 'store': return M.openDialog(p.name || '24/7', [
        { label: 'Snack bar (+25 health)', price: 6, act: () => { P.health = Math.min(P.maxHealth, P.health + 25); } },
        { label: 'Pelican Cola (+stamina)', price: 3, act: () => { P.stamina = 1; } },
        { label: 'Lottery scratch card', price: 20, act: () => { const r = Math.random(); const w = r < 0.02 ? 5000 : r < 0.15 ? 100 : r < 0.4 ? 20 : 0; if (w) { st.addMoney(w); g.hud.notify(`Winner! ${formatMoney(w)}`); } else g.hud.notify('No luck this time.'); } },
      ], (it) => buy(it.price, it.act) && false, { sub: 'Tip: aim a gun at the clerk and press G to rob the register.' });
      case 'guns': {
        const items = [];
        for (const w of Object.values(WEAPONS)) {
          if (!w.price) continue;
          const own = !!d.weapons[w.id];
          items.push({ label: own ? `${w.name} — ammo ×${w.ammoPack || 0}` : w.name, price: own ? (w.ammoPrice || 0) : w.price, w, own, disabled: own && !w.ammoPrice });
        }
        items.push({ label: 'Body armor', price: 300, armor: true });
        return M.openDialog(p.name, items, (it) => {
          if (it.armor) return buy(it.price, () => { P.armor = 100; });
          return buy(it.price, () => { if (it.own) g.combat.give(it.w.id, it.w.ammoPack); else { g.combat.give(it.w.id, (it.w.ammoPack || 0) + (it.w.clip || 0)); g.combat.select(it.w.id); } g.hud.notify(`${it.w.name} ${it.own ? 'ammo' : 'purchased'}.`); }) && this.gunItems(p);
        });
      }
      case 'clothes': {
        const items = OUTFITS.map((o, i) => ({ label: o.name + (d.outfit === i ? ' (wearing)' : ''), price: d.outfits.includes(i) ? 0 : o.price, i }));
        return M.openDialog(p.name, items, (it) => {
          const own = d.outfits.includes(it.i);
          if (!own && !st.spend(it.price)) { g.hud.notify('Not enough money.'); return true; }
          if (!own) d.outfits.push(it.i);
          this.wear(it.i); g.audio.sfx('door');
          return OUTFITS.map((o, i) => ({ label: o.name + (d.outfit === i ? ' (wearing)' : ''), price: d.outfits.includes(i) ? 0 : o.price, i }));
        });
      }
      case 'customs': {
        const v = P.vehicle; if (!v) return;
        const items = [
          { label: 'Repair & respray (loses the cops at ≤2★)', price: 150, act: 'repair' },
          { label: 'Engine tune (+20% power)', price: 2500, act: 'engine', disabled: v.tuned >= 3 },
          { label: 'Grip kit (+15% handling)', price: 1500, act: 'grip', disabled: v.gripTuned },
          ...PAINTS.map(([n, c]) => ({ label: `Paint: ${n}`, price: 200, color: '#' + c.toString(16).padStart(6, '0'), act: 'paint', c })),
        ];
        return M.openDialog(p.name, items, (it) => buy(it.price, () => {
          if (it.act === 'repair') { v.health = 1000; v.damage = 0; v.onFire = 0; if (g.wanted.level <= 2 && g.wanted.level > 0) { g.wanted.setLevel(0); } }
          if (it.act === 'engine') { v.spec = { ...v.spec, power: v.spec.power * 1.2, maxSpeed: v.spec.maxSpeed * 1.06 }; v.tuned = (v.tuned || 0) + 1; }
          if (it.act === 'grip') { v.spec = { ...v.spec, grip: v.spec.grip * 1.15 }; v.gripTuned = true; }
          if (it.act === 'paint') v.color = it.c;
          g.hud.notify('Done. Looking good.');
        }) && false, { pause: true });
      }
      case 'gas': { const v = P.vehicle; if (!v) return; return M.openDialog(p.name, [{ label: 'Quick repair & wash', price: 80 }], () => buy(80, () => { v.health = Math.max(v.health, 900); v.damage = Math.min(v.damage, 0.1); v.onFire = 0; }) && false); }
      case 'hospital': return M.openDialog(p.name, [{ label: 'Treatment (full health)', price: 100, act: () => { P.health = P.maxHealth; } }, { label: 'Paramedic job', right: 'JOB', job: 'paramedic' }], (it) => (it.job ? (g.jobs.start(it.job, p), false) : buy(it.price, it.act) && false));
      case 'police': return M.openDialog(p.name, [{ label: 'Vigilante job (take down criminals)', right: 'JOB', job: 'vigilante' }, { label: 'Pay off your record (clears wanted level)', price: 1000 * Math.max(1, g.wanted.level), act: () => g.wanted.setLevel(0) }], (it) => (it.job ? (g.jobs.start(it.job, p), false) : buy(it.price, it.act) && false));
      case 'taxi': return M.openDialog(p.name, [{ label: 'Drive a cab tonight', right: 'JOB', job: 'taxi' }], (it) => { g.jobs.start('taxi', p); return false; });
      case 'pizza': return M.openDialog(p.name, [{ label: 'Slice (+30 health)', price: 8, act: () => { P.health = Math.min(P.maxHealth, P.health + 30); } }, { label: 'Pizza delivery job', right: 'JOB', job: 'delivery' }], (it) => (it.job ? (g.jobs.start(it.job, p), false) : buy(it.price, it.act) && false));
      case 'bar': return M.openDialog(p.name, [{ label: 'Mojito', price: 12, act: () => { g.cameraRig.addShake(0.6); P.health = Math.min(P.maxHealth, P.health + 10); } }, { label: 'Play darts', right: 'GAME', game: 'darts' }], (it) => (it.game ? (g.minigames.start(it.game, p), false) : buy(it.price, it.act) && false));
      case 'arcade': return g.minigames.start('arcade', p);
      case 'court': return g.minigames.start('basketball', p);
      case 'pier': return g.minigames.start('fishing', p);
      case 'gym': return M.openDialog(p.name, [{ label: `Training session (+10% stamina, now ${Math.round((d.fitness || 1) * 100)}%)`, price: 40, act: () => { d.fitness = Math.min(2, (d.fitness || 1) + 0.1); g.hud.notify('Feeling stronger.'); } }, { label: 'Boxing bag (+max health)', price: 60, act: () => { P.maxHealth = Math.min(200, P.maxHealth + 10); d.maxHealth = P.maxHealth; P.health = P.maxHealth; } }], (it) => buy(it.price, it.act) && false);
      case 'speedway': return g.races.menu('speedway', p);
      case 'property': {
        const owned = d.properties.includes(p.id);
        if (owned) { this.rest(p); return; }
        const lines = `${p.kind === 'business' ? `Earns <b>${formatMoney(p.income)}</b> every 8 minutes.` : 'Safehouse: save your game and rest here.'}`;
        return M.openDialog(p.name, [{ label: `Buy for ${formatMoney(p.price)}`, price: p.price }], () => buy(p.price, () => { d.properties.push(p.id); g.hud.showBig('PROPERTY PURCHASED', p.name, 'pass', 3); this.refreshBlips(); st.save(g); }) && false, { sub: lines });
      }
      default: {
        const list = RENTALS[p.type];
        if (!list) return;
        const items = list.map(([m, n, pr]) => ({ label: `Rent ${n}`, price: pr, model: m }));
        if (p.type === 'beachRental') items.push({ label: 'Lifeguard job (jet ski rescues)', right: 'JOB', job: 'lifeguard' }, { label: 'Jet ski race', right: 'RACE', race: 'jetski' });
        if (p.type === 'marina') items.push({ label: 'Boat race', right: 'RACE', race: 'boat' });
        if (p.type === 'heliport' || p.type === 'airport') items.push({ label: 'Sky rings race', right: 'RACE', race: p.type === 'airport' ? 'plane' : 'heli' });
        return M.openDialog(p.name, items, (it) => {
          if (it.job) { g.jobs.start(it.job, p); return false; }
          if (it.race) { g.races.start(it.race, p); return false; }
          return buy(it.price, () => this.rent(it.model, p)) && false;
        });
      }
    }
  }
  gunItems(p) { setTimeout(() => this.interact(p), 0); return false; }

  wear(i) {
    const g = this.game, P = g.player, o = OUTFITS[i];
    g.state.data.outfit = i;
    for (const [k, v] of Object.entries(o.look)) P.look[k] = v === 'skin' ? P.look.skin : v;
  }

  // spawn a rented vehicle on the water (or pad) next to the point
  rent(model, p) {
    const g = this.game;
    let x = p.wx ?? p.x + Math.sin(p.heading || 0) * 12, z = p.wz ?? p.z + Math.cos(p.heading || 0) * 12;
    if (p.type === 'airport') { x = -2300 + 40; z = -900 + 180; }
    if (this.rented && !this.rented.driver && !this.rented.removed) g.vehicles.remove(this.rented);
    const v = g.vehicles.spawn(model, x, z, p.heading || 0, { tag: 'player', persistent: true, color: 0xff3fa4 });
    v.persistent = true; this.rented = v;
    g.player.teleport(x - Math.sin(p.heading || 0) * 4, z - Math.cos(p.heading || 0) * 4);
    g.player.enterVehicle?.(v);
    g.hud.notify(`Enjoy your ${v.spec.name}!`);
  }

  rest(p) {
    const g = this.game;
    g.sky.hour = (g.sky.hour + 8) % 24; g.player.health = g.player.maxHealth; g.wanted.setLevel(0);
    g.state.save(g);
    g.hud.showBig('GAME SAVED', `${p.name} · ${String(Math.floor(g.sky.hour)).padStart(2, '0')}:00`, 'pass', 3);
  }

  // ---------- robbery ----------
  startRobbery(p) {
    const g = this.game;
    this.robbery = { p, t: 0, cash: 0, max: 400 + Math.floor(Math.random() * 900) };
    g.hud.showSubtitle('<b>Clerk:</b> Okay, okay! Don\'t shoot!');
    g.events.emit('crime', { type: 'robbery', pos: g.player.pos.clone() });
  }
  updateRobbery(dt) {
    const r = this.robbery; if (!r) return;
    const g = this.game, P = g.player;
    const d = Math.hypot(P.pos.x - r.p.x, P.pos.z - r.p.z);
    if (d > 6 || !g.combat.armed || P.dead) {
      if (r.cash > 0) { g.state.addMoney(r.cash); g.audio.sfx('cash'); g.hud.notify(`You grabbed ${formatMoney(r.cash)}.`); }
      this.robbery = null; g.hud.setTimer(null); return;
    }
    r.t += dt;
    const before = r.cash;
    r.cash = Math.min(r.max, Math.floor(r.t * r.max / 6));
    if (Math.floor(before / 100) !== Math.floor(r.cash / 100)) g.audio.blip(1600, 0.03, 0.1);
    g.hud.setPrompt(`Keep aiming… <b>${formatMoney(r.cash)}</b> — walk away to escape`);
    if (r.cash >= r.max) { g.state.addMoney(r.cash); g.audio.sfx('cash'); g.hud.notify(`Register emptied: <b>${formatMoney(r.cash)}</b>. Get out of here!`); this.robbery = null; g.wanted.setLevel(Math.max(g.wanted.level, 2)); g.hud.setPrompt(null); }
  }

  // ---------- collectibles ----------
  collectibles(dt) {
    const g = this.game, P = g.player, W = g.world.P, found = g.state.data.found, mk = g.markers;
    const c = g.cameraRig.focus, pos = P.vehicle ? P.vehicle.pos : P.pos;
    this._cT = (this._cT || 0) - dt;
    if (this._cT <= 0) {
      this._cT = 0.5;
      for (const s of W.shells) {
        const id = 'shell' + s.id, d = Math.hypot(s.x - c.x, s.z - c.z);
        if (d < 120 && !found.shells.includes(s.id)) mk.set(id, s.x, Math.max(s.y, 0) + 0.35, s.z, { kind: 'shell', color: 0xff9ad0 }); else if (mk.has(id)) mk.remove(id);
      }
      for (const t of W.tags) {
        const id = 'tag' + t.id, d = Math.hypot(t.x - c.x, t.z - c.z);
        if (d < 90 && !found.tags.includes(t.id)) mk.set(id, t.x + t.nx * 0.4, t.y, t.z + t.nz * 0.4, { kind: 'diamond', color: 0x40ff90, scale: 0.6 }); else if (mk.has(id)) mk.remove(id);
      }
    }
    for (const s of W.shells) {
      if (Math.abs(s.x - pos.x) > 3 || Math.abs(s.z - pos.z) > 3 || found.shells.includes(s.id)) continue;
      if (Math.hypot(s.x - pos.x, s.z - pos.z) < 2.2) {
        found.shells.push(s.id); g.markers.remove('shell' + s.id); g.audio.sfx('pickup'); g.state.addMoney(100);
        const n = found.shells.length;
        g.hud.showBig(`SEASHELL ${n}/${W.shells.length}`, n === W.shells.length ? 'All shells found! $25,000 bonus' : '+$100', 'pickup', 2.5);
        if (n === W.shells.length) g.state.addMoney(25000);
      }
    }
    if (!P.vehicle) for (const t of W.tags) {
      if (Math.abs(t.x - pos.x) > 4 || Math.abs(t.z - pos.z) > 4 || found.tags.includes(t.id)) continue;
      if (Math.hypot(t.x - pos.x, t.z - pos.z) < 3.2) {
        g.hud.setPrompt('<kbd>E</kbd> Spray over the rival tag');
        if (g.input.hit('KeyE')) {
          found.tags.push(t.id); g.markers.remove('tag' + t.id); g.audio.sfx('swish'); g.state.addMoney(150);
          g.effects.dust(_v.set(t.x, t.y, t.z), 14, [0.3, 1, 0.6]);
          g.hud.showBig(`TAG ${found.tags.length}/${W.tags.length}`, '+$150', 'pickup', 2.5);
        }
      }
    }
  }

  // airtime stunt bonus in cars & bikes
  stunts(dt) {
    const g = this.game, v = g.player.vehicle, a = this.air;
    if (!v || v.type !== 'car') { a.t = 0; return; }
    if (!v.grounded) {
      if (a.t === 0) { a.start = v.pos.clone(); a.maxH = 0; a.rot = 0; a.h0 = v.heading; }
      a.t += dt; a.maxH = Math.max(a.maxH, v.pos.y - g.world.heightAt(v.pos.x, v.pos.z));
    } else if (a.t > 0) {
      const dist = Math.hypot(v.pos.x - a.start.x, v.pos.z - a.start.z);
      if (a.t > 1.1 && dist > 18 && v.health > 0) {
        const pay = Math.round((dist * 4 + a.maxH * 20 + a.t * 50) / 10) * 10;
        g.state.addMoney(pay); g.state.data.stats.jumps++;
        g.audio.sfx('jump');
        g.hud.showBig(dist > 60 ? 'INSANE STUNT BONUS' : 'STUNT BONUS', `${dist.toFixed(0)} m · ${a.maxH.toFixed(1)} m high · ${formatMoney(pay)}`, 'pickup', 3);
      }
      a.t = 0;
    }
  }
}
