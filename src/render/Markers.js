// World markers: glowing light cylinders (mission / shop / checkpoint), floating diamonds,
// race rings for air races, and small collectible pickups (seashells, packages).
import * as THREE from 'three';

const CYL_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const CYL_FRAG = `uniform vec3 uColor; uniform float uTime; uniform float uOpacity; varying vec2 vUv;
  void main(){ float a = pow(1.0 - vUv.y, 1.6) * (0.55 + 0.15 * sin(uTime * 3.0 + vUv.y * 10.0));
    float band = smoothstep(0.0, 0.03, abs(fract(vUv.y * 4.0 - uTime * 0.6) - 0.5) - 0.44) * 0.35;
    gl_FragColor = vec4(uColor * (1.6 + band * 3.0), (a + band * a) * uOpacity); }`;

export class Markers {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group(); scene.add(this.group);
    this.items = new Map();
    this.cylGeo = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true); this.cylGeo.translate(0, 0.5, 0);
    this.diaGeo = new THREE.OctahedronGeometry(0.6, 0); this.diaGeo.scale(1, 1.6, 1);
    this.ringGeo = new THREE.TorusGeometry(1, 0.06, 8, 48);
    this.shellGeo = new THREE.ConeGeometry(0.28, 0.32, 9, 1); this.shellGeo.rotateX(Math.PI / 2);
    this.uTime = { value: 0 };
  }
  // kind: 'cyl' | 'ring' | 'shell' | 'diamond'
  set(id, x, y, z, opts = {}) {
    let m = this.items.get(id);
    const kind = opts.kind || 'cyl', color = new THREE.Color(opts.color ?? 0xffd23a);
    if (m && m.userData.kind !== kind) { this.remove(id); m = null; }
    if (!m) {
      m = new THREE.Group(); m.userData.kind = kind;
      if (kind === 'cyl') {
        const mat = new THREE.ShaderMaterial({ vertexShader: CYL_VERT, fragmentShader: CYL_FRAG, uniforms: { uColor: { value: color }, uTime: this.uTime, uOpacity: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
        const c = new THREE.Mesh(this.cylGeo, mat); m.add(c); m.userData.cyl = c;
        const d = new THREE.Mesh(this.diaGeo, new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(2.5) })); m.add(d); m.userData.dia = d;
      } else if (kind === 'ring') {
        const r = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(3), transparent: true, opacity: 0.9 })); m.add(r); m.userData.ring = r;
      } else if (kind === 'shell') {
        const s = new THREE.Mesh(this.shellGeo, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2, roughness: 0.3 })); m.add(s); m.userData.dia = s;
      } else {
        const d = new THREE.Mesh(this.diaGeo, new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(2.5) })); m.add(d); m.userData.dia = d;
      }
      this.group.add(m); this.items.set(id, m);
    }
    m.position.set(x, y, z);
    const r = opts.r ?? 1.6;
    if (m.userData.cyl) { m.userData.cyl.scale.set(r, opts.h ?? 2.2, r); m.userData.cyl.material.uniforms.uColor.value.copy(color); m.userData.dia.position.y = (opts.h ?? 2.2) + 1.2; m.userData.dia.visible = opts.icon !== false; }
    if (m.userData.ring) { m.userData.ring.scale.setScalar(r); m.userData.ring.rotation.y = opts.heading || 0; m.userData.ring.material.color.copy(color).multiplyScalar(3); }
    if (kind === 'diamond' && m.userData.dia) m.userData.dia.scale.setScalar(opts.scale || 1);
    m.visible = true;
    return m;
  }
  remove(id) {
    const m = this.items.get(id); if (!m) return;
    this.group.remove(m); m.traverse((o) => o.material?.dispose?.());
    this.items.delete(id);
  }
  clear(prefix) { for (const id of [...this.items.keys()]) if (!prefix || String(id).startsWith(prefix)) this.remove(id); }
  has(id) { return this.items.has(id); }
  update(dt, t, camPos) {
    this.uTime.value = t;
    for (const m of this.items.values()) {
      const d = m.userData.dia;
      if (d) { d.rotation.y = t * 2; d.position.y = (d.position.y || 0) * 0 + (m.userData.cyl ? m.userData.cyl.scale.y + 1.2 : 0.4) + Math.sin(t * 2.5) * 0.15; }
      // fade cylinders when the camera is inside them
      if (m.userData.cyl) { const dist = Math.hypot(camPos.x - m.position.x, camPos.z - m.position.z); m.userData.cyl.material.uniforms.uOpacity.value = Math.min(1, Math.max(0.2, (dist - 1) / 6)); }
      m.visible = Math.hypot(camPos.x - m.position.x, camPos.z - m.position.z) < 900;
    }
  }
}
