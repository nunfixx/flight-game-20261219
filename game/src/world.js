// The archipelago: analytic island heightfield, the Port Sable runway and
// town, cloud field and the three ring courses. Pure data + maths, no DOM,
// so the play-test can import it in Node.
//
// Coordinates are metres: x east, z south, y up. Heading 0 faces north (-z).

import { makeRng, smoothNoise, clamp } from './rng.js';

export const SEA_LEVEL = 0;
export const WORLD_RADIUS = 5200;

/**
 * Islands as soft cones. `squash` stretches an island along x, `ridge` adds
 * noise relief, `crater` dips the summit (the volcano).
 */
export const ISLANDS = [
  { name: 'Port Sable', x: 0, z: 0, r: 1650, h: 185, squash: 1.15, ridge: 0.35 },
  { name: 'Mount Cinder', x: -2750, z: -1950, r: 1350, h: 540, squash: 1, ridge: 0.5, crater: 0.35 },
  { name: 'Twin Peak East', x: 2450, z: -2300, r: 1150, h: 395, squash: 1, ridge: 0.55 },
  { name: 'Twin Peak West', x: 3400, z: -1250, r: 820, h: 265, squash: 1, ridge: 0.5 },
  { name: 'Palm Cay', x: -1950, z: 1500, r: 720, h: 95, squash: 1.3, ridge: 0.3 },
  { name: 'Longreach', x: 2250, z: 1750, r: 1250, h: 155, squash: 1.7, ridge: 0.4 },
  { name: 'Gull Rock', x: -900, z: -2850, r: 480, h: 120, squash: 1, ridge: 0.6 },
  { name: 'Ember Islet', x: 1050, z: -1650, r: 420, h: 85, squash: 1, ridge: 0.45 },
  { name: 'South Shoal', x: -350, z: 3150, r: 560, h: 55, squash: 1.4, ridge: 0.25 },
  { name: 'Far Lantern', x: -3550, z: 350, r: 620, h: 210, squash: 1, ridge: 0.5 },
];

/** The runway strip on Port Sable's south flat. Heading east-west. */
export const RUNWAY = {
  cx: 0, cz: 980, length: 860, width: 46, elevation: 15,
  flatHalfX: 620, flatHalfZ: 210,
};

export const LIGHTHOUSE = { x: -1180, z: 780 };
export const TOWN = { cx: -760, cz: 430, radius: 430 };

function islandHeight(isle, x, z) {
  const dx = (x - isle.x) / isle.squash;
  const dz = z - isle.z;
  const d = Math.sqrt(dx * dx + dz * dz) / isle.r;
  if (d >= 1) return -40 * (d - 1) - 6;
  let profile = Math.pow(0.5 + 0.5 * Math.cos(d * Math.PI), 1.25);
  if (isle.crater) {
    const dip = Math.exp(-Math.pow(d / 0.16, 2)) * isle.crater;
    profile = Math.max(0, profile - dip);
  }
  const relief = 1 - isle.ridge + isle.ridge * 2 *
    (0.65 * smoothNoise(x, z, 620) + 0.35 * smoothNoise(x, z, 210));
  return isle.h * profile * relief - 7;
}

/** Terrain height in metres at (x, z); negative under the sea. */
export function terrainHeight(x, z) {
  let h = -26;
  for (const isle of ISLANDS) {
    const dx = (x - isle.x) / isle.squash;
    const dz = z - isle.z;
    if (dx * dx + dz * dz > isle.r * isle.r * 1.44) continue;
    const ih = islandHeight(isle, x, z);
    if (ih > h) h = ih;
  }
  // Flatten the airfield shelf so the runway sits on level ground.
  const fx = Math.abs(x - RUNWAY.cx) / RUNWAY.flatHalfX;
  const fz = Math.abs(z - RUNWAY.cz) / RUNWAY.flatHalfZ;
  const f = Math.max(fx, fz);
  if (f < 1.35) {
    const t = clamp((1.35 - f) / 0.55, 0, 1);
    const smooth = t * t * (3 - 2 * t);
    h = h + (RUNWAY.elevation - h) * smooth;
  }
  return h;
}

/** True when (x, z) is over the runway strip itself. */
export function onRunway(x, z) {
  return Math.abs(x - RUNWAY.cx) <= RUNWAY.length / 2 &&
    Math.abs(z - RUNWAY.cz) <= RUNWAY.width / 2 + 6;
}

