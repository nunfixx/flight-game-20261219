// Flight model and race rules. Pure simulation, no DOM: the browser loop
// and the Node play-test step the same code.
//
// Input shape: { pitch, roll, throttle, boost }
//   pitch/roll in [-1, 1] (pitch +1 climbs, roll +1 banks right),
//   throttle is a delta in [-1, 1] applied to the throttle lever,
//   boost is a boolean.

import { COURSES, START, RING_RADIUS, terrainHeight, onRunway, RUNWAY } from './world.js';
import { clamp, approach, angleDelta } from './rng.js';

export const MAX_ROLL = 1.15; // radians, ~66 degrees
export const MAX_PITCH = 0.66; // radians, ~38 degrees
export const STALL_SPEED = 33; // m/s
export const CEILING = 950;

export const EVENT_RING = 1;
export const EVENT_PERFECT = 2;
export const EVENT_STAR = 4;
export const EVENT_CRASH = 8;
export const EVENT_COMPLETE = 16;
export const EVENT_GAMEOVER = 32;
export const EVENT_LANDED = 64;
export const EVENT_STALL = 128;

export function createGame(courseIndex = 0) {
  const course = COURSES[courseIndex % COURSES.length];
  const rings = course.rings.map(([x, y, z], i) => {
    const prev = i === 0 ? [START.x, START.y, START.z] : course.rings[i - 1];
    let nx = x - prev[0];
    let ny = y - prev[1];
    let nz = z - prev[2];
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    return { x, y, z, nx, ny, nz, r: RING_RADIUS, passed: false, side: 0 };
  });
  const stars = course.stars.map(([x, y, z]) => ({ x, y, z, taken: false }));
  const state = {
    courseIndex, course, rings, stars,
    t: 0,
    x: START.x, y: START.y, z: START.z,
    heading: START.heading, pitch: 0, roll: 0,
    speed: START.speed, throttle: 0.62,
    boostMeter: 1, boosting: false,
    score: 0, combo: 0, comboTimer: 0, bestCombo: 0,
    lives: 3, ringIndex: 0, starsTaken: 0, perfects: 0,
    timeLeft: course.time, timeUsed: 0,
    status: 'flying', // flying | crashed | complete | gameover
    crashTimer: 0, stall: false, landed: false,
    lastEvent: 0, lastGain: 0, message: '',
    respawn: { x: START.x, y: START.y, z: START.z, heading: START.heading },
  };
  for (const ring of rings) ring.side = ringSide(state, ring);
  return state;
}

function ringSide(s, ring) {
  return (s.x - ring.x) * ring.nx + (s.y - ring.y) * ring.ny + (s.z - ring.z) * ring.nz;
}

export function forwardVector(s) {
  const cp = Math.cos(s.pitch);
  return {
    x: Math.sin(s.heading) * cp,
    y: Math.sin(s.pitch),
    z: -Math.cos(s.heading) * cp,
  };
}

function respawn(s) {
  const r = s.respawn;
  s.x = r.x; s.y = r.y; s.z = r.z;
  s.heading = r.heading; s.pitch = 0; s.roll = 0;
  s.speed = 66; s.throttle = 0.62; s.combo = 0; s.comboTimer = 0;
  for (const ring of s.rings) ring.side = ringSide(s, ring);
}

/**
 * Advance the simulation by dt seconds. Returns a bitmask of EVENT_* that
 * fired this step; s.lastGain / s.message describe the most recent score.
 */
