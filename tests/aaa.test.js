import { describe, it, expect } from 'vitest';
import { WorldData } from '../src/world/WorldData.js';
import { QUALITY_PRESETS } from '../src/config/quality.js';
import { tileTufts, tileBlockers } from '../src/world/GroundCover.js';
import { roadPoles } from '../src/world/StreetDressing.js';
import { isLawn } from '../src/world/lawns.js';

const w = new WorldData();

describe('AAA graphics pass', () => {
  it('has every new quality flag on every preset', () => {
    for (const [k, q] of Object.entries(QUALITY_PRESETS)) {
      for (const f of ['csm', 'csmFar', 'groundCover', 'streetDressing', 'houseYards', 'shopSigns']) expect(q, `${k}.${f}`).toHaveProperty(f);
    }
    expect(QUALITY_PRESETS.high.csm).toBeGreaterThanOrEqual(3);
    expect(QUALITY_PRESETS.low.csm).toBe(0);
  });

  it('grows grass deterministically and never on roads, buildings or pools', () => {
    const spots = [[-1824, 1600], [-29, 1470], [-1160, -1760]];
    let total = 0;
    for (const [x, z] of spots) {
      const ti = Math.floor(x / 32), tj = Math.floor(z / 32);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const a = tileTufts(w, ti + i, tj + j), b = tileTufts(w, ti + i, tj + j);
        expect(a).toEqual(b);
        total += a.length / 2;
        const x0 = (ti + i) * 32, z0 = (tj + j) * 32;
        const B = tileBlockers(w, x0, z0, x0 + 32, z0 + 32);
        for (let k = 0; k < a.length; k += 2) {
          const px = a[k], pz = a[k + 1];
          for (const r of B.rects) expect(px > r[0] && px < r[2] && pz > r[1] && pz < r[3]).toBe(false);
          for (const s of B.segs) {
            const dx = s[2] - s[0], dz = s[3] - s[1], L2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((px - s[0]) * dx + (pz - s[1]) * dz) / L2));
            expect(Math.hypot(s[0] + dx * t - px, s[1] + dz * t - pz)).toBeGreaterThanOrEqual(s[4] - 1e-6);
          }
        }
      }
    }
    expect(total).toBeGreaterThan(5000);
  }, 60000);

  it('treats house lots as lawns', () => {
    const houses = w.L.buildings.filter((b) => b.shape === 'house' && b.lot).slice(0, 200);
    for (const b of houses) {
      const [x0, z0, x1, z1] = b.lot;
      expect(isLawn(w, (x0 + x1) / 2, (z0 + z1) / 2)).toBe(true);
    }
    expect(isLawn(w, 180, -160)).toBe(false); // downtown
  });

  it('places utility poles beside neighbourhood roads, evenly, with wires between neighbours', () => {
    let n = 0;
    for (const r of w.R.roads.slice(0, 1500)) {
      const ps = roadPoles(w, r);
      expect(roadPoles(w, r)).toEqual(ps);
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        expect(Number.isFinite(p[0] + p[1] + p[2])).toBe(true);
        if (i) expect(Math.hypot(p[0] - ps[i - 1][0], p[2] - ps[i - 1][2])).toBeLessThan(60);
        n++;
      }
    }
    expect(n).toBeGreaterThan(500);
  });
});
