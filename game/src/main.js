// SUNDOWN SKIES — Island Ring Run. Boot, screen flow and the fixed-step
// loop that ties flight model, renderer, input and audio together.

import { COURSES } from './world.js';
import {
  createGame, stepGame, autopilotInput,
  EVENT_RING, EVENT_PERFECT, EVENT_STAR, EVENT_CRASH,
  EVENT_COMPLETE, EVENT_GAMEOVER, EVENT_LANDED,
} from './flight.js';
import { createRenderer } from './render.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7) || 7;
const shotName = params.get('shot');

const renderer = createRenderer(canvas, seed);
const input = createInput(canvas);
const audio = createAudio();

let best = 0;
try { best = Number(localStorage.getItem('sundown-skies-best') || 0) || 0; } catch { best = 0; }

const ui = {
  screen: 'title',
  time: 0,
  particles: [],
  popup: null,
  shakeX: 0,
  shakeY: 0,
  crashFlash: 0,
  hintAge: 99,
  muted: false,
  best,
  selectedCourse: 0,
  buttons: [],
};

let state = newCourse(0);
let titleState = newCourse(0);
let titleClock = 0;

function newCourse(index) {
  const s = createGame(index);
  s.courseList = COURSES;
  return s;
}

function announce(msg) {
  if (statusEl) statusEl.textContent = msg;
}

function burst(x, y, z, color, count, speed, size, alpha = 0.95) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const b = Math.random() * Math.PI - Math.PI / 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    ui.particles.push({
      x, y, z,
      vx: Math.cos(a) * Math.cos(b) * v,
      vy: Math.sin(b) * v + 5,
      vz: Math.sin(a) * Math.cos(b) * v,
      life: 0.7 + Math.random() * 0.6,
      maxLife: 1.2,
      size: size * (0.6 + Math.random() * 0.8),
      alpha, color,
    });
  }
}

function showPopup(text, sub) {
  ui.popup = { text, sub, age: 0 };
}

function handleEvents(events) {
  if (!events) return;
  if (events & EVENT_PERFECT) {
    audio.perfect();
    const ring = state.rings[state.ringIndex - 1];
    if (ring) burst(ring.x, ring.y, ring.z, '255,215,84', 42, 26, 2.6);
    showPopup('PERFECT LINE!', `+${state.lastGain}`);
  } else if (events & EVENT_RING) {
    audio.ring(state.combo);
    const ring = state.rings[state.ringIndex - 1];
    if (ring) burst(ring.x, ring.y, ring.z, '255,196,64', 30, 20, 2.3);
    showPopup(state.combo > 1 ? `COMBO x${state.combo}` : 'RING CLEAR', `+${state.lastGain}`);
  }
  if (events & EVENT_STAR) {
    audio.star();
    showPopup('STAR!', '+150 · +4s');
  }
  if (events & EVENT_LANDED) {
    audio.landed();
    showPopup('TOUCHDOWN!', '+750');
  }
  if (events & EVENT_CRASH) {
    audio.crash();
    ui.crashFlash = 1;
    burst(state.x, Math.max(state.y, 4), state.z, '255,130,60', 52, 30, 3.2);
    burst(state.x, Math.max(state.y, 4), state.z, '90,80,90', 30, 16, 4.2, 0.6);
    showPopup(state.message, state.lives > 0 ? `${state.lives} ${state.lives === 1 ? 'life' : 'lives'} left` : '');
    announce(state.message);
  }
  if (events & EVENT_COMPLETE) {
    audio.complete();
    ui.screen = 'complete';
    if (state.score > ui.best) {
      ui.best = state.score;
      try { localStorage.setItem('sundown-skies-best', String(ui.best)); } catch { /* private mode */ }
    }
    announce(`Course complete. Score ${state.score}.`);
  }
  if (events & EVENT_GAMEOVER) {
    audio.gameover();
    ui.screen = 'gameover';
    if (state.score > ui.best) {
      ui.best = state.score;
      try { localStorage.setItem('sundown-skies-best', String(ui.best)); } catch { /* private mode */ }
    }
    announce(`Flight over. Score ${state.score}.`);
  }
}

function startCourse(index) {
  ui.selectedCourse = index;
  state = newCourse(index);
  ui.screen = 'play';
  ui.particles = [];
  ui.popup = null;
  ui.hintAge = 0;
  audio.unlock();
  audio.click();
  announce(`${state.course.name}. Fly through the golden rings.`);
}

function toTitle() {
  ui.screen = 'title';
  titleState = newCourse(ui.selectedCourse);
  titleClock = 0;
}