export function stepGame(s, input, dt) {
  let events = 0;
  s.lastGain = 0;
  if (s.status === 'complete' || s.status === 'gameover') return 0;

  if (s.status === 'crashed') {
    s.crashTimer -= dt;
    if (s.crashTimer <= 0) {
      if (s.lives <= 0) {
        s.status = 'gameover';
        return EVENT_GAMEOVER;
      }
      respawn(s);
      s.status = 'flying';
    }
    return 0;
  }

  s.t += dt;
  s.timeUsed += dt;
  s.timeLeft -= dt;
  if (s.timeLeft <= 0) {
    s.timeLeft = 0;
    s.status = 'gameover';
    s.message = 'Out of time';
    return EVENT_GAMEOVER;
  }

  // --- controls -----------------------------------------------------------
  s.throttle = clamp(s.throttle + (input.throttle || 0) * dt * 0.55, 0, 1);
  const wantBoost = input.boost && s.boostMeter > 0.02;
  s.boosting = wantBoost;
  if (wantBoost) s.boostMeter = clamp(s.boostMeter - dt * 0.34, 0, 1);
  else s.boostMeter = clamp(s.boostMeter + dt * 0.05, 0, 1);

  const rollTarget = clamp(input.roll || 0, -1, 1) * MAX_ROLL;
  s.roll = approach(s.roll, rollTarget, 3.4, dt);

  s.stall = s.speed < STALL_SPEED;
  if (s.stall) events |= EVENT_STALL;
  const pitchTarget = s.stall
    ? -0.42
    : clamp(input.pitch || 0, -1, 1) * MAX_PITCH;
  s.pitch = approach(s.pitch, pitchTarget, s.stall ? 1.6 : 2.6, dt);

  // Coordinated turn: bank angle drives the heading rate.
  const turnRate = (Math.tan(s.roll) * 9.81) / Math.max(30, s.speed) * 1.55;
  s.heading += turnRate * dt;

  // --- speed --------------------------------------------------------------
  const cruise = 34 + s.throttle * 78 + (s.boosting ? 26 : 0);
  s.speed += (cruise - s.speed) * 0.22 * dt;
  s.speed -= Math.sin(s.pitch) * 21 * dt; // climb bleeds, dive gains
  s.speed -= Math.abs(Math.sin(s.roll)) * 2.2 * dt; // turn drag
  s.speed = clamp(s.speed, 16, 142);

  // --- move ---------------------------------------------------------------
  const f = forwardVector(s);
  s.x += f.x * s.speed * dt;
  s.y += f.y * s.speed * dt;
  s.z += f.z * s.speed * dt;
  if (s.y > CEILING) { s.y = CEILING; if (s.pitch > 0) s.pitch = approach(s.pitch, 0, 2, dt); }
  // Soft world edge: nudge the nose back toward the archipelago.
  const distHome = Math.hypot(s.x, s.z);
  if (distHome > 5600) {
    const home = Math.atan2(-s.x, s.z);
    s.heading += angleDelta(s.heading, home) * dt * 0.5;
  }

  // --- combo decay ----------------------------------------------------------
  if (s.comboTimer > 0) {
    s.comboTimer -= dt;
    if (s.comboTimer <= 0) s.combo = 0;
  }

  // --- rings ----------------------------------------------------------------
  const ring = s.rings[s.ringIndex];
  if (ring) {
    const side = ringSide(s, ring);
    if (ring.side < 0 && side >= 0) {
      // Crossed the ring plane this step; where, relative to the centre?
      const px = s.x - ring.nx * side;
      const py = s.y - ring.ny * side;
      const pz = s.z - ring.nz * side;
      const radial = Math.hypot(px - ring.x, py - ring.y, pz - ring.z);
      if (radial <= ring.r) {
        ring.passed = true;
        s.ringIndex += 1;
        s.combo = Math.min(9, s.combo + 1);
        s.comboTimer = 14;
        s.bestCombo = Math.max(s.bestCombo, s.combo);
        s.boostMeter = clamp(s.boostMeter + 0.35, 0, 1);
        const perfect = radial <= ring.r * 0.38;
        let gain = 500 + (s.combo - 1) * 150;
        if (perfect) { gain += 250; s.perfects += 1; events |= EVENT_PERFECT; }
        s.score += gain;
        s.lastGain = gain;
        s.message = perfect ? 'PERFECT LINE!' : s.combo > 1 ? `COMBO x${s.combo}` : 'RING CLEAR';
        events |= EVENT_RING;
        // Respawn point: just before the ring after next, aimed at it.
        const next = s.rings[s.ringIndex];
        if (next) {
          s.respawn = {
            x: ring.x - ring.nx * 60, y: Math.max(ring.y, 140), z: ring.z - ring.nz * 60,
            heading: Math.atan2(next.x - ring.x, -(next.z - ring.z)),
          };
        }
        if (s.ringIndex >= s.rings.length) {
          const bonus = Math.round(s.timeLeft) * 20;
          s.score += bonus;
          s.lastGain = gain + bonus;
          s.status = 'complete';
          s.message = 'COURSE COMPLETE';
          events |= EVENT_COMPLETE;
        }
      } else if (radial <= ring.r * 1.7) {
        s.message = 'SO CLOSE — ring missed';
        s.combo = 0;
        s.comboTimer = 0;
      }
    }
    ring.side = side;
  }

  // --- stars ------------------------------------------------------------------
  for (const star of s.stars) {
    if (star.taken) continue;
    const d = Math.hypot(s.x - star.x, s.y - star.y, s.z - star.z);
    if (d < 34) {
      star.taken = true;
      s.starsTaken += 1;
      s.score += 150;
      s.lastGain = 150;
      s.message = 'STAR +150';
      s.timeLeft += 4;
      events |= EVENT_STAR;
    }
  }

  // --- ground -----------------------------------------------------------------
  const ground = terrainHeight(s.x, s.z);
  const clearance = s.y - Math.max(ground, 0);
  if (clearance < 3.2) {
    const gentle = Math.abs(s.pitch) < 0.16 && Math.abs(s.roll) < 0.3 && s.speed < 62;
    if (onRunway(s.x, s.z) && gentle && s.y < RUNWAY.elevation + 6) {
      // A tidy touchdown on the strip: bonus, then lift off again.
      if (!s.landed) {
        s.landed = true;
        s.score += 750;
        s.lastGain = 750;
        s.message = 'TOUCHDOWN BONUS +750';
        events |= EVENT_LANDED;
      }
      s.y = RUNWAY.elevation + 3.4;
      s.pitch = approach(s.pitch, 0.14, 3, dt);
      s.speed = Math.max(s.speed, 58);
    } else {
      s.lives -= 1;
      s.status = 'crashed';
      s.crashTimer = 1.6;
      s.combo = 0;
      s.message = ground > 2 ? 'CRASHED INTO TERRAIN' : 'DITCHED IN THE SEA';
      events |= EVENT_CRASH;
      if (s.lives <= 0) s.message = 'AIRCRAFT LOST';
    }
  }
  if (s.y > RUNWAY.elevation + 40) s.landed = false;

  s.lastEvent = events;
  return events;
}

