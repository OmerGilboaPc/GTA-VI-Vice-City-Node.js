import { WorldData } from '../src/world/WorldData.js';
const w = new WorldData();
const B = w.L.buildings;
const by = {};
for (const b of B) { const k = b.district + ':' + b.shape; (by[k] ||= []).push(b); }
for (const [k, a] of Object.entries(by).sort()) { const q = (f) => { const v = a.map(f).sort((x, y) => x - y); return `${v[0].toFixed(0)}/${v[v.length >> 1].toFixed(0)}/${v[v.length - 1].toFixed(0)}`; };
  console.log(k.padEnd(22), String(a.length).padStart(4), 'w', q((b) => b.w), 'd', q((b) => b.d), 'h', q((b) => b.h), 'h/minwd', q((b) => b.h / Math.min(b.w, b.d))); }
console.log('total', B.length);