function handleAction(action) {
  audio.unlock();
  if (typeof action === 'object' && action.type === 'click') {
    const hit = (ui.buttons || []).find((b) =>
      action.x >= b.x && action.x <= b.x + b.w && action.y >= b.y && action.y <= b.y + b.h);
    if (hit) { handleAction(hit.action); return; }
    if (ui.screen === 'title') startCourse(ui.selectedCourse);
    else if (ui.screen === 'complete' || ui.screen === 'gameover') handleAction('confirm');
    return;
  }
  if (action === 'mute') {
    ui.muted = !ui.muted;
    audio.setMuted(ui.muted);
    return;
  }
  if (action.startsWith('course')) {
    const index = Number(action.slice(6));
    if (ui.screen === 'title') {
      ui.selectedCourse = index;
      titleState = newCourse(index);
      audio.click();
    }
    return;
  }
  switch (ui.screen) {
    case 'title':
      if (action === 'confirm') startCourse(ui.selectedCourse);
      break;
    case 'play':
      if (action === 'pause' || action === 'escape') ui.screen = 'pause';
      else if (action === 'restart') startCourse(ui.selectedCourse);
      break;
    case 'pause':
      if (action === 'pause' || action === 'escape' || action === 'confirm') ui.screen = 'play';
      else if (action === 'restart') startCourse(ui.selectedCourse);
      break;
    case 'complete':
      if (action === 'confirm') startCourse((ui.selectedCourse + 1) % COURSES.length);
      else if (action === 'restart') startCourse(ui.selectedCourse);
      else if (action === 'escape') toTitle();
      break;
    case 'gameover':
      if (action === 'confirm' || action === 'restart') startCourse(ui.selectedCourse);
      else if (action === 'escape') toTitle();
      break;
    default:
      break;
  }
}

// Screenshot mode: one frozen, deterministic frame.
if (shotName) {
  const staged = stageShot(shotName);
  state = staged.state;
  state.courseList = COURSES;
  ui.screen = staged.screen;
  ui.selectedCourse = staged.selectedCourse || 0;
  ui.particles = staged.particles || [];
  ui.popup = staged.popup || null;
  ui.time = 11.55;
  ui.hintAge = 99;
  renderer.draw(state, ui);
} else {
  const STEP = 1 / 60;
  let last = performance.now();
  let accumulator = 0;
  let exhaustAt = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    ui.time += dt;

    for (const action of input.takeActions()) handleAction(action);

    if (ui.screen === 'title') {
      // Living backdrop: the autopilot flies the selected course.
      titleClock += dt;
      if (titleClock > 46 || titleState.status === 'complete' || titleState.status === 'gameover') {
        titleState = newCourse(ui.selectedCourse);
        titleClock = 0;
      }
      accumulator += dt;
      while (accumulator >= STEP) {
        stepGame(titleState, autopilotInput(titleState), STEP);
        accumulator -= STEP;
      }
      state = titleState;
      audio.update(state, false);
    } else if (ui.screen === 'play') {
      accumulator += dt;
      const controls = input.controls();
      while (accumulator >= STEP) {
        const events = stepGame(state, controls, STEP);
        handleEvents(events);
        accumulator -= STEP;
        if (ui.screen !== 'play') { accumulator = 0; break; }
      }
      ui.hintAge += dt;
      audio.update(state, state.status === 'flying');
      // Exhaust trail + boost flames.
      exhaustAt -= dt;
      if (state.status === 'flying' && exhaustAt <= 0) {
        exhaustAt = state.boosting ? 0.016 : 0.045;
        const back = 9;
        ui.particles.push({
          x: state.x - Math.sin(state.heading) * back + (Math.random() - 0.5) * 2,
          y: state.y - 1 + (Math.random() - 0.5) * 1.4,
          z: state.z + Math.cos(state.heading) * back + (Math.random() - 0.5) * 2,
          vx: -Math.sin(state.heading) * 6, vy: 1.2, vz: Math.cos(state.heading) * 6,
          life: state.boosting ? 0.5 : 0.85, maxLife: 0.9,
          size: state.boosting ? 2.6 : 1.9,
          alpha: state.boosting ? 0.85 : 0.38,
          color: state.boosting ? '255,160,70' : '255,240,224',
        });
      }
    } else {
      audio.update(state, false);
    }

    // Particles + popup + shake decay.
    for (const pt of ui.particles) {
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      pt.vy += 3.5 * dt;
    }
    ui.particles = ui.particles.filter((pt) => pt.life > 0);
    if (ui.popup) {
      ui.popup.age += dt;
      if (ui.popup.age > 1.6) ui.popup = null;
    }
    ui.crashFlash = Math.max(0, ui.crashFlash - dt * 1.8);
    const shake = ui.crashFlash * 14;
    ui.shakeX = (Math.random() - 0.5) * shake;
    ui.shakeY = (Math.random() - 0.5) * shake;

    renderer.draw(state, ui);
  }
  requestAnimationFrame(frame);
}
