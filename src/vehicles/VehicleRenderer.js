// Instanced rendering for all vehicles: one InstancedMesh per model, shared wheels/rotors.
import * as THREE from 'three';
import { getModels, VK } from './models.js';
import { G } from '../render/globals.js';

export function createVehicleMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.4, clearcoat: 1.0, clearcoatRoughness: 0.08 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = G.uTime; s.uniforms.uNight = G.uNight; s.uniforms.uWet = G.uWet;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float vk; varying float vKind; varying vec3 vPaint; varying vec4 vState; varying vec3 vLocal;
        #ifdef USE_INSTANCING
        attribute vec4 istate;
        #endif`)
      .replace('#include <color_vertex>', `
        vColor = vec4(color, 1.0);
        vKind = vk; vLocal = position;
        #ifdef USE_INSTANCING_COLOR
          vPaint = instanceColor;
        #else
          vPaint = vec3(0.8);
        #endif
        #ifdef USE_INSTANCING
          vState = istate;
        #else
          vState = vec4(0.0);
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform float uNight; uniform float uWet;
        varying float vKind; varying vec3 vPaint; varying vec4 vState; varying vec3 vLocal;`)
      .replace('#include <color_fragment>', `
        float kd = floor(vKind + 0.5);
        float vR = 0.3, vM = 0.4, vCC = 0.0; vec3 vE = vec3(0.0);
        vec3 base = vPaint;
        float dmg = vState.w;
        if (kd == ${VK.paint}.0) { base = vPaint; vR = 0.32; vM = 0.35; vCC = 1.0; base = mix(base, base * 0.35 + vec3(0.06), dmg * 0.6); }
        else if (kd == ${VK.glass}.0) { base = vec3(0.03, 0.04, 0.05); vR = 0.04; vM = 0.9; vCC = 0.5; }
        else if (kd == ${VK.chrome}.0) { base = vec3(0.85); vR = 0.12; vM = 1.0; }
        else if (kd == ${VK.tire}.0) { base = vec3(0.035); vR = 0.88; vM = 0.0; }
        else if (kd == ${VK.headlight}.0) { base = vec3(0.9); vR = 0.1; vM = 0.6; vE = vec3(1.0, 0.95, 0.85) * (0.08 + vState.x * 6.0); }
        else if (kd == ${VK.taillight}.0) { base = vec3(0.5, 0.02, 0.02); vR = 0.2; vM = 0.2; vE = vec3(1.0, 0.04, 0.02) * (0.1 + vState.x * 1.4 + vState.y * 5.0); }
        else if (kd == ${VK.trim}.0) { base = vec3(0.045); vR = 0.55; vM = 0.1; }
        else if (kd == ${VK.interior}.0) { base = vec3(0.03); vR = 0.9; vM = 0.0; }
        else if (kd == ${VK.color}.0) { base = vColor.rgb; vR = 0.45; vM = 0.1; vCC = 0.6; }
        else if (kd == ${VK.siren}.0) {
          float side = step(0.0, vLocal.x);
          float ph = step(0.5, fract(uTime * 2.6 + side * 0.5));
          vec3 sc = mix(vec3(1.0, 0.05, 0.05), vec3(0.1, 0.25, 1.0), side);
          base = sc * 0.4; vR = 0.2; vE = sc * vState.z * ph * 14.0;
        }
        else if (kd == ${VK.rotor}.0) { base = vec3(0.06); vR = 0.5; vM = 0.3; }
        else if (kd == ${VK.hull}.0) { base = vec3(0.1, 0.13, 0.2); vR = 0.4; vM = 0.1; vCC = 0.8; }
        diffuseColor.rgb = base;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(vR, vR * 0.4, uWet);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vM;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vE;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= vCC;');
  };
  m.customProgramCacheKey = () => 'vehicle-v1';
  return m;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
const _c = new THREE.Color();

export class VehicleRenderer {
  constructor(scene, capacity = 160) {
    this.scene = scene;
    this.mat = createVehicleMaterial();
    const lib = getModels();
    this.lib = lib;
    this.meshes = {};
    for (const [key, model] of Object.entries(lib.models)) {
      const cap = model.type === 'car' ? capacity : 24;
      const mesh = new THREE.InstancedMesh(model.geo, this.mat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      const st = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      st.setUsage(THREE.DynamicDrawUsage);
      model.geo.setAttribute('istate', st);
      mesh.userData.state = st;
      mesh.count = 0; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      scene.add(mesh);
      this.meshes[key] = mesh;
    }
    const mkParts = (geo, cap) => {
      const mesh = new THREE.InstancedMesh(geo, this.mat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(0.5), 3);
      geo.setAttribute('istate', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
      mesh.count = 0; mesh.castShadow = true; mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    };
    this.wheels = mkParts(lib.wheel, capacity * 4 + 64);
    this.rotors = mkParts(lib.rotor, 32);
    this.tailRotors = mkParts(lib.tailRotor, 32);
    this.props = mkParts(lib.prop, 48);
  }

  // vehicles: array of Vehicle objects (with .model, .obj transform data)
  update(vehicles, camPos, maxDist = 900) {
    for (const k in this.meshes) this.meshes[k].count = 0;
    this.wheels.count = 0; this.rotors.count = 0; this.tailRotors.count = 0; this.props.count = 0;
    const md2 = maxDist * maxDist;
    for (const v of vehicles) {
      if (v.hidden) continue;
      const dx = v.pos.x - camPos.x, dz = v.pos.z - camPos.z;
      if (dx * dx + dz * dz > md2) continue;
      const mesh = this.meshes[v.model];
      if (!mesh || mesh.count >= mesh.instanceMatrix.count) continue;
      const i = mesh.count++;
      _e.set(v.pitch, v.heading, v.roll, 'YXZ');
      _q.setFromEuler(_e);
      _m.compose(v.pos, _q, _s);
      mesh.setMatrixAt(i, _m);
      _c.setHex(v.color); mesh.setColorAt(i, _c);
      const st = mesh.userData.state;
      st.setXYZW(i, v.lightsOn ? 1 : 0, v.braking ? 1 : 0, v.sirenOn ? 1 : 0, Math.min(1, v.damage || 0));
      const spec = v.spec;
      if (v.type === 'car') {
        const r = spec.wheelR, hx = spec.track / 2, hz = spec.wb / 2;
        for (let w = 0; w < 4; w++) {
          const sx = w & 1 ? 1 : -1, front = w < 2;
          if (this.wheels.count >= this.wheels.instanceMatrix.count) break;
          const j = this.wheels.count++;
          _p.set(sx * hx, r + (v.wheelOffsets ? v.wheelOffsets[w] : 0), front ? hz : -hz).applyQuaternion(_q).add(v.pos);
          const wq = new THREE.Quaternion().setFromEuler(new THREE.Euler(v.wheelSpin || 0, front ? v.steerAngle || 0 : 0, 0, 'YXZ'));
          const q2 = _q.clone().multiply(wq);
          _m.compose(_p, q2, new THREE.Vector3(r * 1.35 * (spec.class === 'bus' ? 1.3 : 1), r, r));
          this.wheels.setMatrixAt(j, _m);
        }
      } else if (v.type === 'heli') {
        const s = spec.L / 11;
        _p.set(0, 2.35 * s, -0.4 * s).applyQuaternion(_q).add(v.pos);
        const rq = _q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), v.rotorAngle || 0));
        _m.compose(_p, rq, new THREE.Vector3(s, s, s)); this.rotors.setMatrixAt(this.rotors.count++, _m);
        _p.set(0.2 * s, 2.2 * s, -6.3 * s).applyQuaternion(_q).add(v.pos);
        const tq = _q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2))).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (v.rotorAngle || 0) * 3));
        _m.compose(_p, tq, new THREE.Vector3(s, s, s)); this.tailRotors.setMatrixAt(this.tailRotors.count++, _m);
      } else if (v.type === 'plane' || (v.type === 'boat' && spec.airboat)) {
        const s = v.type === 'plane' ? spec.L / 10 : 1;
        if (v.type === 'plane') _p.set(0, 1.3 * s, 4.0 * s); else _p.set(0, 0.9 + 5 * 0.035 + 1.8, -2.0);
        _p.applyQuaternion(_q).add(v.pos);
        const pq = _q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0))).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), v.rotorAngle || 0));
        _m.compose(_p, pq, new THREE.Vector3(s, s, s)); this.props.setMatrixAt(this.props.count++, _m);
      }
    }
    for (const k in this.meshes) {
      const m = this.meshes[k];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.userData.state.needsUpdate = true;
    }
    for (const m of [this.wheels, this.rotors, this.tailRotors, this.props]) m.instanceMatrix.needsUpdate = true;
  }
}
