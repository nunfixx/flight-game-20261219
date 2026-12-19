// Headless rules test: imports the pure simulation (world + flight) and
// exercises terrain, flight model, ring detection, scoring, crashes,
// timer and full autopilot course completions. Run: node tools/playtest.mjs

import { terrainHeight, onRunway, RUNWAY, COURSES } from '../game/src/world.js';
import {
  createGame, stepGame, autopilotInput, nextRingInfo, courseStars,
  EVENT_RING, EVENT_PERFECT, EVENT_CRASH, EVENT_COMPLETE, EVENT_GAMEOVER,
  EVENT_LANDED, EVENT_STALL,
} from '../game/src/flight.js';

let passed = 0;
let failed = 0;
function check(name, cond) {
  if (cond) { passed += 1; }
  else { failed += 1; console.log(`FAIL: ${name}`); }
}
const DT = 1 / 60;
const idle = { pitch: 0, roll: 0, throttle: 0, boost: false };
function run(state, seconds, inputFn) {
  let events = 0;
  const steps = Math.floor(seconds / DT);
  for (let i = 0; i < steps; i++) {
    events |= stepGame(state, inputFn(state, i), DT);
    if (state.status === 'complete' || state.status === 'gameover') break;
  }
  return events;
}

// --- terrain ---------------------------------------------------------------
check('sea is below zero far from islands', terrainHeight(0, 4800) < 0);
check('volcano summit is high', terrainHeight(-2750, -1950) > 300);
check('runway shelf is flat at strip elevation',
  Math.abs(terrainHeight(0, RUNWAY.cz) - RUNWAY.elevation) < 1.5 &&
  Math.abs(terrainHeight(300, RUNWAY.cz) - RUNWAY.elevation) < 1.5);
check('onRunway detects the strip', onRunway(0, RUNWAY.cz) && !onRunway(0, RUNWAY.cz + 300));
check('Port Sable rises above the sea', terrainHeight(0, -400) > 40);

// --- flight model ------------------------------------------------------------
{
  const s = createGame(0);
  const y0 = s.y;
  run(s, 4, () => ({ pitch: 1, roll: 0, throttle: 1, boost: false }));
  check('pitch up climbs', s.y > y0 + 60);
  check('climb bleeds speed vs cruise', s.speed < 105);
}
{
  const s = createGame(0);
  run(s, 4, () => ({ pitch: -1, roll: 0, throttle: 0, boost: false }));
  check('pitch down dives and gains speed', s.y < 300 && s.speed > 80);
}
{
  const s = createGame(0);
  const h0 = s.heading;
  run(s, 3, () => ({ pitch: 0, roll: 1, throttle: 0, boost: false }));
  check('banking right turns right', s.heading > h0 + 0.5);
  const s2 = createGame(0);
  run(s2, 3, () => ({ pitch: 0, roll: -1, throttle: 0, boost: false }));
  check('banking left turns left', s2.heading < -0.5);
}
{
  const s = createGame(0);
  s.throttle = 0;
  s.speed = 40;
  const events = run(s, 6, () => ({ pitch: 1, roll: 0, throttle: -1, boost: false }));
  check('slow + nose up stalls', (events & EVENT_STALL) !== 0 && s.stall);
}
{
  const s = createGame(0);
  const v0 = s.speed;
  run(s, 3, () => ({ pitch: 0, roll: 0, throttle: 1, boost: true }));
  check('throttle + boost accelerates', s.speed > v0 + 18);
  check('boost meter drains', s.boostMeter < 0.6);
}

// --- ring detection ------------------------------------------------------------
{
  const s = createGame(0);
  const ring = s.rings[0];
  // Place the plane 120 m before ring 1, aimed straight at its centre.
  s.x = ring.x - ring.nx * 120;
  s.y = ring.y - ring.ny * 120;
  s.z = ring.z - ring.nz * 120;
  s.heading = Math.atan2(ring.nx, -ring.nz);
  s.pitch = Math.asin(ring.ny);
  s.speed = 70;
  const events = run(s, 4, () => idle);
  check('flying through centre passes ring', s.ringIndex === 1 && (events & EVENT_RING) !== 0);
  check('centre pass is PERFECT', (events & EVENT_PERFECT) !== 0 && s.perfects === 1);
  check('ring scores with perfect bonus', s.score >= 750);
  check('combo starts', s.combo === 1 && s.comboTimer > 0);
}
{
  const s = createGame(0);
  const ring = s.rings[0];
  // Offset 90 m sideways: a clean miss.
  s.x = ring.x - ring.nx * 120 + 90;
  s.y = ring.y;
  s.z = ring.z - ring.nz * 120;
  s.heading = Math.atan2(ring.nx, -ring.nz);
  s.speed = 70;
  run(s, 4, () => idle);
  check('offset pass misses the ring', s.ringIndex === 0 && !ring.passed);
}
{
  // Wrong-way crossing does not count.
  const s = createGame(0);
  const ring = s.rings[0];
  s.x = ring.x + ring.nx * 120;
  s.y = ring.y;
  s.z = ring.z + ring.nz * 120;
  s.heading = Math.atan2(-ring.nx, ring.nz);
  s.speed = 70;
  ring.side = 120; // as if it had flown past the gate already
  run(s, 4, () => idle);
  check('wrong-way crossing does not count', s.ringIndex === 0);
}

