// House lots are lawns. World generation paves the ground of urban districts and stamps paving
// along every road (it sits under the raised sidewalks), which left front yards looking paved.
// The terrain mesh and the grass ground cover ask here instead: inside a house lot (grown by a
// few metres, which the sidewalk covers anyway) the ground is lawn.
const CELL = 64;
let index = null, indexWorld = null;

function build(world) {
  const map = new Map();
  for (const b of world.L.buildings) {
    if (b.shape !== 'house' || !b.lot) continue;
    const [x0, z0, x1, z1] = b.lot;
    for (let i = Math.floor((x0 - 8) / CELL); i <= Math.floor((x1 + 8) / CELL); i++) {
      for (let j = Math.floor((z0 - 8) / CELL); j <= Math.floor((z1 + 8) / CELL); j++) {
        const k = i * 100003 + j;
        let a = map.get(k); if (!a) map.set(k, (a = [])); a.push(b.lot);
      }
    }
  }
  index = map; indexWorld = world;
}

// is (x, z) on a house lot, grown by `grow` metres?
export function isLawn(world, x, z, grow = 0) {
  if (indexWorld !== world) build(world);
  const a = index.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  if (!a) return false;
  for (const r of a) if (x > r[0] - grow && x < r[2] + grow && z > r[1] - grow && z < r[3] + grow) return true;
  return false;
}
