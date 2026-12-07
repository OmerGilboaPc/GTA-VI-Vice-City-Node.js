import { WorldData } from '../src/world/WorldData.js';
const w = new WorldData();
const want = [['downtown', 130, -135], ['design', 200, -1700], ['heights', 200, 900], ['deco', 1900, 300], ['midbeach', 1900, -1400]];
for (const [name, x, z] of want) {
  let best = null;
  for (const r of w.R.roads) {
    if (r.type === 'service' || r.type === 'rural') continue;
    const n = r.pts.length / 3;
    for (let i = 0; i + 4 < n; i++) {
      const ax = r.pts[i * 3], az = r.pts[i * 3 + 2], bx = r.pts[(i + 4) * 3], bz = r.pts[(i + 4) * 3 + 2];
      const d = Math.hypot(ax - x, az - z);
      if (!best || d < best.d) best = { d, ax, az, bx, bz, y: r.pts[i * 3 + 1], type: r.type };
    }
  }
  const dx = best.bx - best.ax, dz = best.bz - best.az, l = Math.hypot(dx, dz);
  console.log(name, best.type, JSON.stringify({ pos: [+best.ax.toFixed(0), +(best.y + 2.2).toFixed(1), +best.az.toFixed(0)], look: [+(best.ax + dx / l * 200).toFixed(0), best.y + 25, +(best.az + dz / l * 200).toFixed(0)] }));
}
