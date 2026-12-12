import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { WorldData } from '../src/world/WorldData.js';
import { GeoBuilder } from '../src/world/buildings/GeoBuilder.js';
import { buildShell, buildDetail, buildingMaterials } from '../src/world/buildings/BuildingFactory.js';
import { edgeWindows } from '../src/world/buildings/facadeLayout.js';
import { MATERIALS } from '../src/world/materials/manifest.js';

const w = new WorldData();
const procedural = w.L.buildings.filter((b) => b.shape !== 'model');
const sample = procedural.filter((_, i) => i % 23 === 0);

describe('building materials', () => {
  it('ships every material texture', () => {
    for (const m of MATERIALS) for (const k of ['a', 'n', 'r']) expect(fs.existsSync(`public/materials/${m.key}_${k}.webp`)).toBe(true);
  });
  it('gives every procedural building a wall and roof material', () => {
    for (const b of sample) {
      const [wall, roof] = buildingMaterials(b);
      expect(wall).toBeLessThan(MATERIALS.length);
      expect(roof).toBeLessThan(MATERIALS.length);
    }
  });
});

describe('facade layout', () => {
  it('keeps every window inside its face (no window wraps a corner)', () => {
    let n = 0;
    for (const b of sample) {
      const gb = new GeoBuilder(); gb.edges = [];
      buildShell(gb, b);
      for (const e of gb.edges) {
        if (!e.aligned) continue;
        const lo = Math.min(e.uA, e.uB) - 1e-3, hi = Math.max(e.uA, e.uB) + 1e-3;
        for (const win of edgeWindows(e)) {
          expect(Math.min(win.u0, win.u1)).toBeGreaterThanOrEqual(lo);
          expect(Math.max(win.u0, win.u1)).toBeLessThanOrEqual(hi);
          expect(win.v1).toBeGreaterThan(win.v0);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(500);
  });
});

describe('3D facade kit', () => {
  const tris = (b, kit) => { const g = new GeoBuilder(); buildDetail(g, b, kit); return g.idx.length / 3; };
  it('is deterministic', () => {
    for (const b of sample.slice(0, 40)) expect(tris(b, 2)).toBe(tris(b, 2));
  });
  it('adds detail, more at the full level, within a per-building budget', () => {
    let added = 0;
    for (const b of sample) {
      const t0 = tris(b, 0), t1 = tris(b, 1), t2 = tris(b, 2);
      expect(t1).toBeGreaterThanOrEqual(t0);
      expect(t2).toBeGreaterThanOrEqual(t1);
      expect(t2 - t0).toBeLessThan(30000);
      added += t2 - t0;
    }
    expect(added / sample.length).toBeGreaterThan(100);
  });
});

describe('Art Deco hotels', () => {
  const deco = w.L.buildings.filter((b) => b.shape === 'deco');
  it('splits long frontages into hotels that stay inside the lot', async () => {
    const { decoHotels } = await import('../src/world/buildings/BuildingFactory.js');
    let multi = 0;
    for (const b of deco) {
      const hs = decoHotels(b);
      if (hs.length > 1) multi++;
      for (const s of hs) {
        expect(Math.abs(s.x - b.x) + s.w / 2).toBeLessThanOrEqual(b.w / 2 + 1e-6);
        expect(Math.abs(s.z - b.z) + s.d / 2).toBeLessThanOrEqual(b.d / 2 + 1e-6);
        expect(s.h).toBeLessThanOrEqual(b.h + b.floorH + 1e-6);
        expect(['classic', 'tower', 'streamline', 'ziggurat', 'corner']).toContain(s.variant);
        expect(s.hotelName).toBeTruthy();
      }
    }
    expect(multi).toBeGreaterThan(20);
  });
  it('builds deterministic shells with facade faces and a sign per hotel', () => {
    for (const b of deco.slice(0, 60)) {
      const a = new GeoBuilder(); a.edges = []; buildShell(a, b);
      const c = new GeoBuilder(); buildShell(c, b);
      expect(a.idx.length).toBe(c.idx.length);
      expect(a.edges.length).toBeGreaterThan(3);
      expect(b._signs.length).toBe(b._hotels.length);
    }
  });
});

describe('rounded towers and warehouses', () => {
  it('give every warehouse a known variant and build deterministic shells', async () => {
    const { warehouseVariant } = await import('../src/world/buildings/BuildingFactory.js');
    const seen = new Set();
    for (const b of w.L.buildings.filter((b) => b.shape === 'warehouse' || b.shape === 'rounded' || b.shape === 'ellipse').slice(0, 200)) {
      if (b.shape === 'warehouse') { const v = warehouseVariant(b); expect(['saw', 'barrel', 'gable', 'office']).toContain(v); seen.add(v); }
      const a = new GeoBuilder(); a.edges = []; buildShell(a, b);
      const c = new GeoBuilder(); buildShell(c, b);
      expect(a.idx.length).toBe(c.idx.length);
      expect(a.edges.length).toBeGreaterThan(0);
    }
    expect(seen.size).toBe(4);
  });
});

describe('condos and terraced towers', () => {
  it('use every slab, wave, stepped and tiered variant and build sound, deterministic shells', async () => {
    const { condoVariant } = await import('../src/world/buildings/BuildingFactory.js');
    const want = { slab: ['classic', 'staggered', 'roundend', 'setback'], wave: ['classic', 'twist', 'pinwheel', 'tapered'], stepped: ['classic', 'ziggurat', 'pyramid'], tiered: ['classic', 'rotated', 'offset'] };
    const seen = {};
    for (const b of w.L.buildings.filter((b) => want[b.shape])) {
      const v = condoVariant(b);
      expect(want[b.shape]).toContain(v);
      (seen[b.shape] ||= new Set()).add(v);
      if (v === 'twist') expect(Math.abs(b.w - b.d)).toBeLessThan(6);
      const a = new GeoBuilder(); a.edges = []; buildShell(a, b);
      const c = new GeoBuilder(); buildShell(c, b);
      expect(a.idx.length).toBe(c.idx.length);
      expect(a.edges.length).toBeGreaterThan(0);
      expect(a.pos.every(Number.isFinite)).toBe(true);
      // nothing pokes far out of the lot (balconies may overhang a few metres)
      for (let i = 0; i < a.pos.length; i += 3) {
        expect(Math.abs(a.pos[i] - b.x)).toBeLessThan(b.w / 2 + 5);
        expect(Math.abs(a.pos[i + 2] - b.z)).toBeLessThan(b.d / 2 + 5);
      }
    }
    for (const [shape, list] of Object.entries(want)) expect([...seen[shape]].sort()).toEqual([...list].sort());
  });
});

describe('glass towers and box offices', () => {
  it('build every glass tower variant inside its lot, deterministically', async () => {
    const { glassVariant, GLASS_VARIANTS } = await import('../src/world/buildings/BuildingFactory.js');
    const seen = new Set();
    for (const b of w.L.buildings.filter((b) => b.shape === 'glass')) {
      const v = glassVariant(b); expect(GLASS_VARIANTS).toContain(v); seen.add(v);
      expect(b.w).toBeLessThanOrEqual(b.lotW + 1e-6); expect(b.d).toBeLessThanOrEqual(b.lotD + 1e-6);
      const a = new GeoBuilder(); a.edges = []; buildShell(a, b);
      const c = new GeoBuilder(); buildShell(c, b);
      expect(a.idx.length).toBe(c.idx.length);
      expect(a.edges.length).toBeGreaterThan(0);
      expect(a.pos.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < a.pos.length; i += 3) {
        expect(Math.abs(a.pos[i] - b.x)).toBeLessThan(b.w / 2 + 0.6);
        expect(Math.abs(a.pos[i + 2] - b.z)).toBeLessThan(b.d / 2 + 0.6);
      }
    }
    expect([...seen].sort()).toEqual([...GLASS_VARIANTS].sort());
  });
  it('give box offices every massing and keep the ground floor on the footprint', async () => {
    const { officeVariant, officeSunshade, OFFICE_VARIANTS } = await import('../src/world/buildings/BuildingFactory.js');
    const seen = new Set(); let sun = 0;
    for (const b of w.L.buildings.filter((b) => b.shape === 'box' && b.h > 14)) {
      const v = officeVariant(b); expect(OFFICE_VARIANTS).toContain(v); seen.add(v);
      if (officeSunshade(b)) sun++;
      const a = new GeoBuilder(); buildShell(a, b);
      const d = new GeoBuilder(); buildDetail(d, b, 2);
      expect(a.pos.every(Number.isFinite) && d.pos.every(Number.isFinite)).toBe(true);
      // something reaches every lot corner at street level (podium lots and cut-corner plans excepted)
      if (!(b.podiumH > 0 && b.h > 40) && !['twist', 'chamfer', 'octagon'].includes(v)) {
        let hit = 0;
        for (let i = 0; i < a.pos.length; i += 3) if (a.pos[i + 1] < b.y0 + 2 && Math.abs(Math.abs(a.pos[i] - b.x) - b.w / 2) < 0.05 && Math.abs(Math.abs(a.pos[i + 2] - b.z) - b.d / 2) < 0.05) hit++;
        expect(hit).toBeGreaterThanOrEqual(4);
      }
    }
    expect([...seen].sort()).toEqual([...OFFICE_VARIANTS].sort());
    expect(sun).toBeGreaterThan(50);
  });
});

describe('house styles, yards and shop strips', () => {
  it('styles every house without moving or resizing it', async () => {
    const { HOUSE_STYLES } = await import('../src/world/gen/houseStyles.js');
    const houses = w.L.buildings.filter((b) => b.shape === 'house');
    const seen = new Set(houses.map((b) => b.houseStyle));
    expect([...seen].sort()).toEqual([...HOUSE_STYLES].sort());
    // the post-pass only sets style fields: a second world must match lot for lot
    const w2 = new WorldData();
    const h2 = w2.L.buildings.filter((b) => b.shape === 'house');
    expect(h2.length).toBe(houses.length);
    for (let i = 0; i < houses.length; i += 7) {
      for (const k of ['x', 'z', 'w', 'd', 'h', 'y0', 'houseStyle', 'roof']) expect(h2[i][k]).toEqual(houses[i][k]);
    }
    for (const b of houses) {
      if (b.houseStyle === 'ranch') expect(b.h).toBeLessThanOrEqual(4.5);
      if (b.houseStyle === 'conch') expect(b.district).toBe('keys');
    }
  });
  it('builds finite houses and keeps yards inside their lots', async () => {
    const { houseYard } = await import('../src/world/buildings/HouseYard.js');
    let n = 0;
    for (const b of w.L.buildings.filter((b) => b.shape === 'house')) {
      if (n++ % 5) continue;
      const a = new GeoBuilder(); buildShell(a, b);
      const d = new GeoBuilder(); buildDetail(d, b, 2);
      expect(a.pos.every(Number.isFinite) && d.pos.every(Number.isFinite)).toBe(true);
      if (!b.lot) continue;
      const y = new GeoBuilder(); houseYard(y, b, { addBox() {} });
      const [x0, z0, x1, z1] = b.lot;
      for (let i = 0; i < y.pos.length; i += 3) {
        expect(y.pos[i]).toBeGreaterThan(x0 - 0.25); expect(y.pos[i]).toBeLessThan(x1 + 0.25);
        expect(y.pos[i + 2]).toBeGreaterThan(z0 - 0.25); expect(y.pos[i + 2]).toBeLessThan(z1 + 0.25);
      }
    }
   }, 60000);
  it('splits shop strips into storefronts that tile the frontage, under the lot height', async () => {
    const { shopUnits, shopSigns, PARAPETS } = await import('../src/world/buildings/BuildingFactory.js');
    const { NAMES } = await import('../src/config/names.js');
    let strips = 0, arcades = 0; const parapets = new Set();
    for (const b of w.L.buildings) {
      const S = shopUnits(b); if (!S) continue;
      strips++; if (S.arcade) arcades++;
      expect(S.units[0].u0).toBeCloseTo(-S.F / 2, 6);
      expect(S.units[S.units.length - 1].u1).toBeCloseTo(S.F / 2, 6);
      for (let i = 0; i < S.units.length; i++) {
        const u = S.units[i];
        if (i) expect(u.u0).toBeCloseTo(S.units[i - 1].u1, 6);
        expect(u.h).toBeLessThanOrEqual(b.h + 1e-9);
        parapets.add(u.parapet);
      }
      for (const sg of shopSigns(b)) { expect(NAMES.shops[sg.name]).toBeTruthy(); expect(Number.isFinite(sg.x + sg.y + sg.z)).toBe(true); }
      const a = new GeoBuilder(); buildShell(a, b);
      let hit = 0;
      for (let i = 0; i < a.pos.length; i += 3) if (a.pos[i + 1] < b.y0 + 2 && Math.abs(Math.abs(a.pos[i] - b.x) - b.w / 2) < 0.05 && Math.abs(Math.abs(a.pos[i + 2] - b.z) - b.d / 2) < 0.05) hit++;
      expect(hit).toBeGreaterThanOrEqual(4);
    }
    expect(strips).toBeGreaterThan(400);
    expect(arcades).toBeGreaterThan(50);
    expect([...parapets].sort()).toEqual([...PARAPETS].sort());
  });
});