/** Distance and bearing to the next ring, for HUD + autopilot. */
export function nextRingInfo(s) {
  const ring = s.rings[s.ringIndex];
  if (!ring) return null;
  const dx = ring.x - s.x;
  const dy = ring.y - s.y;
  const dz = ring.z - s.z;
  return {
    ring,
    distance: Math.hypot(dx, dy, dz),
    bearing: Math.atan2(dx, -dz),
    climb: Math.atan2(dy, Math.hypot(dx, dz)),
  };
}

/**
 * A competent autopilot: aims at a point slightly before the next ring,
 * banks into the turn, manages throttle by distance. Used to stage
 * screenshots and to prove courses are completable in the play-test.
 */
export function autopilotInput(s) {
  const info = nextRingInfo(s);
  if (!info) return { pitch: 0, roll: 0, throttle: 0, boost: false };
  const { ring, distance } = info;
  // If we overshot the ring plane, loop back to a re-approach point first:
  // a pass only counts flying through in the course direction.
  const side = (s.x - ring.x) * ring.nx + (s.y - ring.y) * ring.ny + (s.z - ring.z) * ring.nz;
  let tx = ring.x, ty = ring.y, tz = ring.z;
  if (side > -60 && distance > ring.r * 1.2) {
    tx = ring.x - ring.nx * 620;
    ty = Math.max(ring.y - ring.ny * 620, 150);
    tz = ring.z - ring.nz * 620;
  } else {
    // Aim through the ring centre, leading into the following ring a little.
    const after = s.rings[s.ringIndex + 1];
    if (after && distance < 280) {
      const blend = 0.07 * (1 - distance / 280);
      tx += (after.x - ring.x) * blend;
      ty += (after.y - ring.y) * blend;
      tz += (after.z - ring.z) * blend;
    }
  }
  const dx = tx - s.x;
  const dy = ty - s.y;
  const dz = tz - s.z;
  const wantHeading = Math.atan2(dx, -dz);
  const headErr = angleDelta(s.heading, wantHeading);
  const wantPitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.5, 0.5);
  const pitchErr = wantPitch - s.pitch;

  // Terrain avoidance: if the ground ahead is close below, climb.
  const f = forwardVector(s);
  const aheadGround = Math.max(
    terrainHeight(s.x + f.x * 260, s.z + f.z * 260),
    terrainHeight(s.x + f.x * 130, s.z + f.z * 130),
  );
  let pitch = clamp(pitchErr * 2.4, -1, 1);
  if (s.y - aheadGround < 90 && aheadGround > 4) pitch = Math.max(pitch, 0.75);
  if (s.speed < 46) pitch = Math.min(pitch, 0.1);

  const roll = clamp(headErr * 1.9, -1, 1);
  const wantSpeed = distance > 900 ? 102 : 80;
  const throttle = clamp((wantSpeed - s.speed) / 40, -1, 1);
  return { pitch, roll, throttle, boost: distance > 1400 && Math.abs(headErr) < 0.2 };
}

/** Star rating for a completed course: 1-3 by time left and perfects. */
export function courseStars(s) {
  if (s.status !== 'complete') return 0;
  let stars = 1;
  if (s.timeLeft > s.course.time * 0.22) stars += 1;
  if (s.perfects >= 3 || s.timeLeft > s.course.time * 0.4) stars += 1;
  return Math.min(3, stars);
}