// --- stars, landing, crash, timer ---------------------------------------------
{
  const s = createGame(0);
  const star = s.stars[0];
  s.x = star.x; s.y = star.y; s.z = star.z + 90;
  s.heading = 0; s.speed = 70;
  const t0 = s.timeLeft;
  run(s, 3, () => idle);
  check('star pickup scores and adds time', s.starsTaken === 1 && s.score >= 150 && s.timeLeft > t0 - 3);
}
{
  const s = createGame(0);
  s.x = -300; s.y = RUNWAY.elevation + 5; s.z = RUNWAY.cz;
  s.heading = Math.PI / 2; s.pitch = 0; s.roll = 0; s.speed = 55;
  const events = run(s, 2, () => ({ pitch: -0.25, roll: 0, throttle: -1, boost: false }));
  check('gentle runway touchdown bonuses, no crash',
    (events & EVENT_LANDED) !== 0 && s.lives === 3 && s.score >= 750);
}
{
  const s = createGame(0);
  s.x = 0; s.y = 26; s.z = 3400; // over open sea
  s.heading = 0; s.speed = 70;
  const events = run(s, 4, () => ({ pitch: -1, roll: 0, throttle: 0, boost: false }));
  check('diving into the sea crashes', (events & EVENT_CRASH) !== 0 && s.lives === 2);
  run(s, 3, () => idle);
  check('respawn after crash', s.status === 'flying' && s.y > 100);
}
{
  const s = createGame(0);
  s.x = -2750; s.y = 200; s.z = -1950; // inside Mount Cinder
  const events = run(s, 1, () => idle);
  check('terrain collision crashes', (events & EVENT_CRASH) !== 0);
}
{
  const s = createGame(0);
  s.timeLeft = 0.5;
  const events = run(s, 2, () => idle);
  check('timer expiry ends the flight', (events & EVENT_GAMEOVER) !== 0 && s.status === 'gameover');
}
{
  const s = createGame(0);
  s.lives = 1;
  s.x = 0; s.y = 20; s.z = 3400; s.speed = 70;
  run(s, 6, () => ({ pitch: -1, roll: 0, throttle: 0, boost: false }));
  check('losing the last life ends the game', s.status === 'gameover');
}

// --- full courses under autopilot ----------------------------------------------
for (let c = 0; c < COURSES.length; c++) {
  const s = createGame(c);
  const events = run(s, 600, (st) => autopilotInput(st));
  check(`autopilot completes course ${c + 1}`,
    s.status === 'complete' && (events & EVENT_COMPLETE) !== 0);
  check(`course ${c + 1} all rings + lives intact`,
    s.ringIndex === s.rings.length && s.lives === 3);
  check(`course ${c + 1} finishes with time to spare`, s.timeLeft > 5);
  check(`course ${c + 1} earns a star rating`, courseStars(s) >= 1);
  console.log(
    `course ${c + 1}: score ${s.score}, time left ${s.timeLeft.toFixed(1)}s, ` +
    `perfects ${s.perfects}, stars ${s.starsTaken}, best combo x${s.bestCombo}`);
}

// --- determinism -----------------------------------------------------------------
{
  const a = createGame(1);
  const b = createGame(1);
  run(a, 45, (st) => autopilotInput(st));
  run(b, 45, (st) => autopilotInput(st));
  check('same course, same flight (deterministic)',
    a.x === b.x && a.y === b.y && a.z === b.z && a.score === b.score);
  const info = nextRingInfo(a);
  check('next ring info is sane', info && info.distance > 0 && Number.isFinite(info.bearing));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
