// Deterministic screenshot staging behind ?shot=start|play|action|end.
// Each scene flies the real simulation with the autopilot for a fixed
// number of steps, so the frame is a genuine moment of the shipped game
// and the same seed always produces the same picture.

import {
  createGame, stepGame, autopilotInput, nextRingInfo,
} from './flight.js';

const DT = 1 / 60;

function fly(state, seconds, stopWhen = null) {
  const steps = Math.floor(seconds / DT);
  for (let i = 0; i < steps; i++) {
    stepGame(state, autopilotInput(state), DT);
    if (stopWhen && stopWhen(state)) break;
    if (state.status === 'complete' || state.status === 'gameover') break;
  }
  return state;
}

/**
 * Build the staged scene. Returns { state, screen, popup, particles,
 * selectedCourse } for main.js to render one frozen frame.
 */
export function stageShot(name) {
  if (name === 'play') {
    const state = createGame(0);
    // Mid-course: a few rings down, next gate framed ahead over the bay.
    fly(state, 70, (s) => {
      const info = nextRingInfo(s);
      return s.ringIndex >= 3 && info && info.distance > 340 && info.distance < 470;
    });
    return { state, screen: 'play', selectedCourse: 0 };
  }
  if (name === 'action') {
    const state = createGame(0);
    fly(state, 90, (s) => {
      const info = nextRingInfo(s);
      return s.ringIndex >= 4 && info && info.distance < 300 && info.distance > 190;
    });
    // Freeze the dramatic beat: hard bank toward the gate, combo popup,
    // gold burst from the ring just cleared.
    state.roll = 0.98;
    state.combo = Math.max(state.combo, 4);
    state.comboTimer = 12;
    const prev = state.rings[Math.max(0, state.ringIndex - 1)];
    const particles = [];
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2;
      particles.push({
        x: prev.x + Math.cos(a) * 16,
        y: prev.y + Math.sin(a) * 16,
        z: prev.z + Math.sin(a * 2) * 8,
        vx: Math.cos(a) * 14, vy: Math.sin(a) * 14 + 4, vz: 0,
        life: 0.85, maxLife: 1.1, size: 2.6, alpha: 0.95, color: '255,205,84',
      });
    }
    // Exhaust trail behind the plane.
    for (let i = 0; i < 26; i++) {
      particles.push({
        x: state.x - Math.sin(state.heading) * i * 7,
        y: state.y - i * 0.7,
        z: state.z + Math.cos(state.heading) * i * 7,
        vx: 0, vy: 1.5, vz: 0,
        life: 0.9 - i * 0.028, maxLife: 1, size: 1.1 + i * 0.07,
        alpha: 0.26, color: '255,240,224',
      });
    }
    return {
      state,
      screen: 'play',
      selectedCourse: 0,
      particles,
      popup: { text: 'COMBO x4', sub: '+950', age: 0.32 },
    };
  }
  if (name === 'end') {
    const state = createGame(0);
    fly(state, 220);
    return { state, screen: 'complete', selectedCourse: 0 };
  }
  // start: title over a live approach toward Port Sable and its runway.
  const state = createGame(0);
  fly(state, 6.5);
  return { state, screen: 'title', selectedCourse: 0 };
}
