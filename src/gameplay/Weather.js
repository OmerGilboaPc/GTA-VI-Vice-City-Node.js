// Dynamic weather: clear → cloudy → rain → storm cycles, rain streaks around the camera,
// wet roads (G.uWet), lightning flashes with thunder, wind, bigger waves in storms.
import * as THREE from 'three';
import { G } from '../render/globals.js';
import { damp, clamp } from '../core/math.js';

const TYPES = {
  clear: { cloud: 0.2, storm: 0, rain: 0, wind: 0.2, waves: 1 },
  cloudy: { cloud: 0.6, storm: 0.25, rain: 0, wind: 0.5, waves: 1.3 },
  rain: { cloud: 0.8, storm: 0.6, rain: 0.7, wind: 0.6, waves: 1.5 },
  storm: { cloud: 0.95, storm: 0.95, rain: 1, wind: 1, waves: 2.2 },
};
const NEXT = { clear: ['clear', 'clear', 'cloudy'], cloudy: ['clear', 'rain', 'cloudy'], rain: ['cloudy', 'storm', 'clear'], storm: ['rain'] };
const N = 3000, BOX = 40;

export class Weather {
  constructor(game) {
    this.game = game;
    this.type = 'clear';
    this.cloud = 0.25; this.storm = 0; this.rain = 0; this.wind = 0.2; this.wet = 0;
    this.timer = 300 + Math.random() * 300;
    this.flashT = 0; this.boltT = 8;
    // rain streaks
    const pos = new Float32Array(N * 6);
    this.drops = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { this.drops[i * 3] = (Math.random() - 0.5) * BOX * 2; this.drops[i * 3 + 1] = Math.random() * BOX; this.drops[i * 3 + 2] = (Math.random() - 0.5) * BOX * 2; }
    const g = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.attr);
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xb8c8dc, transparent: true, opacity: 0, depthWrite: false }));
    this.lines.frustumCulled = false; this.lines.renderOrder = 5;
    game.scene.add(this.lines);
    // lightning lights the whole scene from the direction of the strike
    this.bolt = new THREE.DirectionalLight(0xc8d6ff, 0);
    game.scene.add(this.bolt, this.bolt.target);
  }
  get raining() { return this.rain > 0.2; }
  set(type, instant = false) {
    if (!TYPES[type]) return;
    this.type = type; this.timer = 240 + Math.random() * 360;
    if (instant) { const t = TYPES[type]; this.cloud = t.cloud; this.storm = t.storm; this.rain = t.rain; this.wind = t.wind; this.wet = t.rain > 0 ? 1 : 0; }
  }
  update(dt) {
    const g = this.game;
    if (!this.locked) this.timer -= dt;
    if (this.timer <= 0) { const opts = NEXT[this.type]; this.set(opts[Math.floor(Math.random() * opts.length)]); }
    const T = TYPES[this.type];
    this.cloud = damp(this.cloud, T.cloud, 0.08, dt); this.storm = damp(this.storm, T.storm, 0.08, dt);
    this.rain = damp(this.rain, T.rain, 0.15, dt); this.wind = damp(this.wind, T.wind, 0.1, dt);
    this.wet = this.rain > 0.1 ? Math.min(1, this.wet + dt * 0.05 * this.rain) : Math.max(0, this.wet - dt * 0.004);
    G.uWet.value = this.wet;
    G.uWaveAmp.value = damp(G.uWaveAmp.value, T.waves, 0.1, dt);
    const su = g.sky.uniforms; su.uCloud.value = this.cloud; su.uStorm.value = this.storm;
    // lightning
    if (this.type === 'storm') {
      this.boltT -= dt;
      if (this.boltT <= 0) {
        this.boltT = 6 + Math.random() * 14; this.flashT = 0.35;
        const a = Math.random() * Math.PI * 2; this.boltDir = [Math.cos(a), 0.7 + Math.random() * 0.3, Math.sin(a)];
        const dist = 300 + Math.random() * 2000;
        setTimeout(() => g.audio?.sfx('explosion', { x: g.camera.position.x + dist * 0.02, y: g.camera.position.y, z: g.camera.position.z }), dist / 340 * 1000);
      }
    }
    if (this.flashT > 0) this.flashT -= dt;
    const flash = this.flashT > 0 ? (Math.sin(this.flashT * 60) > 0 ? 0.35 : 0.08) * (this.flashT / 0.35) : 0;
    g.gfx.grade.uniforms.uFlash.value = Math.max(g.gfx.grade.uniforms.uFlash.value * 0.8, flash);
    g.gfx.grade.uniforms.uRain.value = g.player.vehicle && g.player.vehicle.type === 'car' ? this.rain * 0.6 : this.rain;
    G.uRain.value = this.rain;
    const c0 = g.camera.position, bd = this.boltDir || [0.3, 1, 0.2];
    this.bolt.position.set(c0.x + bd[0] * 500, c0.y + bd[1] * 500, c0.z + bd[2] * 500); this.bolt.target.position.copy(c0); this.bolt.target.updateMatrixWorld();
    this.bolt.intensity = flash * 14;
    // rain streaks follow the camera; indoors/under water hide them
    const cam = g.camera.position;
    const vis = this.rain > 0.02 && cam.y > -0.5 && cam.y < 400;
    this.lines.visible = vis;
    if (!vis) return;
    this.lines.material.opacity = clamp(this.rain * 0.55, 0, 0.55);
    this.lines.material.color.setRGB(0.72, 0.78, 0.86).multiplyScalar(1 - G.uNight.value * 0.6); // streaks catch less light at night
    const n = Math.floor(N * this.rain), p = this.attr.array, d = this.drops;
    const fall = 26 * dt, wx = this.wind * 4, len = 0.9;
    for (let i = 0; i < n; i++) {
      let y = d[i * 3 + 1] - fall; if (y < -2) y += BOX;
      d[i * 3 + 1] = y;
      let x = d[i * 3] + wx * dt; if (x > BOX) x -= BOX * 2; d[i * 3] = x;
      const z = d[i * 3 + 2];
      // wrap around camera so the box never "slides"
      const X = cam.x + x;
      const Z = cam.z + z, Y = cam.y - 10 + y;
      p[i * 6] = X; p[i * 6 + 1] = Y; p[i * 6 + 2] = Z;
      p[i * 6 + 3] = X - wx * 0.04; p[i * 6 + 4] = Y + len; p[i * 6 + 5] = Z;
    }
    this.lines.geometry.setDrawRange(0, n * 2);
    this.attr.needsUpdate = true;
  }
}
