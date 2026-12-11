import { describe, it, expect } from 'vitest';
import { WorldData } from '../src/world/WorldData.js';
import { MODELS } from '../src/world/models/manifest.js';
import { assignModels, fitModel, modelById, PROCEDURAL } from '../src/world/gen/modelLots.js';
import fs from 'node:fs';

describe('model buildings', () => {
  const w = new WorldData();
  const placed = w.L.buildings.filter((b) => b.shape === 'model');

  it('every prototype in the manifest has a file', () => {
    for (const m of MODELS) expect(fs.existsSync(`public/models/${m.id}.glb`)).toBe(true);
  });

  it('places a few hundred prototype lots across the city core (low-poly ones become glass towers)', () => {
    const glass = w.L.buildings.filter((b) => b.shape === 'glass');
    const ids = new Set([...placed.map((b) => b.model.id), ...glass.map((b) => b.glassFrom)]);
    console.log('model buildings', placed.length, 'glass towers', glass.length, 'prototypes used', ids.size);
    expect(placed.length + glass.length).toBeGreaterThan(250);
    expect(glass.length).toBeGreaterThan(200);
    expect(ids.size).toBeGreaterThan(12);
    for (const b of placed) expect(PROCEDURAL.has(b.model.id)).toBe(false);
    for (const b of glass) { expect(PROCEDURAL.has(b.glassFrom)).toBe(true); expect(b.model).toBeUndefined(); }
    expect(placed.filter((b) => b.model.id === 'sail_hotel').length).toBe(1);
  });

  it('is deterministic', () => {
    const w2 = new WorldData();
    const p2 = w2.L.buildings.filter((b) => b.shape === 'model');
    expect(p2.length).toBe(placed.length);
    for (let i = 0; i < placed.length; i += 37) {
      expect(p2[i].model).toEqual(placed[i].model);
      expect(p2[i].h).toBe(placed[i].h);
    }
  });

  it('keeps every model inside its original lot, with bounds matching the scaled model', () => {
    for (const b of placed) {
      expect(b.w).toBeLessThanOrEqual(b.lotW + 1e-6);
      expect(b.d).toBeLessThanOrEqual(b.lotD + 1e-6);
      const m = modelById[b.model.id];
      const quarter = Math.abs(Math.sin(b.model.rot)) > 0.5;
      const wx = (quarter ? m.d * b.model.sz : m.w * b.model.sx), dz = (quarter ? m.w * b.model.sx : m.d * b.model.sz);
      expect(wx).toBeCloseTo(b.w, 4);
      expect(dz).toBeCloseTo(b.d, 4);
      expect(m.h * b.model.sy).toBeCloseTo(b.h, 4);
      expect(b.h).toBeLessThan(280);
    }
  });

  it('registers collision boxes with the model bounds', () => {
    const b = placed[0];
    const hits = w.collision.raycast(b.x - b.w, b.y0 + 5, b.z, 1, 0, 0, b.w * 2);
    expect(hits.t).toBeLessThan(b.w * 2);
    expect(hits.obj?.tag ?? hits.obj).toBe(b);
  });

  it('leaves lots alone when no prototype is available', () => {
    const specs = [{ district: 'downtown', shape: 'box', w: 40, d: 40, h: 90, seed: 5 }];
    expect(assignModels(specs, []).count).toBe(0);
    expect(specs[0].shape).toBe('box');
    expect(fitModel(MODELS[0], 3, 3, 10)).toBeNull();
  });
});
