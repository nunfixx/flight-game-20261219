// Keyboard + pointer input. Held keys become flight controls; discrete
// presses (Enter, P, R, M, Esc, digits) are queued as actions for main.js.
// Holding the pointer steers: offset from screen centre banks and pitches.

export function createInput(canvas) {
  const held = new Set();
  const actions = [];
  let pointer = null; // {x, y} in client px while held

  const GAME_KEYS = new Set([
    'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space',
    'KeyA', 'KeyD', 'KeyW', 'KeyS', 'ShiftLeft', 'ShiftRight',
    'ControlLeft', 'ControlRight', 'Equal', 'Minus',
  ]);

  window.addEventListener('keydown', (e) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    held.add(e.code);
    if (e.code === 'Enter' || e.code === 'NumpadEnter') actions.push('confirm');
    else if (e.code === 'KeyP') actions.push('pause');
    else if (e.code === 'KeyR') actions.push('restart');
    else if (e.code === 'KeyM') actions.push('mute');
    else if (e.code === 'Escape') actions.push('escape');
    else if (e.code === 'Digit1') actions.push('course0');
    else if (e.code === 'Digit2') actions.push('course1');
    else if (e.code === 'Digit3') actions.push('course2');
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => { held.clear(); pointer = null; });

  canvas.addEventListener('pointerdown', (e) => {
    pointer = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointer) return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (Math.hypot(e.clientX - pointer.startX, e.clientY - pointer.startY) > 9) {
      pointer.moved = true;
    }
  });
  const release = (e) => {
    if (pointer && !pointer.moved) {
      actions.push({ type: 'click', x: e.clientX, y: e.clientY });
    }
    pointer = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', () => { pointer = null; });

  /** Current flight controls from held keys and pointer steering. */
  function controls() {
    let roll = 0;
    let pitch = 0;
    let throttle = 0;
    if (held.has('ArrowLeft') || held.has('KeyA')) roll -= 1;
    if (held.has('ArrowRight') || held.has('KeyD')) roll += 1;
    if (held.has('ArrowUp') || held.has('KeyW')) pitch += 1;
    if (held.has('ArrowDown') || held.has('KeyS')) pitch -= 1;
    if (held.has('ShiftLeft') || held.has('ShiftRight') || held.has('Equal')) throttle += 1;
    if (held.has('ControlLeft') || held.has('ControlRight') || held.has('Minus')) throttle -= 1;
    if (pointer && pointer.moved) {
      const dx = (pointer.x - window.innerWidth / 2) / (window.innerWidth * 0.32);
      const dy = (window.innerHeight / 2 - pointer.y) / (window.innerHeight * 0.32);
      roll = Math.max(-1, Math.min(1, dx));
      pitch = Math.max(-1, Math.min(1, dy));
    }
    return { pitch, roll, throttle, boost: held.has('Space') };
  }

  return {
    controls,
    /** Drain queued discrete actions. */
    takeActions() {
      return actions.splice(0, actions.length);
    },
  };
}
