// world.js — Embervale itself: one island, its terrain, biomes, the gold road,
// eight named landmarks, and everything scattered across it (trees, houses,
// villagers, Sun Shards, Waybeacons, Ash Wolves). Pure data + height maths;
// render.js draws it and main.js plays in it.

export const WORLD_R = 265;          // island radius in metres
export const SEA_Y = 0.55;           // water level

// Deterministic RNG so every visit (and every screenshot) sees the same island.
export function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Smooth value noise from a hashed lattice — the island's rolling bones.
function lattice(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const h = (a, b) => {
    let n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return h(xi, zi) * (1 - u) * (1 - v) + h(xi + 1, zi) * u * (1 - v)
       + h(xi, zi + 1) * (1 - u) * v + h(xi + 1, zi + 1) * u * v;
}
export function fbm(x, z, octaves = 4) {
  let sum = 0, amp = 0.5, f = 1;
  for (let i = 0; i < octaves; i++) { sum += amp * lattice(x * f, z * f); amp *= 0.5; f *= 2.1; }
  return sum; // ~0..1
}

const gauss = (x, z, cx, cz, r) => Math.exp(-(((x - cx) ** 2 + (z - cz) ** 2) / (r * r)));

// The eight landmarks. Every one is named on the map, announced on arrival,
// and visible from far away — they are how the player navigates.
export const LANDMARKS = [
  { id: 'village',    name: 'Brindle Village',     x: -88,  z: 96,  r: 34, icon: '⌂' },
  { id: 'windmill',   name: 'Windmill Hill',       x: -30,  z: 38,  r: 26, icon: '✿' },
  { id: 'arch',       name: 'The Stone Arch',      x: 26,   z: 62,  r: 22, icon: '∩' },
  { id: 'lake',       name: 'Mirror Lake',         x: 92,   z: 30,  r: 40, icon: '≈' },
  { id: 'lighthouse', name: 'Lighthouse of Tides', x: 168,  z: 118, r: 30, icon: '♜' },
  { id: 'pinewatch',  name: 'Pinewatch Tower',     x: 66,   z: -86, r: 30, icon: '♞' },
  { id: 'volcano',    name: 'Ember Peak',          x: -128, z: -108, r: 52, icon: '▲' },
  { id: 'shrine',     name: 'Sunken Crown Shrine', x: -34,  z: -142, r: 30, icon: '👑' },
];
export const landmark = (id) => LANDMARKS.find((l) => l.id === id);

// The gold road: one route a cart can follow across the whole island.
export const ROAD = [
  [-88, 96], [-62, 74], [-30, 44], [-2, 52], [26, 62], [58, 48], [92, 44],
  [128, 66], [154, 92], [168, 112],
];
export const ROAD_NORTH = [
  [-30, 44], [-8, 6], [22, -34], [48, -62], [66, -82],
];
export const ROAD_WEST = [
  [-88, 96], [-104, 52], [-112, 2], [-108, -52], [-96, -96], [-64, -126], [-38, -140],
];
const ALL_ROADS = [ROAD, ROAD_NORTH, ROAD_WEST];

export function distToRoad(x, z) {
  let best = 1e9;
  for (const road of ALL_ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const [ax, az] = road[i], [bx, bz] = road[i + 1];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const px = ax + dx * t - x, pz = az + dz * t - z;
      best = Math.min(best, Math.hypot(px, pz));
    }
  }
  return best;
}

