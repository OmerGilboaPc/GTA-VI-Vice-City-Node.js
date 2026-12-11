// Assigns modelled building prototypes (public/models, see src/world/models/manifest.js) to
// suitable lots. Pure and deterministic: runs during world generation, before POIs and collision,
// and rewrites the spec's footprint/height to the placed model's real bounds so every system
// (collision, map, POIs, missions) sees the true building.
import { MODELS } from '../models/manifest.js';
import { hash2 } from '../../core/rng.js';

const CURTAIN = 0, RIBBON = 2; // FACADE.curtain / FACADE.ribbon (lots.js imports this module)

// district -> which lots qualify, how many get a model, and which prototype tags fit there
const RULES = {
  downtown: { shapes: ['box', 'rounded', 'ellipse', 'tiered', 'slab', 'deco'], p: 0.8, tags: ['tower', 'office', 'landmark', 'glass'] },
  heights: { shapes: ['box', 'rounded', 'slab', 'stepped', 'deco'], p: 0.6, tags: ['tower', 'condo', 'glass'] },
  grove: { shapes: ['box', 'rounded', 'slab', 'stepped'], p: 0.6, tags: ['condo', 'tower'] },
  midbeach: { shapes: ['box', 'rounded', 'slab'], p: 0.55, tags: ['condo', 'hotel'] },
  northbeach: { shapes: ['box', 'rounded', 'slab'], p: 0.5, tags: ['condo', 'hotel'] },
  design: { shapes: ['box', 'rounded', 'deco'], p: 0.6, minH: 28, tags: ['midrise', 'office'] },
};
// hard caps so landmarks stay special
const MAX = { sail_hotel: 1, twin_glass: 2, helix_tower: 3, mz_steeple: 4, deco_spire: 4, twin_bridge: 4, glass_atrium: 5, office_block: 32, classic_block: 32, stripe_tower: 50 };
const MARGIN = 0.94; // keep a little lot border

export const MODEL_IDS = MODELS.map((m) => m.id);
export const modelById = Object.fromEntries(MODELS.map((m) => [m.id, m]));

// Best placement of prototype m on a W x D lot aiming for height H, or null.
export function fitModel(m, W, D, H) {
  let best = null;
  for (const q of [0, 1]) { // q=1 -> rotated 90 degrees
    const pw = q ? m.d : m.w, pd = q ? m.w : m.d;
    const s = Math.min((W * MARGIN) / pw, (D * MARGIN) / pd);
    if (s < 0.55 || s > 1.9) continue; // windows/floors would read as the wrong scale
    const sx = Math.max(s, Math.min((W * MARGIN) / pw, s * 1.12));
    const sz = Math.max(s, Math.min((D * MARGIN) / pd, s * 1.12));
    const sy = s * Math.min(1.22, Math.max(0.82, H / (s * m.h)));
    const fh = sy * m.h;
    if (fh > 275) continue;
    const r = fh / H;
    if (r < 0.6 || r > 1.75) continue;
    const cover = (sx * pw * sz * pd) / (W * D);
    if (cover < 0.42) continue;
    const score = Math.abs(Math.log(r)) * 1.3 + (1 - cover) * 0.8;
    if (!best || score < best.score) best = { q, sx, sy, sz, w: sx * pw, d: sz * pd, h: fh, score };
  }
  return best;
}

// Low-poly prototypes (flat textured boxes) are no longer drawn as models: their lots become
// procedural glass towers ('glass', see BuildingFactory.glassTower) with the same footprint and
// height, so placement, collision, POIs and missions stay exactly as before.
export const PROCEDURAL = new Set(['teal_tower', 'stripe_tower', 'podium_tower', 'night_tower', 'mz_tier', 'grey_tower', 'mz_octa', 'mz_bevel', 'deco_spire', 'twin_bridge', 'mz_steeple']);

function place(b, m, f, used) {
  used[m.id] = (used[m.id] || 0) + 1;
  if (PROCEDURAL.has(m.id)) {
    b.lotW = b.w; b.lotD = b.d;
    b.origShape = b.shape;
    b.shape = 'glass'; b.glassFrom = m.id;
    b.w = f.w; b.d = f.d; b.h = f.h;
    // stripe towers sit in the Design Quarter as ribbon-window offices; the rest are curtain walls
    b.facade = m.id === 'stripe_tower' && b.district === 'design' ? RIBBON : CURTAIN;
    b.crown = 'none'; b.podiumH = 0; b.pool = false;
    return;
  }
  const flip = hash2(b.seed, 3, 5) < 0.5 ? Math.PI : 0;
  // scales in the model's own axes (a quarter turn swaps which one maps to world x)
  b.model = { id: m.id, sx: f.q ? f.sz : f.sx, sy: f.sy, sz: f.q ? f.sx : f.sz, rot: (f.q ? Math.PI / 2 : 0) + flip };
  b.lotW = b.w; b.lotD = b.d;
  b.origShape = b.shape;
  b.shape = 'model';
  b.w = f.w; b.d = f.d; b.h = f.h;
  b.crown = 'none'; b.podiumH = 0; b.pool = false;
}

// One-off landmark: the sail hotel replaces the roomiest Ocean Drive hotel lot.
function placeHotel(buildings, models, used) {
  const m = models.find((x) => x.id === 'sail_hotel');
  if (!m) return 0;
  let best = null;
  for (const b of buildings) {
    if (b.district !== 'deco' || b.shape !== 'deco') continue;
    for (const q of [0, 1]) {
      const pw = q ? m.d : m.w, pd = q ? m.w : m.d;
      const s = Math.min((b.w * MARGIN) / pw, (b.d * MARGIN) / pd);
      if (s < 0.45) continue;
      if (!best || s > best.s) best = { b, q, s };
    }
  }
  if (!best) return 0;
  const s = Math.min(best.s, 1);
  const pw = best.q ? m.d : m.w, pd = best.q ? m.w : m.d;
  place(best.b, m, { q: best.q, sx: s, sy: s * 1.15, sz: s, w: s * pw, d: s * pd, h: s * 1.15 * m.h }, used);
  return 1;
}

export function assignModels(buildings, models = MODELS) {
  const used = {};
  let n = placeHotel(buildings, models, used);
  for (const b of buildings) {
    const rule = RULES[b.district];
    if (b.shape === 'model' || b.shape === 'glass') continue;
    if (!rule || !rule.shapes.includes(b.shape) || b.h < (rule.minH ?? 0) || b.stilts) continue;
    if (hash2(b.seed, 7, 991) > rule.p) continue;
    let best = null;
    for (const m of models) {
      if (!m.tags.some((t) => rule.tags.includes(t))) continue;
      if ((used[m.id] || 0) >= (MAX[m.id] ?? 1e9)) continue;
      const f = fitModel(m, b.w, b.d, b.h);
      if (!f) continue;
      const score = f.score + hash2(b.seed, m.id.length * 31 + m.h, 17) * 0.45 + (used[m.id] || 0) * 0.025 + (m.tags.includes('landmark') ? 0.12 : 0);
      if (!best || score < best.score) best = { m, f, score };
    }
    if (!best) continue;
    place(b, best.m, best.f, used);
    n++;
  }
  return { count: n, used };
}
