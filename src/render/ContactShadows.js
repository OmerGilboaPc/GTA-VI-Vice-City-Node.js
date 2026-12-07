// Contact shadows: soft dark ellipses under cars and people that ground them on the road even
// where the sun's shadow map is too coarse (or off, at night). One instanced draw call.
import * as THREE from 'three';

const MAX = 160;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _surf = { y: 0, deck: false, water: false, terrain: 0 };

function blobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.45, 'rgba(0,0,0,0.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class ContactShadows {
  constructor(game) {
    this.game = game;
    this.enabled = !!game.quality.contactShadows;
    this.strength = 0.55;
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: blobTexture(), transparent: true, opacity: this.strength, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, MAX);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.count = 0;
    game.scene.add(this.mesh);
  }
  update() {
    const g = this.game, m = this.mesh;
    m.visible = this.enabled;
    if (!this.enabled) return;
    this.mat.opacity = this.strength;
    const c = g.camera.position, col = g.world.collision;
    let n = 0;
    const put = (x, y, z, heading, sx, sz, k) => {
      if (n >= MAX) return;
      _p.set(x, y + 0.04, z); _q.setFromAxisAngle(_up, heading); _s.set(sx, 1, sz);
      m.setMatrixAt(n, _m.compose(_p, _q, _s));
      n++;
    };
    for (const v of g.vehicles.list) {
      if (v.removed || v.type === 'boat') continue;
      const dx = v.pos.x - c.x, dz = v.pos.z - c.z;
      if (dx * dx + dz * dz > 140 * 140) continue;
      const s = col.surface(v.pos.x, v.pos.z, v.pos.y + 1, 400, _surf);
      if (s.water) continue;
      const h = v.pos.y - s.y;
      if (h > 25) continue;
      const fade = 1 - Math.min(1, h / 25);
      const L = (v.spec.L || 4.4) * (v.type === 'heli' || v.type === 'plane' ? 0.9 : 1.12), W = (v.spec.W || 2) * (v.type === 'plane' ? 3.5 : 1.35);
      put(v.pos.x, s.y, v.pos.z, v.heading, W * (1 + h * 0.03), L * (1 + h * 0.03), fade);
    }
    const people = g.peds.list.concat(g.wanted.officers, g.missions.hostiles);
    if (!g.player.vehicle) people.push(g.player);
    for (const p of people) {
      if (p.gone) continue;
      const dx = p.pos.x - c.x, dz = p.pos.z - c.z;
      if (dx * dx + dz * dz > 70 * 70) continue;
      const lying = p.dead || p.anim === 'dead' || p.state === 'beachLie';
      put(p.pos.x, p.pos.y, p.pos.z, p.heading || 0, lying ? 0.9 : 0.85, lying ? 2.0 : 0.85, 1);
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  }
}
