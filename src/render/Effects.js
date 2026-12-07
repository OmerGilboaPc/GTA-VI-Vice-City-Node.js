// GPU particle pool (sparks, muzzle flashes, fire, smoke, splashes, explosions) + bullet tracers.
import * as THREE from 'three';

const MAX = 4000;

export class Effects {
  constructor(scene) {
    this.n = 0;
    this.pos = new Float32Array(MAX * 3); this.vel = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 4); this.size = new Float32Array(MAX); this.life = new Float32Array(MAX); this.max = new Float32Array(MAX);
    this.grav = new Float32Array(MAX); this.grow = new Float32Array(MAX); this.kind = new Float32Array(MAX);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aKind = new THREE.BufferAttribute(this.kind, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('pcol', this.aCol); g.setAttribute('psize', this.aSize); g.setAttribute('pkind', this.aKind);
    g.setDrawRange(0, 0);
    const mat = (blending) => new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute vec4 pcol; attribute float psize; attribute float pkind; varying vec4 vCol; varying float vKind;
        uniform float uScale;
        void main(){ vCol = pcol; vKind = pkind; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = clamp(psize * uScale / max(-mv.z, 0.5), 1.0, 300.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec4 vCol; varying float vKind;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c) * 2.0; if (d > 1.0) discard;
          float a = vKind > 0.5 ? (1.0 - d * d) * 0.6 : pow(1.0 - d, 1.6);
          gl_FragColor = vec4(vCol.rgb * (vKind > 0.5 ? 1.0 : a), vCol.a * a); }`,
      transparent: true, depthWrite: false, blending,
    });
    // additive (fire/sparks) and normal (smoke) passes share the same buffers
    this.addPts = new THREE.Points(g, mat(THREE.AdditiveBlending));
    this.smokePts = new THREE.Points(g, mat(THREE.NormalBlending));
    this.addPts.frustumCulled = false; this.smokePts.frustumCulled = false;
    // the smoke material renders only kind==1, additive only kind==0 (via alpha trick)
    this.addPts.material.fragmentShader = this.addPts.material.fragmentShader.replace('if (d > 1.0) discard;', 'if (d > 1.0 || vKind > 0.5) discard;');
    this.smokePts.material.fragmentShader = this.smokePts.material.fragmentShader.replace('if (d > 1.0) discard;', 'if (d > 1.0 || vKind < 0.5) discard;');
    this.smokePts.renderOrder = 3; this.addPts.renderOrder = 4;
    scene.add(this.smokePts); scene.add(this.addPts);
    this.geo = g;
    // tracers
    this.tracers = [];
    const tg = new THREE.BufferGeometry();
    this.tPos = new Float32Array(200 * 6);
    tg.setAttribute('position', new THREE.BufferAttribute(this.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tLines = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tLines.frustumCulled = false;
    scene.add(this.tLines);
    // flash light for explosions / muzzle
    this.flash = new THREE.PointLight(0xffa040, 0, 40, 2);
    scene.add(this.flash);
    this.flashT = 0;
  }

  emit(x, y, z, vx, vy, vz, r, g, b, a, size, life, grav = 0, grow = 0, kind = 0) {
    if (this.n >= MAX) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a;
    this.size[i] = size; this.life[i] = life; this.max[i] = life; this.grav[i] = grav; this.grow[i] = grow; this.kind[i] = kind;
  }

  sparks(p, n = 10, color = [1, 0.75, 0.3]) {
    for (let i = 0; i < n; i++) this.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 8, Math.random() * 6, (Math.random() - 0.5) * 8, color[0] * 3, color[1] * 3, color[2] * 3, 1, 0.12, 0.3 + Math.random() * 0.3, 18);
  }
  blood(p, n = 8) {
    for (let i = 0; i < n; i++) this.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3, 0.5, 0.02, 0.02, 1, 0.12, 0.5, 14, 0, 1);
  }
  muzzle(p, dir) {
    this.emit(p.x + dir.x * 0.15, p.y + dir.y * 0.15, p.z + dir.z * 0.15, 0, 0, 0, 4, 2.6, 1.2, 1, 0.5, 0.05);
    this.flash.position.copy(p); this.flash.intensity = Math.max(this.flash.intensity, 30); this.flash.distance = 14; this.flashT = 0.05;
  }
  dust(p, n = 6, c = [0.6, 0.55, 0.5]) {
    for (let i = 0; i < n; i++) this.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2, c[0], c[1], c[2], 0.5, 0.6, 0.8 + Math.random() * 0.6, -0.5, 1.5, 1);
  }
  splash(p, v = 4) {
    const n = Math.min(60, 10 + v * 4);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = Math.random() * v * 0.6; this.emit(p.x, p.y + 0.2, p.z, Math.cos(a) * s, 2 + Math.random() * v, Math.sin(a) * s, 0.85, 0.95, 1.0, 0.8, 0.35, 0.8 + Math.random() * 0.4, 14, 0.6, 1); }
  }
  wake(p, dir, speed) {
    if (Math.random() > Math.min(1, speed / 8)) return;
    for (const s of [-1, 1]) this.emit(p.x + dir.z * s * 1.2, p.y + 0.1, p.z - dir.x * s * 1.2, dir.z * s * 1.5, 0.6 + Math.random(), -dir.x * s * 1.5, 0.92, 0.97, 1.0, 0.7, 0.5, 1.2, 4, 1.2, 1);
  }
  explosion(p, r = 8) {
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * 6.28, e = Math.random() * 1.4, s = 4 + Math.random() * r;
      this.emit(p.x, p.y + 0.5, p.z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 2, Math.sin(a) * Math.cos(e) * s, 4, 1.6 + Math.random(), 0.3, 1, 1.6 + Math.random() * 1.5, 0.5 + Math.random() * 0.5, -2, 3);
    }
    for (let i = 0; i < 40; i++) this.emit(p.x + (Math.random() - 0.5) * 3, p.y + Math.random() * 2, p.z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 2 + Math.random() * 4, (Math.random() - 0.5) * 3, 0.12, 0.1, 0.1, 0.85, 2.5, 3 + Math.random() * 3, -0.6, 3, 1);
    this.sparks(p, 40);
    this.flash.position.copy(p); this.flash.position.y += 2; this.flash.intensity = 4000; this.flash.distance = 80; this.flashT = 0.6;
  }
  fire(p, s = 1) {
    this.emit(p.x + (Math.random() - 0.5) * s, p.y + Math.random() * 0.3, p.z + (Math.random() - 0.5) * s, 0, 1.5 + Math.random() * 2, 0, 3.5, 1.3, 0.25, 1, 0.6 * s + Math.random() * 0.4, 0.5 + Math.random() * 0.4, -1, -0.6);
    if (Math.random() < 0.4) this.emit(p.x, p.y + 1, p.z, (Math.random() - 0.5), 2 + Math.random() * 2, (Math.random() - 0.5), 0.08, 0.08, 0.08, 0.6, 1.2 * s, 2.5, -0.3, 2, 1);
  }
  tracer(a, b) { this.tracers.push({ a: a.clone(), b: b.clone(), t: 0.06 }); }

  update(dt) {
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      const l = this.life[i] - dt;
      if (l <= 0) continue;
      const k = w;
      if (k !== i) {
        for (let c = 0; c < 3; c++) { this.pos[k * 3 + c] = this.pos[i * 3 + c]; this.vel[k * 3 + c] = this.vel[i * 3 + c]; }
        for (let c = 0; c < 4; c++) this.col[k * 4 + c] = this.col[i * 4 + c];
        this.size[k] = this.size[i]; this.max[k] = this.max[i]; this.grav[k] = this.grav[i]; this.grow[k] = this.grow[i]; this.kind[k] = this.kind[i];
      }
      this.life[k] = l;
      this.vel[k * 3 + 1] -= this.grav[k] * dt;
      const drag = Math.exp(-1.2 * dt);
      this.vel[k * 3] *= drag; this.vel[k * 3 + 2] *= drag;
      this.pos[k * 3] += this.vel[k * 3] * dt; this.pos[k * 3 + 1] += this.vel[k * 3 + 1] * dt; this.pos[k * 3 + 2] += this.vel[k * 3 + 2] * dt;
      this.size[k] = Math.max(0.01, this.size[k] + this.grow[k] * dt);
      const fade = l / this.max[k];
      this.col[k * 4 + 3] = Math.min(this.col[k * 4 + 3], fade * 1.5);
      w++;
    }
    this.n = w;
    this.geo.setDrawRange(0, this.n);
    this.aPos.needsUpdate = true; this.aCol.needsUpdate = true; this.aSize.needsUpdate = true; this.aKind.needsUpdate = true;
    // tracers
    let ti = 0;
    this.tracers = this.tracers.filter((t) => (t.t -= dt) > 0);
    for (const t of this.tracers.slice(0, 200)) { this.tPos.set([t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z], ti * 6); ti++; }
    this.tLines.geometry.setDrawRange(0, ti * 2);
    this.tLines.geometry.attributes.position.needsUpdate = true;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.intensity = 0; else this.flash.intensity *= 0.85; }
  }
}
