import { WorldData } from '../src/world/WorldData.js';
const t0 = Date.now(); const w = new WorldData(); console.log('gen ms', Date.now() - t0);
const m = w.L.buildings.filter((b) => b.shape === 'model');
const by = {}; for (const b of m) { by[b.model.id] = (by[b.model.id] || 0) + 1; }
const bd = {}; for (const b of m) { bd[b.district] = (bd[b.district] || 0) + 1; }
console.log(m.length, by, bd);
let tris = 0; const T = Object.fromEntries((await import('../src/world/models/manifest.js')).MODELS.map((x) => [x.id, x.tris])); for (const b of m) tris += T[b.model.id]; console.log('total model tris', tris);