// Terrain height. Hand-placed landforms on top of noise: volcano NW, snowy
// shoulder NE, lake basin E, village shelf SW, island falling away to the sea.
// Memoised on a half-metre lattice: the renderer asks thousands of times a
// frame and the island never moves.
const heightCache = new Map();
export function heightAt(x, z) {
  const key = `${Math.round(x * 2)},${Math.round(z * 2)}`;
  let h = heightCache.get(key);
  if (h === undefined) {
    h = computeHeight(x, z);
    if (heightCache.size > 120000) heightCache.clear();
    heightCache.set(key, h);
  }
  return h;
}
function computeHeight(x, z) {
  const d = Math.hypot(x, z);
  let h = 2.2 + fbm(x * 0.012 + 7, z * 0.012 + 3) * 9;
  h += gauss(x, z, -128, -108, 62) * 46;            // Ember Peak volcano
  h -= gauss(x, z, -128, -108, 13) * 15;            // its crater bowl
  h += gauss(x, z, 120, -130, 80) * 26;             // snowy north-east shoulder
  h += gauss(x, z, -30, 38, 30) * 7;                // Windmill Hill
  h += gauss(x, z, 66, -86, 34) * 9;                // Pinewatch rise
  h -= gauss(x, z, 92, 30, 46) * 8.5;               // Mirror Lake basin
  h += gauss(x, z, 168, 118, 34) * 6;               // lighthouse headland
  h += gauss(x, z, -34, -142, 30) * 5;              // shrine terrace
  // Flatten shelves where people built: village, shrine, tower, lighthouse.
  const shelf = (cx, cz, r, y) => {
    const w = gauss(x, z, cx, cz, r);
    h = h * (1 - w * 0.88) + y * w * 0.88;
  };
  shelf(-88, 96, 30, 4.6);
  shelf(-34, -142, 20, 8.5);
  shelf(66, -86, 18, 13.5);
  shelf(168, 118, 20, 6.5);
  shelf(-30, 38, 16, 11.5);
  // Island edge: sink into the sea.
  const edge = Math.max(0, (d - 205) / 70);
  h -= edge * edge * 26;
  return h;
}

// Biome colour for one terrain point, before light and fog. The road is
// painted into the ground itself so the route reads from any distance.
export function groundColor(x, z, h) {
  const n = fbm(x * 0.05 + 21, z * 0.05 + 9, 3);
  const moist = fbm(x * 0.016 + 40, z * 0.016 + 17, 3);
  const road = distToRoad(x, z);
  // Biomes blend into each other — no hard edges, no checkerboard fields.
  const smooth = (a, b, v) => {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const blend = (c, target, t) => c.map((v, i) => v * (1 - t) + target[i] * t);
  let c = blend([0.47, 0.73, 0.34], [0.27, 0.58, 0.31], smooth(0.42, 0.66, moist)); // meadow → forest floor
  c = blend(c, [0.22, 0.48, 0.33], smooth(0.6, 0.78, moist) * (1 - smooth(7, 12, h))); // marsh
  c = blend(c, [0.6, 0.72, 0.36], smooth(0.68, 0.85, n) * 0.55 * (1 - smooth(12, 17, h))); // flower meadow
  const ash = (1 - smooth(30, 52, Math.hypot(x + 128, z + 108))) * smooth(11, 19, h);
  c = blend(c, [0.42, 0.36, 0.34], ash * 0.9);                        // Ember Peak ash
  c = blend(c, [0.58, 0.56, 0.58], smooth(24, 32, h) * 0.85);         // bare rock
  c = blend(c, [0.96, 0.97, 1.0], smooth(36, 44, h));                 // snow cap
  c = blend(c, [0.93, 0.82, 0.58], 1 - smooth(SEA_Y + 0.1, SEA_Y + 1.5, h)); // shore sand
  if (road < 3.4 && h > SEA_Y + 0.3) {
    const t = Math.max(0, 1 - road / 3.4);
    const dirt = [0.78, 0.63, 0.42];
    c = c.map((v, i) => v * (1 - t * 0.92) + dirt[i] * t * 0.92);
  }
  const shade = 0.965 + n * 0.07;
  return [c[0] * shade, c[1] * shade, c[2] * shade];
}

// ---- Scattered life -------------------------------------------------------

function scatter(rng, count, accept) {
  const out = [];
  let guard = count * 40;
  while (out.length < count && guard-- > 0) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 238;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = heightAt(x, z);
    const item = accept(x, z, h, rng);
    if (item) out.push(item);
  }
  return out;
}

