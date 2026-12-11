// House architectural styles. A post-pass over the generated lots: it only sets style fields and
// roof/colour choices from each house's seed (no RNG draws), so footprints, heights, positions,
// collision and POIs are exactly what world generation produced.
//   mediterranean: barrel-tile hip roof, warm stucco, arched loggia, stucco garden wall
//   ranch:         one storey, long low hip roof, carport over the drive, hedge
//   mimo:          mid-century modern: flat roof with a deep overhang, or a butterfly roof
//   conch:         Keys cottage: steep metal gable roof, full-width porch, picket fence
//   classic:       the plain look
export const HOUSE_STYLES = ['mediterranean', 'ranch', 'mimo', 'conch', 'classic'];

const h01 = (seed, k) => (((seed + k * 7919) * 2654435761) >>> 0) / 4294967296;

// style weights per district (cumulative picks in this order)
const MIX = {
  keys: [['conch', 0.7], ['mimo', 0.1], ['classic', 0.2]],
  grove: [['mediterranean', 0.55], ['mimo', 0.25], ['classic', 0.2]],
  isles: [['mediterranean', 0.6], ['mimo', 0.3], ['classic', 0.1]],
  suburbs: [['mediterranean', 0.35], ['ranch', 0.3], ['mimo', 0.15], ['classic', 0.2]],
  default: [['ranch', 0.35], ['classic', 0.3], ['mimo', 0.15], ['mediterranean', 0.2]],
};
const TERRACOTTA = [[0.72, 0.36, 0.22], [0.66, 0.31, 0.19], [0.78, 0.44, 0.27], [0.6, 0.28, 0.18]];
const SHINGLE = [[0.36, 0.33, 0.3], [0.45, 0.4, 0.34], [0.3, 0.31, 0.33], [0.5, 0.45, 0.38]];
const WARM = [[0.95, 0.89, 0.76], [0.93, 0.82, 0.66], [0.96, 0.85, 0.72], [0.9, 0.76, 0.6], [0.97, 0.93, 0.84]];
const CONCH = [[0.97, 0.97, 0.95], [0.7, 0.88, 0.9], [0.96, 0.82, 0.86], [0.98, 0.93, 0.7], [0.74, 0.9, 0.78]];

export function pickHouseStyle(b) {
  const mix = MIX[b.district] || MIX.default, v = h01(b.seed, 30);
  let acc = 0, style = 'classic';
  for (const [s, p] of mix) { acc += p; if (v < acc) { style = s; break; } }
  if (style === 'ranch' && b.h > 4.5) style = 'mediterranean'; // ranch houses are one storey
  if (style === 'conch' && b.district !== 'keys') style = 'classic';
  return style;
}

export function styleHouses(buildings) {
  for (const b of buildings) {
    if (b.shape !== 'house') continue;
    const s = (b.houseStyle = pickHouseStyle(b));
    const k = (n) => Math.floor(h01(b.seed, 31) * n);
    if (s === 'mediterranean') {
      b.roof = h01(b.seed, 32) < 0.75 ? 'hip' : 'gable';
      b.roofColor = TERRACOTTA[k(TERRACOTTA.length)];
      b.roofTile = 'barrel';
      if (h01(b.seed, 33) < 0.7) b.wall = WARM[k(WARM.length)];
    } else if (s === 'ranch') {
      b.roof = 'hip'; b.roofPitch = 0.65;
      b.roofColor = SHINGLE[k(SHINGLE.length)];
      b.roofTile = 'shingle';
    } else if (s === 'mimo') {
      b.roof = h01(b.seed, 32) < 0.5 ? 'butterfly' : 'flat';
      b.roofColor = [0.86, 0.86, 0.84];
      b.overhang = true;
    } else if (s === 'conch') {
      b.roof = 'gable'; b.roofPitch = 1.35; b.roofMetal = true;
      b.roofColor = [0.78, 0.8, 0.82];
      b.wall = CONCH[k(CONCH.length)];
    }
  }
}
