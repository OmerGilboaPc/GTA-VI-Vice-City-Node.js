// Procedural humans: instanced rigid body parts posed every frame by a procedural animation
// system (idle, walk, run, sprint, jump, fall, swim, sit, drive, aim, punch, dance, dead, ragdoll-ish).
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';

// Part definitions: geometry built with its pivot (joint) at the origin, hanging along -y.
const PARTS = {
  pelvis: { geo: () => box(0.34, 0.2, 0.21, 0, -0.06, 0), color: 'pants' },
  torso: { geo: () => torsoGeo(), color: 'shirt' },
  head: { geo: () => headGeo(), color: 'skin' },
  hair: { geo: () => hairGeo(), color: 'hair' },
  upperArm: { geo: () => capsule(0.058, 0.2, -0.15), color: 'sleeve', n: 2 },
  foreArm: { geo: () => armGeo(), color: 'skin', n: 2 },
  thigh: { geo: () => capsule(0.082, 0.3, -0.22), color: 'pants', n: 2 },
  shin: { geo: () => capsule(0.066, 0.3, -0.22), color: 'legs', n: 2 },
  foot: { geo: () => box(0.1, 0.08, 0.25, 0, -0.04, 0.06), color: 'shoes', n: 2 },
  prop: { geo: () => box(0.05, 0.08, 0.32, 0, 0, 0.12), color: 'prop' }, // held weapon / phone
};