export function buildProps() {
  const rng = makeRng(20261224);
  const clearOfRoad = (x, z, m) => distToRoad(x, z) > m;
  const clearOfPlaces = (x, z, m) =>
    LANDMARKS.every((l) => Math.hypot(x - l.x, z - l.z) > m || l.id === 'lake');

  const pines = scatter(rng, 340, (x, z, h, r) =>
    h > 3 && h < 24 && fbm(x * 0.016 + 40, z * 0.016 + 17, 3) > 0.5 &&
    clearOfRoad(x, z, 6) && clearOfPlaces(x, z, 15)
      ? { kind: 'pine', x, z, h, s: 0.8 + r() * 0.9, rot: r() * 6.28 } : null);
  const oaks = scatter(rng, 150, (x, z, h, r) =>
    h > 2 && h < 15 && clearOfRoad(x, z, 6) && clearOfPlaces(x, z, 16)
      ? { kind: 'oak', x, z, h, s: 0.85 + r() * 0.8, rot: r() * 6.28 } : null);
  const palms = scatter(rng, 46, (x, z, h, r) =>
    h > SEA_Y && h < SEA_Y + 2.2 && clearOfRoad(x, z, 5)
      ? { kind: 'palm', x, z, h, s: 0.8 + r() * 0.6, rot: r() * 6.28 } : null);
  const rocks = scatter(rng, 130, (x, z, h, r) =>
    h > SEA_Y + 0.2 && clearOfRoad(x, z, 4.5)
      ? { kind: 'rock', x, z, h, s: 0.5 + r() * 1.5, rot: r() * 6.28 } : null);
  const flowers = scatter(rng, 220, (x, z, h, r) =>
    h > 2 && h < 14 && clearOfRoad(x, z, 4)
      ? { kind: 'flowers', x, z, h, s: 0.7 + r() * 0.7, hue: r() } : null);
  const reeds = scatter(rng, 70, (x, z, h, r) =>
    Math.abs(h - SEA_Y) < 0.8 && Math.hypot(x - 92, z - 30) < 60
      ? { kind: 'reeds', x, z, h, s: 0.8 + r() * 0.6 } : null);
  const lamps = [];
  for (const road of ALL_ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const [ax, az] = road[i], [bx, bz] = road[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      for (let d = 14; d < len; d += 34) {
        const t = d / len;
        const x = ax + (bx - ax) * t + 4.2, z = az + (bz - az) * t;
        lamps.push({ kind: 'lamp', x, z, h: heightAt(x, z), s: 1 });
      }
    }
  }
  const signs = [
    { kind: 'sign', x: -76, z: 88, label: 'Windmill →' },
    { kind: 'sign', x: 20, z: 56, label: 'Mirror Lake →' },
    { kind: 'sign', x: 60, z: -70, label: 'Pinewatch ↑' },
    { kind: 'sign', x: -100, z: -84, label: 'Shrine →' },
  ].map((s) => ({ ...s, h: heightAt(s.x, s.z), s: 1 }));
  return [...pines, ...oaks, ...palms, ...rocks, ...flowers, ...reeds, ...lamps, ...signs];
}