/** Town buildings: seeded boxes on the shore west of the airfield. */
export function makeTown(seed) {
  const rng = makeRng(seed * 7919 + 13);
  const buildings = [];
  for (let i = 0; i < 130; i++) {
    const angle = rng() * Math.PI * 2;
    const dist = Math.pow(rng(), 0.6) * TOWN.radius;
    const x = TOWN.cx + Math.cos(angle) * dist * 1.25;
    const z = TOWN.cz + Math.sin(angle) * dist * 0.8;
    const ground = terrainHeight(x, z);
    if (ground < 3 || ground > 95) continue;
    if (Math.abs(z - RUNWAY.cz) < 150 && Math.abs(x) < 700) continue;
    const w = 16 + rng() * 26;
    const depth = 16 + rng() * 26;
    const tall = rng() < 0.14;
    const height = tall ? 55 + rng() * 60 : 12 + rng() * 30;
    const windows = [];
    const cols = Math.max(2, Math.floor(w / 7));
    const rows = Math.max(2, Math.floor(height / 9));
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        if (rng() < 0.55) windows.push([c / cols, r / rows]);
      }
    }
    buildings.push({
      x, z, ground, w, depth, height,
      rot: Math.floor(rng() * 4) * (Math.PI / 2) + (rng() - 0.5) * 0.3,
      tone: rng(), windows,
    });
  }
  return buildings;
}

/** Cloud puffs drifting over the archipelago. */
export function makeClouds(seed) {
  const rng = makeRng(seed * 104729 + 7);
  const clouds = [];
  for (let i = 0; i < 46; i++) {
    const angle = rng() * Math.PI * 2;
    const dist = 600 + Math.pow(rng(), 0.7) * 4600;
    const puffs = [];
    const n = 4 + Math.floor(rng() * 4);
    for (let p = 0; p < n; p++) {
      puffs.push({
        dx: (rng() - 0.5) * 175,
        dy: (rng() - 0.5) * 36,
        dz: (rng() - 0.5) * 90,
        r: 48 + rng() * 72,
      });
    }
    clouds.push({
      x: Math.cos(angle) * dist,
      y: 400 + rng() * 300,
      z: Math.sin(angle) * dist,
      puffs,
      shade: rng(),
    });
  }
  return clouds;
}

/**
 * Ring courses. Each ring: centre + radius; the flight model derives the
 * ring's facing from the path. Stars are bonus pickups threaded between
 * rings. All courses start airborne south of Port Sable, heading north.
 */
export const START = { x: 0, y: 300, z: 2750, heading: 0, speed: 68 };

export const COURSES = [
  {
    name: 'Course 1 · Bay Circuit',
    time: 150,
    rings: [
      [0, 300, 1750], [-650, 330, 950], [-1250, 380, 150],
      [-1750, 430, -750], [-1150, 400, -1550], [-150, 350, -1900],
      [850, 320, -1450], [1250, 300, -450], [700, 270, 550],
      [0, 240, 1300],
    ],
    stars: [[-320, 315, 1350], [-1500, 405, -300], [350, 335, -1700], [980, 285, 60]],
  },
  {
    name: 'Course 2 · Cinder Slalom',
    time: 235,
    rings: [
      [150, 290, 1800], [-700, 320, 1050], [-1500, 420, 350],
      [-2150, 520, -650], [-2600, 640, -1600], [-2050, 560, -2450],
      [-1050, 430, -2650], [150, 360, -2350], [1250, 420, -2050],
      [2150, 480, -2450], [2950, 420, -1650], [2500, 330, -550],
      [1300, 280, 350], [350, 250, 1150],
    ],
    stars: [[-1100, 375, 700], [-2400, 600, -1100], [-450, 395, -2500], [1750, 455, -2250], [1900, 305, -100]],
  },
  {
    name: 'Course 3 · Sundown Grand Tour',
    time: 305,
    rings: [
      [-200, 280, 1850], [-1050, 300, 1250], [-1850, 260, 1650],
      [-2450, 380, 700], [-3050, 470, -250], [-2750, 660, -1450],
      [-1700, 520, -2250], [-700, 400, -2900], [450, 360, -2700],
      [1500, 430, -2350], [2400, 520, -2500], [3250, 440, -1500],
      [2900, 320, -350], [2100, 270, 650], [2350, 240, 1650],
      [1250, 250, 1750], [300, 235, 1250],
    ],
    stars: [[-1450, 280, 1450], [-2750, 425, 200], [-1200, 460, -2600], [1950, 480, -2400], [2500, 295, 150], [1750, 245, 1700]],
  },
];

export const RING_RADIUS = 30;
