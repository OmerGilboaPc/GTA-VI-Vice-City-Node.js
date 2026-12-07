import { describe, it, expect } from 'vitest';
import { WorldData } from '../src/world/WorldData.js';

describe('world generation', () => {
  const w1 = new WorldData();
  it('generates a sizeable city', () => {
    console.log('timings', w1.timings);
    console.log('buildings', w1.L.buildings.length, 'roads', w1.R.roads.length, 'nodes', w1.R.nodes.length, 'veg', w1.P.veg.length / 6, 'lights', w1.P.lights.length / 5, 'pois', w1.P.pois.length, 'parked', w1.P.parked.length);
    const byD = {}; for (const b of w1.L.buildings) byD[b.district] = (byD[b.district] || 0) + 1;
    console.log(byD);
    const types = {}; for (const p of w1.P.pois) types[p.type] = (types[p.type] || 0) + 1;
    console.log(types);
    expect(w1.L.buildings.length).toBeGreaterThan(2000);
    expect(w1.R.roads.length).toBeGreaterThan(1000);
  });
  it('is deterministic', () => {
    const w2 = new WorldData();
    expect(w2.L.buildings.length).toBe(w1.L.buildings.length);
    expect(w2.L.buildings[500].h).toBe(w1.L.buildings[500].h);
    expect(w2.P.veg.length).toBe(w1.P.veg.length);
  });
  it('road graph is mostly connected', () => {
    const { nodes, roads } = w1.R;
    const seen = new Set([nodes.find((n) => n.edges.length)?.id]);
    const stack = [...seen];
    while (stack.length) {
      const n = nodes[stack.pop()];
      for (const e of n.edges) { const r = roads[e]; for (const m of [r.a, r.b]) if (!seen.has(m)) { seen.add(m); stack.push(m); } }
    }
    const used = nodes.filter((n) => n.edges.length).length;
    console.log('connected', seen.size, '/', used);
    expect(seen.size / used).toBeGreaterThan(0.85);
  });
  it('collision and surfaces work', () => {
    const s = w1.collision.surface(200, -300);
    expect(s.y).toBeGreaterThan(1);
    const sea = w1.collision.surface(3500, 0);
    expect(sea.water).toBe(true);
  });
});