// Brindle Village: a ring of cottages around a well and market stalls.
export function buildVillage() {
  const rng = makeRng(777);
  const houses = [];
  const spots = [
    [-104, 84, 0.6], [-98, 108, -0.4], [-74, 110, 2.8], [-70, 84, 2.2],
    [-92, 76, 0.1], [-108, 98, 1.2], [-76, 98, -2.6], [-96, 120, 3.1],
  ];
  for (const [x, z, rot] of spots) {
    houses.push({
      kind: 'house', x, z, h: heightAt(x, z), rot,
      s: 0.9 + rng() * 0.35, wall: ['#f3e2c2', '#eed9b8', '#f7ecd4', '#e8d3ae'][houses.length % 4],
      roof: ['#b5522f', '#9c4a2d', '#c05f35', '#8f5a33'][houses.length % 4],
    });
  }
  houses.push({ kind: 'well', x: -88, z: 96, h: heightAt(-88, 96), s: 1, rot: 0 });
  houses.push({ kind: 'stall', x: -80, z: 102, h: heightAt(-80, 102), s: 1, rot: -0.7 });
  houses.push({ kind: 'stall', x: -95, z: 88, h: heightAt(-95, 88), s: 1, rot: 2.2 });
  houses.push({ kind: 'fence', x: -70, z: 104, h: heightAt(-70, 104), s: 1, rot: 0.4 });
  houses.push({ kind: 'fence', x: -104, z: 112, h: heightAt(-104, 112), s: 1, rot: -0.3 });
  return houses;
}

// People with names, homes and something to say. Elder Mara drives the quest.
export function buildVillagers() {
  const folk = [
    { id: 'mara', name: 'Elder Mara', x: -85, z: 99, cloak: '#7b3f8c', hat: '#5b2d6b', role: 'elder' },
    { id: 'tomas', name: 'Tomas the Miller', x: -34, z: 42, cloak: '#8a6a3b', hat: '#d9c08a', role: 'miller' },
    { id: 'wren', name: 'Wren of the Lake', x: 84, z: 46, cloak: '#2e7d8c', hat: '#e8f2f0', role: 'fisher' },
    { id: 'oka', name: 'Keeper Oka', x: 163, z: 113, cloak: '#b5522f', hat: '#f3e2c2', role: 'keeper' },
    { id: 'sella', name: 'Sella Pinewatch', x: 70, z: -80, cloak: '#3f7a4d', hat: '#2c5a38', role: 'warden' },
    { id: 'pip', name: 'Pip', x: -91, z: 92, cloak: '#d98e2b', hat: '#b5522f', role: 'child' },
    { id: 'bram', name: 'Bram the Smith', x: -79, z: 90, cloak: '#5a5f6b', hat: '#3c4048', role: 'smith' },
  ];
  return folk.map((f) => ({ ...f, h: heightAt(f.x, f.z), homeX: f.x, homeZ: f.z, phase: Math.random() * 9 }));
}

// Six Sun Shards on the early road — each one teaches a direction.
export const SHARD_SPOTS = [
  [-58, 66], [-18, 30], [14, 74], [48, 34], [78, 58], [104, 16],
];
export function buildShards() {
  return SHARD_SPOTS.map(([x, z], i) => ({
    id: i, x, z, h: heightAt(x, z), taken: false,
  }));
}

// The three Waybeacons: windmill, lake dock, pinewatch — light them in any order.
export function buildBeacons() {
  const spots = [
    { id: 'windmill', name: 'Windmill Waybeacon', x: -24, z: 32 },
    { id: 'lake', name: 'Lakeside Waybeacon', x: 96, z: 48 },
    { id: 'pinewatch', name: 'Pinewatch Waybeacon', x: 60, z: -92 },
  ];
  return spots.map((b) => ({ ...b, h: heightAt(b.x, b.z), lit: false }));
}

// Ash Wolves den on the shrine road. They guard the crown, not the village.
export function buildWolves() {
  const dens = [[-70, -112], [-52, -128], [-88, -96], [-44, -108], [-96, -122]];
  return dens.map(([x, z], i) => ({
    id: i, x, z, h: heightAt(x, z), homeX: x, homeZ: z,
    hp: 3, state: 'prowl', phase: i * 1.7, hurtT: 0, biteCd: 0, dead: false,
  }));
}

export const CROWN_SPOT = { x: -34, z: -146 };
export const CART_SPOTS = [
  { x: -80, z: 106, yaw: 2.4 },
  { x: 158, z: 104, yaw: -0.8 },
];
