// Hand-authored macro layout of the state of Solara.
// Coordinates: x = east, z = south (north is -z), meters. Sea level is y = 0.

export const WORLD = {
  minX: -4400, maxX: 4400,
  minZ: -5600, maxZ: 5600,
  res: 8,            // heightmap resolution in meters
  chunk: 400,        // streaming chunk size in meters
  seaLevel: 0,
  cityHeight: 2.0,   // flat urban ground height
};
WORLD.gw = Math.round((WORLD.maxX - WORLD.minX) / WORLD.res) + 1;
WORLD.gh = Math.round((WORLD.maxZ - WORLD.minZ) / WORLD.res) + 1;
WORLD.cw = Math.round((WORLD.maxX - WORLD.minX) / WORLD.chunk);
WORLD.ch = Math.round((WORLD.maxZ - WORLD.minZ) / WORLD.chunk);

// ---------- land masses ----------
export const MAINLAND = [
  [-3700, -4700], [-2500, -4800], [-1200, -4750], [0, -4850], [450, -4700],
  [520, -4200], [600, -3500], [640, -2900], [615, -2500], [665, -2000], [705, -1500],
  [690, -1000], [740, -620], [770, -200], [740, 260], [700, 720], [725, 1100], [660, 1500],
  [560, 1900], [420, 2250], [200, 2550],
  [-150, 2750], [-600, 2850], [-1100, 2950], [-1600, 3150], [-2100, 3350], [-2700, 3450], [-3300, 3300],
  [-3650, 2700], [-3750, 1600], [-3600, 600], [-3750, -600], [-3600, -1800], [-3750, -3000], [-3650, -4000],
];

export const BARRIER_ISLAND = [
  [1560, -4300], [1700, -4380], [1980, -4320], [2080, -4000], [2110, -3000], [2090, -2000],
  [2120, -1000], [2100, 0], [2085, 800], [2050, 1250], [1900, 1400], [1720, 1380], [1600, 1200],
  [1560, 600], [1530, 0], [1545, -800], [1510, -1600], [1545, -2400], [1515, -3200], [1535, -3900],
];

export const PORT_ISLAND = [[800, 235], [1260, 225], [1295, 420], [1255, 665], [820, 672], [790, 450]];

// ellipses: [cx, cz, rx, rz, rotationRadians, zoneKey]
export const ISLETS = [
  [950, -1375, 115, 72, 0, 'isles'],
  [1150, -1362, 92, 62, 0, 'isles'],
  [1345, -1385, 82, 56, 0, 'isles'],
  [1060, -1720, 150, 48, 0.1, 'isles'],
  [1820, 1720, 160, 105, 0.3, 'isles'],
  // The Keys chain
  [300, 3150, 270, 120, 0.45, 'keys'],
  [760, 3410, 300, 105, 0.5, 'keys'],
  [1260, 3710, 240, 100, 0.55, 'keys'],
  [1720, 4010, 330, 140, 0.6, 'keys'],
  [2280, 4420, 390, 190, 0.65, 'keys'],
  // sandbars / tiny cays
  [1010, 3200, 70, 26, 0.3, 'sandbar'],
  [1520, 3480, 55, 22, 0.8, 'sandbar'],
  [2600, 1900, 90, 40, 1.0, 'sandbar'],
  [-3950, -2300, 160, 80, 1.2, 'sandbar'],
  [-3980, 900, 120, 60, 0.4, 'sandbar'],
  [2350, -2500, 60, 30, 0.2, 'sandbar'],
];

// River polyline (x, z, width)
export const RIVER = [
  [-2350, 760, 30], [-2000, 380, 34], [-1600, 130, 40], [-1300, 64, 46], [-1000, 52, 48],
  [-600, 74, 48], [-200, 56, 50], [200, 70, 50], [500, 60, 52], [820, 62, 60],
];

// Rough bay area (for coast classification: bay coasts get seawalls, ocean coasts get beaches)
export const BAY_POLY = [[620, -4600], [1600, -4600], [1560, 1350], [1700, 1450], [1400, 2000], [600, 1900], [600, -4600]];

// ---------- districts (rectangles, first match wins) ----------
// [key, minX, minZ, maxX, maxZ]
export const DISTRICT_RECTS = [
  ['port', 780, 220, 1310, 690],
  ['deco', 1480, -420, 2200, 1450],
  ['midbeach', 1480, -2300, 2200, -420],
  ['northbeach', 1480, -4500, 2200, -2300],
  ['bayfront', 625, -1000, 800, 300],
  ['downtown', -360, -720, 625, 450],
  ['heights', -360, 450, 800, 1350],
  ['design', -360, -2700, 800, -720],
  ['callesol', -1300, -720, -360, 1350],
  ['eastside', -2000, -2700, -360, -720],
  ['suburbs', -2000, -720, -1300, 2900],
  ['grove', -1300, 1350, 800, 3000],
  ['industrial', -2000, -4800, -900, -2700],
  ['north', -900, -4800, 800, -2700],
  ['airport', -3500, -2250, -2000, 200],
  ['swamp', -3800, 200, -2000, 3500],
  ['rural', -3800, -4800, -2000, -2250],
];

export const ZONE_IDS = {
  none: 0, downtown: 1, heights: 2, design: 3, callesol: 4, eastside: 5, suburbs: 6, grove: 7,
  industrial: 8, airport: 9, swamp: 10, north: 11, deco: 12, midbeach: 13, northbeach: 14,
  port: 15, isles: 16, keys: 17, rural: 18, bayfront: 19, sandbar: 20,
};
export const ZONE_KEYS = Object.fromEntries(Object.entries(ZONE_IDS).map(([k, v]) => [v, k]));

// Downtown core, used for tower height falloff
export const DOWNTOWN_CENTER = [180, -160];
export const HEIGHTS_CENTER = [380, 800];

// ---------- road plan ----------
export const GRID = {
  avenueX0: -1875, avenueX1: 625, streetZ0: -4625, streetZ1: 2875, step: 125,
};
export const ISLAND_AVENUES = [1625, 1750, 1875, 1990];
export const ISLAND_STREET_Z = { z0: -4125, z1: 1250 };
export const HIGHWAY_X = -625;
export const VIADUCT = { z0: -1000, z1: 750, height: 11 };
export const EXPRESSWAY_Z = -187.5;

export function isMajorAvenue(x) { return ((x + 1875) / 125) % 4 === 0; }
export function isMajorStreet(z) { return ((z + 4625) / 125) % 4 === 0; }
