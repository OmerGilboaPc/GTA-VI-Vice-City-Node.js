// Renders the whole state of Solara into a stylised map image (used by minimap and pause map).
import { WORLD } from '../world/gen/layout.js';
import { GROUND, WATER } from '../world/gen/terrain.js';

export const MAP_SCALE = 0.25; // pixels per meter

export function buildMapImage(world) {
  const W = Math.round((WORLD.maxX - WORLD.minX) * MAP_SCALE), H = Math.round((WORLD.maxZ - WORLD.minZ) * MAP_SCALE);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  const T = world.T;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wx = WORLD.minX + x / MAP_SCALE, wz = WORLD.minZ + y / MAP_SCALE;
    const k = world.idx(wx, wz), h = T.height[k];
    let r, g, b;
    if (h < 0) {
      const d = Math.min(1, -h / 22);
      const wt = T.waterType[k];
      if (wt === WATER.swamp) { r = 58; g = 92; b = 80; }
      else { r = 40 - d * 22; g = 150 - d * 85; b = 170 - d * 40; }
    } else {
      const gr = T.ground[k];
      if (gr === GROUND.sand) { r = 232; g = 214; b = 168; }
      else if (gr === GROUND.pavement || gr === GROUND.tarmac) { r = 66; g = 64; b = 78; }
      else if (gr === GROUND.mud) { r = 64; g = 88; b = 52; }
      else if (gr === GROUND.dryGrass) { r = 128; g = 130; b = 80; }
      else { r = 72; g = 112; b = 62; }
    }
    const i = (y * W + x) * 4;
    img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tx = (x) => (x - WORLD.minX) * MAP_SCALE, tz = (z) => (z - WORLD.minZ) * MAP_SCALE;
  // parcels
  for (const p of world.L.parcels) {
    ctx.fillStyle = p.kind === 'park' || p.kind === 'golf' ? '#4f8f48' : p.kind === 'court' ? '#3a6aa0' : '#55535f';
    ctx.fillRect(tx(p.r[0]), tz(p.r[1]), (p.r[2] - p.r[0]) * MAP_SCALE, (p.r[3] - p.r[1]) * MAP_SCALE);
  }
  // buildings
  for (const b of world.L.buildings) {
    const t = Math.min(1, b.h / 150);
    ctx.fillStyle = `rgb(${110 + t * 60},${104 + t * 50},${128 + t * 60})`;
    ctx.fillRect(tx(b.x - b.w / 2), tz(b.z - b.d / 2), b.w * MAP_SCALE, b.d * MAP_SCALE);
  }
  // roads (wider ones on top)
  const order = ['service', 'rural', 'street', 'avenue', 'causeway', 'highway'];
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const pass of [0, 1]) for (const type of order) for (const r of world.R.roads) {
    if (r.type !== type) continue;
    ctx.strokeStyle = pass === 0 ? '#1d1b26' : type === 'highway' ? '#f0c060' : type === 'causeway' ? '#e8d8a0' : type === 'avenue' ? '#f4f0ea' : '#d8d4d0';
    ctx.lineWidth = Math.max(1.4, r.width * MAP_SCALE * (pass === 0 ? 1.25 : 0.85));
    ctx.beginPath();
    const P = r.pts;
    for (let i = 0; i < P.length; i += 3) { if (i === 0) ctx.moveTo(tx(P[i]), tz(P[i + 2])); else ctx.lineTo(tx(P[i]), tz(P[i + 2])); }
    ctx.stroke();
  }
  return { canvas: cv, W, H, tx, tz };
}

export const BLIPS = {
  store: { c: '#7fe07f', g: '$' }, clothes: { c: '#ff8ad0', g: 'T' }, customs: { c: '#ffb040', g: '⚙' }, guns: { c: '#ff5050', g: '✦' },
  hospital: { c: '#ff6060', g: '+' }, police: { c: '#5a8aff', g: '★' }, bar: { c: '#c080ff', g: '♪' }, arcade: { c: '#40e0ff', g: '◆' },
  pizza: { c: '#ffa040', g: 'P' }, taxi: { c: '#ffd020', g: 'T' }, gym: { c: '#e0e0e0', g: 'G' }, gas: { c: '#50d090', g: '⛽' },
  court: { c: '#ff9050', g: '●' }, marina: { c: '#40c0ff', g: '⚓' }, seaplane: { c: '#40c0ff', g: '✈' }, beachRental: { c: '#40e0d0', g: '≈' },
  pier: { c: '#a0d0ff', g: '⚓' }, heliport: { c: '#e0e0e0', g: 'H' }, airport: { c: '#e0e0e0', g: '✈' }, speedway: { c: '#ff4040', g: '⚑' },
  property: { c: '#40ff80', g: '⌂' }, mission: { c: '#ffd700', g: '!' }, race: { c: '#ff40a0', g: '⚑' }, job: { c: '#60ff60', g: '✚' },
  activity: { c: '#ff70ff', g: '◎' }, waypoint: { c: '#ff40c0', g: '▼' }, safehouse: { c: '#40ff80', g: '⌂' },
};
