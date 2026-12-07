// Ambient life: seagull flocks, dolphins jumping offshore, flamingos and gators in the swamp,
// and AI boat traffic cruising the bay and ocean.
import * as THREE from 'three';
import { clamp, wrapAngle } from '../core/math.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const BOATS = ['speedboat', 'speedboat', 'cruiser', 'fishing', 'jetski', 'yacht', 'cruiser'];

function wingGeo() {
  const g = new THREE.BufferGeometry();
  // a single wing pointing +x, slightly swept
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, 0.9, 0, -0.1, 0, 0, -0.18, 0.9, 0, -0.1, 0.5, 0, -0.25, 0, 0, -0.18], 3));
  g.computeVertexNormals();
  return g;
}
function bodyGeo(len, rad) { const g = new THREE.SphereGeometry(1, 10, 6); g.scale(rad, rad, len); return g; }

export class Ambient {
  constructor(game) {
    this.game = game;
    const scene = game.scene;
    const lam = (c) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide });
    // gulls
    this.NG = 48;
    this.gBody = new THREE.InstancedMesh(bodyGeo(0.32, 0.09), lam(0xf4f4f0), this.NG);
    this.gWingL = new THREE.InstancedMesh(wingGeo(), lam(0xe8e8e8), this.NG);
    this.gWingR = new THREE.InstancedMesh(wingGeo(), lam(0xe8e8e8), this.NG);
    this.gulls = [];
    for (let i = 0; i < this.NG; i++) this.gulls.push({ a: Math.random() * 6.28, r: 15 + Math.random() * 30, h: 18 + Math.random() * 30, sp: 0.25 + Math.random() * 0.25, ph: Math.random() * 6, c: new THREE.Vector3(), flock: i % 6 });
    // dolphins
    this.ND = 8;
    const dg = bodyGeo(1.1, 0.32); const fin = new THREE.ConeGeometry(0.12, 0.35, 4); fin.translate(0, 0.38, -0.1);
    this.dol = new THREE.InstancedMesh(mergeGeos([dg, fin]), new THREE.MeshStandardMaterial({ color: 0x6a7a8a, roughness: 0.35 }), this.ND);
    this.dolphins = Array.from({ length: this.ND }, () => ({ t: Math.random() * 10, x: 0, z: 0, h: 0, active: false }));
    // flamingos (body + neck stick + legs) and gators
    this.NF = 30;
    const fb = bodyGeo(0.3, 0.16); fb.translate(0, 0.95, 0);
    const neck = new THREE.CylinderGeometry(0.03, 0.03, 0.55, 4); neck.translate(0, 1.25, 0.18);
    const head = new THREE.SphereGeometry(0.07, 6, 4); head.translate(0, 1.52, 0.24);
    const leg = new THREE.CylinderGeometry(0.015, 0.015, 0.85, 3); leg.translate(0, 0.42, 0);
    this.fla = new THREE.InstancedMesh(mergeGeos([fb, neck, head, leg]), lam(0xff7aa8), this.NF);
    this.NA = 14;
    const gb = new THREE.BoxGeometry(0.55, 0.28, 2.4); gb.translate(0, 0.14, 0);
    const gh = new THREE.BoxGeometry(0.4, 0.2, 0.7); gh.translate(0, 0.12, 1.5);
    const gt = new THREE.ConeGeometry(0.25, 1.6, 4); gt.rotateX(-Math.PI / 2); gt.translate(0, 0.12, -1.95);
    this.gat = new THREE.InstancedMesh(mergeGeos([gb, gh, gt]), new THREE.MeshStandardMaterial({ color: 0x3a4a2a, roughness: 0.8 }), this.NA);
    for (const m of [this.gBody, this.gWingL, this.gWingR, this.dol, this.fla, this.gat]) { m.frustumCulled = false; m.count = 0; m.castShadow = false; scene.add(m); }
    this.swampSpots = null;
    this.boats = []; this.boatT = 0;
  }

  // shallow / shore spots in the swamp & keys for flamingos and gators
  findSpots(c) {
    const w = this.game.world, out = [];
    for (let i = 0; i < 400 && out.length < 60; i++) {
      const x = c.x + (Math.random() - 0.5) * 500, z = c.z + (Math.random() - 0.5) * 500;
      const h = w.heightAt(x, z), zk = w.zoneKey(x, z);
      if ((zk === 'swamp' || zk === 'keys' || zk === 'rural') && h > -0.5 && h < 0.6) out.push({ x, z, y: Math.max(0, h), h: Math.random() * 6.28, kind: Math.random() < 0.6 ? 'f' : 'g', t: Math.random() * 9 });
    }
    return out;
  }

  // debug: hide all ambient wildlife and boats
  setEnabled(on) {
    this.disabled = !on;
    for (const m of [this.gBody, this.gWingL, this.gWingR, this.dol, this.fla, this.gat]) if (m) m.visible = on;
    if (!on) for (const b of this.boats) { if (!b.removed) this.game.vehicles.remove(b); } if (!on) this.boats = [];
  }

  update(dt) {
    if (this.disabled) return;
    const g = this.game, t = g.time, w = g.world, cam = g.cameraRig.focus || g.camera.position;
    // ---- gulls: circle around anchor points near the coast ----
    let n = 0;
    const coastal = w.heightAt(cam.x, cam.z) < 3 || w.heightAt(cam.x + 60, cam.z) < 0 || w.heightAt(cam.x - 60, cam.z) < 0 || w.heightAt(cam.x, cam.z + 60) < 0 || w.heightAt(cam.x, cam.z - 60) < 0;
    if (coastal) {
      for (const b of this.gulls) {
        if (b.c.distanceToSquared(cam) > 160 * 160) b.c.set(cam.x + (Math.random() - 0.5) * 160 + b.flock * 7, 0, cam.z + (Math.random() - 0.5) * 160);
        b.a += b.sp * dt;
        const x = b.c.x + Math.cos(b.a) * b.r, z = b.c.z + Math.sin(b.a) * b.r, y = Math.max(w.heightAt(x, z), 0) + b.h + Math.sin(t * 0.5 + b.ph) * 3;
        const head = Math.atan2(-Math.sin(b.a), Math.cos(b.a));
        const bank = -0.35, flap = Math.sin(t * 7 + b.ph) * (Math.sin(t * 0.7 + b.ph) > 0.3 ? 0.55 : 0.08);
        _p.set(x, y, z);
        _q.setFromEuler(_e.set(0, head, bank, 'YXZ'));
        this.gBody.setMatrixAt(n, _m.compose(_p, _q, _s));
        const qa = new THREE.Quaternion().setFromEuler(_e.set(0, 0, flap)), qb = new THREE.Quaternion().setFromEuler(_e.set(0, Math.PI, -flap));
        this.gWingL.setMatrixAt(n, _m.compose(_p, _q.clone().multiply(qa), _s));
        this.gWingR.setMatrixAt(n, _m.compose(_p, _q.clone().multiply(qb).multiply(new THREE.Quaternion().setFromEuler(_e.set(Math.PI, 0, 0))), _s));
        n++;
      }
    }
    this.gBody.count = this.gWingL.count = this.gWingR.count = n;
    for (const m of [this.gBody, this.gWingL, this.gWingR]) m.instanceMatrix.needsUpdate = true;
    // ---- dolphins: jump arcs in deep water near the camera ----
    let nd = 0;
    for (const d of this.dolphins) {
      d.t -= dt;
      if (d.t <= 0) {
        d.active = false; d.t = 3 + Math.random() * 6;
        const a = Math.random() * 6.28, r = 40 + Math.random() * 120, x = cam.x + Math.cos(a) * r, z = cam.z + Math.sin(a) * r;
        if (w.heightAt(x, z) < -5) { d.active = true; d.x = x; d.z = z; d.h = Math.random() * 6.28; d.T = 1.4 + Math.random() * 0.5; d.t = d.T; d.sp = 7; }
      }
      if (!d.active) continue;
      const k = 1 - d.t / d.T;
      const x = d.x + Math.sin(d.h) * d.sp * k * d.T, z = d.z + Math.cos(d.h) * d.sp * k * d.T;
      const y = Math.sin(k * Math.PI) * 2.2 - 0.6;
      _p.set(x, y, z); _q.setFromEuler(_e.set(-Math.cos(k * Math.PI) * 0.9, d.h, 0, 'YXZ'));
      this.dol.setMatrixAt(nd++, _m.compose(_p, _q, _s));
      if ((k < 0.08 || k > 0.92) && Math.random() < 0.5) g.effects.splash(_p, 2);
    }
    this.dol.count = nd; this.dol.instanceMatrix.needsUpdate = true;
    // ---- swamp fauna ----
    const zk = w.zoneKey(cam.x, cam.z);
    if (zk === 'swamp' || zk === 'keys' || zk === 'rural') {
      if (!this.swampSpots || this.swampSpots.c.distanceTo(cam) > 200) { this.swampSpots = this.findSpots(cam); this.swampSpots.c = cam.clone(); }
    } else this.swampSpots = null;
    let nf = 0, ng = 0;
    for (const s of this.swampSpots || []) {
      if (s.kind === 'f' && nf < this.NF) {
        _p.set(s.x, s.y, s.z); _q.setFromEuler(_e.set(0, s.h + Math.sin(t * 0.3 + s.t) * 0.4, 0));
        this.fla.setMatrixAt(nf++, _m.compose(_p, _q, _s));
      } else if (s.kind === 'g' && ng < this.NA) {
        s.t -= dt; if (s.t < 0) { s.t = 6 + Math.random() * 10; s.mv = Math.random() < 0.4 ? 2 : 0; }
        if (s.mv > 0) { s.mv -= dt; s.x += Math.sin(s.h) * dt * 0.8; s.z += Math.cos(s.h) * dt * 0.8; }
        _p.set(s.x, Math.max(w.heightAt(s.x, s.z), -0.15), s.z); _q.setFromEuler(_e.set(0, s.h, 0));
        this.gat.setMatrixAt(ng++, _m.compose(_p, _q, _s));
      }
    }
    this.fla.count = nf; this.gat.count = ng; this.fla.instanceMatrix.needsUpdate = true; this.gat.instanceMatrix.needsUpdate = true;
    this.updateBoats(dt, cam);
  }

  // ---- AI boat traffic ----
  updateBoats(dt, cam) {
    const g = this.game, w = g.world;
    this.boatT -= dt;
    const want = g.quality.trafficCount > 20 ? 7 : 4;
    if (this.boatT <= 0 && this.boats.length < want) {
      this.boatT = 1.5;
      const a = Math.random() * 6.28, r = 220 + Math.random() * 250, x = cam.x + Math.cos(a) * r, z = cam.z + Math.sin(a) * r;
      if (w.heightAt(x, z) < -4) {
        const model = BOATS[Math.floor(Math.random() * BOATS.length)];
        const v = g.vehicles.spawn(model, x, z, Math.random() * 6.28, { tag: 'aiboat', engineOn: true });
        v.boatAI = { tgt: null, speed: model === 'yacht' ? 0.45 : 0.5 + Math.random() * 0.4 };
        this.boats.push(v);
      }
    }
    for (let i = this.boats.length - 1; i >= 0; i--) {
      const v = this.boats[i], ai = v.boatAI;
      if (v.removed || v.driverIsPlayer || !ai) { if (v.driverIsPlayer) v.boatAI = null; this.boats.splice(i, 1); continue; }
      if (v.pos.distanceTo(cam) > 650) { g.vehicles.remove(v); this.boats.splice(i, 1); continue; }
      if (!ai.tgt || Math.hypot(ai.tgt.x - v.pos.x, ai.tgt.z - v.pos.z) < 30) {
        for (let k = 0; k < 20; k++) { const a = Math.random() * 6.28, r = 150 + Math.random() * 300, x = v.pos.x + Math.cos(a) * r, z = v.pos.z + Math.sin(a) * r; if (w.heightAt(x, z) < -4 && w.heightAt((x + v.pos.x) / 2, (z + v.pos.z) / 2) < -2) { ai.tgt = { x, z }; break; } }
        if (!ai.tgt) ai.tgt = { x: v.pos.x - Math.sin(v.heading) * 100, z: v.pos.z - Math.cos(v.heading) * 100 };
      }
      let want = Math.atan2(ai.tgt.x - v.pos.x, ai.tgt.z - v.pos.z);
      // avoid land ahead
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      if (w.heightAt(v.pos.x + fx * 30, v.pos.z + fz * 30) > -1.5) { want = v.heading + 1.2; ai.tgt = null; }
      // avoid the player's boat
      const pv = g.player.vehicle;
      if (pv && pv.type === 'boat' && pv.pos.distanceTo(v.pos) < 25) want = Math.atan2(v.pos.x - pv.pos.x, v.pos.z - pv.pos.z);
      const diff = wrapAngle(want - v.heading);
      v.ctrl.steer = clamp(-diff * 2, -1, 1);
      v.ctrl.throttle = ai.speed * (Math.abs(diff) > 1 ? 0.5 : 1);
      v.engineOn = true;
    }
  }
}

function mergeGeos(list) {
  const pos = [], nor = [], idx = [];
  let off = 0;
  for (const g0 of list) {
    const g = g0.index ? g0 : g0;
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    for (let i = 0; i < P.length; i++) { pos.push(P[i]); nor.push(N[i]); }
    if (g.index) for (const i of g.index.array) idx.push(i + off); else for (let i = 0; i < P.length / 3; i++) idx.push(i + off);
    off += P.length / 3;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}