function box(w, h, d, x, y, z) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }
function capsule(r, len, cy) { const g = new THREE.CapsuleGeometry(r, len, 3, 8); g.translate(0, cy, 0); return g; }
function torsoGeo() {
  // tapered torso: wider shoulders, slimmer waist
  const g = new THREE.CylinderGeometry(0.2, 0.16, 0.56, 10, 4);
  g.scale(1, 1, 0.62); g.translate(0, 0.28, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0.5) p.setX(i, p.getX(i) * 0.92); }
  g.computeVertexNormals();
  return g;
}
function headGeo() {
  const g = new THREE.SphereGeometry(0.115, 14, 10); g.scale(0.9, 1.12, 1.0); g.translate(0, 0.13, 0.01);
  const neck = new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8); neck.translate(0, 0.0, 0);
  const nose = new THREE.BoxGeometry(0.03, 0.05, 0.04); nose.translate(0, 0.12, 0.115);
  return mergeGeos([g, neck, nose]);
}
function hairGeo() {
  const g = new THREE.SphereGeometry(0.122, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55); g.scale(0.92, 1.1, 1.04); g.translate(0, 0.15, -0.005);
  return g;
}
function armGeo() {
  const a = capsule(0.05, 0.2, -0.14);
  const hand = new THREE.BoxGeometry(0.07, 0.11, 0.05); hand.translate(0, -0.33, 0.0);
  return mergeGeos([a, hand]);
}
function mergeGeos(list) {
  const pos = [], nor = [], idx = []; let base = 0;
  for (const g0 of list) {
    const g = g0.index ? g0 : g0;
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base);
    else for (let i = 0; i < p.count; i++) idx.push(i + base);
    base += p.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export const SKIN = [0xf2d0b0, 0xe0b090, 0xc68e6a, 0xa86e4a, 0x8a5636, 0x5e3a24, 0xf5dcc4];
export const HAIR = [0x1a1210, 0x2a1a10, 0x4a2a14, 0x8a6a3a, 0xd8b878, 0x101010, 0x6a3a22, 0xc0c0c0];
export const SHIRTS = [0xffffff, 0xf06aa0, 0x40c8e0, 0xffd040, 0xff7a50, 0x8a60ff, 0x60d090, 0x202024, 0xe04040, 0x2a5ab0, 0xf0e0c0, 0x90e0ff, 0xff9ac0];
export const PANTS = [0x2a3a5a, 0x1a1a1e, 0xd8c8a8, 0x4a4a50, 0x6a5a40, 0xf0f0f0, 0x3a5a8a, 0x8a3a3a];
export const SHOES = [0xf4f4f4, 0x1a1a1a, 0x6a4a2a, 0xe04040, 0x4060c0];

// Appearance: colors + proportions
export function randomLook(rng, opts = {}) {
  const swim = opts.beach && rng.chance(0.7);
  const skin = rng.pick(SKIN);
  const shirt = swim ? (rng.chance(0.5) ? skin : rng.pick(SHIRTS)) : rng.pick(SHIRTS);
  const short = swim || rng.chance(0.65);
  const pants = swim ? rng.pick([0xff4080, 0x30a0ff, 0xffd030, 0x30d080, 0xff7030]) : rng.pick(PANTS);
  const shorts = swim || rng.chance(0.35);
  return {
    skin, hair: rng.pick(HAIR), shirt, sleeve: short ? skin : shirt, pants, legs: shorts ? skin : pants,
    shoes: swim ? skin : rng.pick(SHOES), prop: 0x222222,
    height: rng.float(0.92, 1.08) * (opts.female ? 0.95 : 1), build: rng.float(0.9, 1.15), bald: rng.chance(0.1),
  };
}

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
function rotM(x, y, z, order = 'XYZ') { _e.set(x, y, z, order); return new THREE.Matrix4().makeRotationFromEuler(_e); }
function trM(x, y, z) { return new THREE.Matrix4().makeTranslation(x, y, z); }

export class HumanRenderer {
  constructor(scene, capacity = 220) {
    this.capacity = capacity;
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0 });
    this.meshes = {};
    for (const [k, def] of Object.entries(PARTS)) {
      const n = (def.n || 1) * capacity;
      const mesh = new THREE.InstancedMesh(def.geo(), this.mat, n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      mesh.count = 0; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      scene.add(mesh);
      this.meshes[k] = mesh;
    }
  }

  put(part, m, color) {
    const mesh = this.meshes[part];
    if (mesh.count >= mesh.instanceMatrix.count) return;
    const i = mesh.count++;
    mesh.setMatrixAt(i, m);
    _c.setHex(color); mesh.setColorAt(i, _c);
  }

  update(humans, camPos, maxDist = 260) {
    for (const k in this.meshes) this.meshes[k].count = 0;
    const md2 = maxDist * maxDist;
    for (const h of humans) {
      if (h.hidden) continue;
      const dx = h.pos.x - camPos.x, dz = h.pos.z - camPos.z;
      if (dx * dx + dz * dz > md2) continue;
      this.pose(h);
    }
    for (const k in this.meshes) { const m = this.meshes[k]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
  }

  // Build the skeleton transforms for one human and emit part instances.
  pose(h) {
    const L = h.look, A = h.anim || 'idle', ph = h.phase || 0;
    const sc = L.height, bw = L.build;
    // root
    const root = new THREE.Matrix4().compose(h.pos, _q.setFromEuler(_e.set(h.pitch || 0, h.heading, h.roll || 0, 'YXZ')), _v.set(sc * bw, sc, sc));
    // defaults
    let hipY = 0.95, bob = 0, lean = 0, twist = 0, headPitch = 0;
    let lThigh = 0, rThigh = 0, lKnee = 0, rKnee = 0, lShoulder = 0, rShoulder = 0, lElbow = -0.15, rElbow = -0.15;
    let lArmOut = 0.08, rArmOut = 0.08, lThighOut = 0, rThighOut = 0, bodyRotX = 0, bodyY = 0;
    let propOn = false;
    const s = Math.sin(ph), c = Math.cos(ph);
    const w = h.blend ?? 1; // stride amplitude
    switch (A) {
      case 'idle': {
        const br = Math.sin(ph * 0.5) * 0.015;
        bob = br; lShoulder = 0.05 + br; rShoulder = 0.05 - br; lArmOut = 0.12; rArmOut = 0.12; headPitch = Math.sin(ph * 0.21) * 0.08;
        break;
      }
      case 'walk': case 'run': case 'sprint': {
        const amp = A === 'walk' ? 0.42 : A === 'run' ? 0.75 : 0.95;
        lThigh = s * amp * w; rThigh = -s * amp * w;
        lKnee = Math.max(0, -Math.cos(ph) * amp * 1.5 + (A !== 'walk' ? 0.4 : 0.1)) * w; rKnee = Math.max(0, Math.cos(ph) * amp * 1.5 + (A !== 'walk' ? 0.4 : 0.1)) * w;
        lShoulder = s * amp * 0.8 * w; rShoulder = -s * amp * 0.8 * w;
        lElbow = -(A === 'walk' ? 0.25 : 1.3); rElbow = lElbow;
        bob = Math.abs(Math.cos(ph)) * (A === 'walk' ? 0.03 : 0.07) * w;
        lean = A === 'walk' ? 0.04 : A === 'run' ? 0.16 : 0.26;
        twist = s * 0.08 * w;
        break;
      }
      case 'jump': case 'fall': {
        lThigh = 0.5; rThigh = -0.1; lKnee = 0.9; rKnee = 0.4; lShoulder = -0.6; rShoulder = -0.9; lArmOut = 0.5; rArmOut = 0.5; lElbow = -0.4; rElbow = -0.4;
        if (A === 'fall') { lShoulder = -2.2 + s * 0.4; rShoulder = -2.2 - s * 0.4; lThigh = s * 0.4; rThigh = -s * 0.4; }
        break;
      }
      case 'swim': {
        bodyRotX = Math.PI / 2 - 0.2; hipY = 0.0; bodyY = -0.25;
        lShoulder = -ph % (Math.PI * 2); rShoulder = -(ph + Math.PI) % (Math.PI * 2); lElbow = -0.3; rElbow = -0.3;
        lThigh = Math.sin(ph * 2) * 0.3; rThigh = -Math.sin(ph * 2) * 0.3; lKnee = 0.2; rKnee = 0.2;
        headPitch = -0.9;
        break;
      }
      case 'tread': {
        hipY = 0.0; bodyY = -1.1; lShoulder = -0.3 + s * 0.3; rShoulder = -0.3 - s * 0.3; lArmOut = 1.0 + c * 0.2; rArmOut = 1.0 - c * 0.2;
        lThigh = s * 0.3; rThigh = -s * 0.3; lKnee = 0.5; rKnee = 0.5;
        break;
      }
      case 'sit': case 'drive': case 'ride': {
        hipY = A === 'sit' ? 0.48 : 0.45; lThigh = 1.45; rThigh = 1.45; lKnee = 1.4; rKnee = 1.4;
        if (A === 'drive') { lShoulder = -1.0; rShoulder = -1.0 ; lElbow = -0.6; rElbow = -0.6; lArmOut = 0.15; rArmOut = 0.15; twist = (h.steer || 0) * 0.1; }
        if (A === 'ride') { lThighOut = 0.35; rThighOut = 0.35; lShoulder = -1.2; rShoulder = -1.2; lElbow = -0.3; rElbow = -0.3; lean = 0.25; }
        if (A === 'sit') { lShoulder = -0.3; rShoulder = -0.3; lElbow = -0.9; rElbow = -0.9; }
        break;
      }
      case 'paddle': {
        hipY = 0.18; lThigh = 1.5; rThigh = 1.5; lKnee = 0.2; rKnee = 0.2;
        lShoulder = -1.2 + s * 0.4; rShoulder = -1.2 - s * 0.4; lElbow = -0.5; rElbow = -0.5; twist = s * 0.35; propOn = true;
        break;
      }
      case 'aim': case 'shoot': {
        lThigh = s * 0.3 * w; rThigh = -s * 0.3 * w; lKnee = Math.max(0, -c) * 0.4 * w; rKnee = Math.max(0, c) * 0.4 * w;
        rShoulder = -Math.PI / 2 - (h.aimPitch || 0); rElbow = 0; rArmOut = 0.05;
        lShoulder = -Math.PI / 2 + 0.15 - (h.aimPitch || 0); lElbow = -0.35; lArmOut = -0.45;
        twist = 0.2; propOn = h.armed;
        if (A === 'shoot') rShoulder -= Math.random() * 0.05;
        break;
      }
      case 'punch': {
        const t = clamp(h.actionT || 0, 0, 1), k = Math.sin(t * Math.PI);
        rShoulder = -1.5 * k; rElbow = -1.6 * (1 - k); lShoulder = -0.9; lElbow = -1.9; twist = -0.35 * k; lean = 0.1;
        break;
      }
      case 'dance': {
        bob = Math.abs(Math.sin(ph * 2)) * 0.08; lShoulder = -2.4 + s * 0.6; rShoulder = -2.4 - s * 0.6; lArmOut = 0.4; rArmOut = 0.4;
        lThigh = Math.max(0, s) * 0.5; lKnee = Math.max(0, s) * 0.9; twist = Math.sin(ph) * 0.35; headPitch = Math.sin(ph * 2) * 0.15;
        break;
      }
      case 'phone': {
        rShoulder = -0.5; rElbow = -2.2; rArmOut = 0.1; headPitch = 0.3; propOn = true;
        break;
      }
      case 'cower': {
        hipY = 0.6; lThigh = 1.2; rThigh = 1.2; lKnee = 2.0; rKnee = 2.0; lean = 0.6;
        lShoulder = -2.6; rShoulder = -2.6; lElbow = -1.6; rElbow = -1.6; headPitch = 0.6;
        break;
      }
      case 'hands': { // hands up
        lShoulder = -2.9; rShoulder = -2.9; lElbow = -0.4; rElbow = -0.4; lArmOut = 0.3; rArmOut = 0.3;
        break;
      }
      case 'dead': {
        bodyRotX = -Math.PI / 2; hipY = 0.15; bodyY = 0; lShoulder = -1.4; rShoulder = 0.2; lArmOut = 1.1; rArmOut = 0.5; lThighOut = 0.15; rThighOut = -0.05; lKnee = 0.3;
        break;
      }
      case 'lie': { // sunbathing
        bodyRotX = -Math.PI / 2; hipY = 0.12; lShoulder = -2.8; rShoulder = -2.8; lElbow = -1.6; rElbow = -1.6; lArmOut = 0.3; rArmOut = 0.3;
        break;
      }
      case 'wave': {
        rShoulder = -2.6; rElbow = -0.4 + Math.sin(ph * 3) * 0.4; rArmOut = 0.4;
        break;
      }
    }
    // pelvis
    const pelvis = root.clone().multiply(trM(0, hipY + bob + bodyY, 0)).multiply(rotM(bodyRotX, 0, 0));
    this.put('pelvis', pelvis, L.pants);
    // torso
    const torso = pelvis.clone().multiply(rotM(lean, twist, 0));
    this.put('torso', torso, L.shirt);
    const head = torso.clone().multiply(trM(0, 0.6, 0)).multiply(rotM(headPitch - lean * 0.6, -twist * 0.5, 0));
    this.put('head', head, L.skin);
    if (!L.bald) this.put('hair', head, L.hair);
    // arms
    const arm = (side, sh, el, out, colorUp) => {
      const sm = torso.clone().multiply(trM(side * 0.215, 0.52, 0)).multiply(rotM(sh, 0, side * out));
      this.put('upperArm', sm, colorUp);
      const fm = sm.clone().multiply(trM(0, -0.3, 0)).multiply(rotM(el, 0, 0));
      this.put('foreArm', fm, L.skin);
      return fm;
    };
    arm(-1, lShoulder, lElbow, lArmOut, L.sleeve);
    const rf = arm(1, rShoulder, rElbow, rArmOut, L.sleeve);
    if (propOn || (h.armed && (A === 'aim' || A === 'shoot'))) {
      const pm = rf.clone().multiply(trM(0, -0.34, 0.02)).multiply(rotM(Math.PI / 2, 0, 0));
      if (A === 'paddle') pm.multiply(new THREE.Matrix4().makeScale(0.6, 0.6, 7.5));
      this.put('prop', pm, A === 'paddle' ? 0xf0f0f0 : L.prop);
    }
    // legs
    const leg = (side, th, kn, out) => {
      const tm = pelvis.clone().multiply(trM(side * 0.1, -0.08, 0)).multiply(rotM(-th, 0, side * out));
      this.put('thigh', tm, L.pants);
      const sm = tm.clone().multiply(trM(0, -0.43, 0)).multiply(rotM(kn, 0, 0));
      this.put('shin', sm, L.legs);
      const fm = sm.clone().multiply(trM(0, -0.43, 0)).multiply(rotM(-kn + th * 0.6 * (A === 'drive' || A === 'sit' ? 0 : 1) , 0, 0));
      this.put('foot', fm, L.shoes);
    };
    leg(-1, lThigh, lKnee, lThighOut);
    leg(1, rThigh, rKnee, rThighOut);
  }
}

// Shared locomotion helper: advance the gait phase from ground speed
export function stepGait(h, speed, dt) {
  const A = speed < 0.2 ? 'idle' : speed < 2.6 ? 'walk' : speed < 6.2 ? 'run' : 'sprint';
  const stride = A === 'walk' ? 0.75 : A === 'run' ? 1.15 : 1.35;
  if (A === 'idle') h.phase = (h.phase || 0) + dt * 2;
  else h.phase = (h.phase || 0) + (speed / stride) * dt * 1.6;
  h.blend = lerp(h.blend ?? 1, A === 'idle' ? 0 : 1, 1 - Math.exp(-10 * dt));
  return A;
}
