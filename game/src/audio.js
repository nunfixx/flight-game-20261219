// Procedural WebAudio: piston engine + wind that follow the flight model,
// ring chimes, star sparkle, stall beeper and crash thud. No audio assets.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let engineFilter = null;
  let windGain = null;
  let windFilter = null;
  let muted = false;
  let stallBeepAt = 0;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.85;
    master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch tracks throttle.
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineFilter.Q.value = 2.2;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 72;
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 36;
    const g2 = ctx.createGain();
    g2.gain.value = 0.55;
    engineOsc.connect(engineFilter);
    engineOsc2.connect(g2);
    g2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    engineOsc.start();
    engineOsc2.start();

    // Wind: looped noise buffer through a bandpass, gain tracks airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    const wind = ctx.createBufferSource();
    wind.buffer = buffer;
    wind.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 700;
    windFilter.Q.value = 0.55;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    wind.start();
    return true;
  }

  function tone(freq, dur, type, gain, delay = 0, slideTo = null) {
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noiseBurst(dur, gain, freq) {
    if (!ctx) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start();
  }

  return {
    unlock() { ensure(); },
    setMuted(value) {
      muted = value;
      if (master) master.gain.value = muted ? 0 : 0.85;
    },
    get muted() { return muted; },
    /** Continuous engine/wind update from the flight state. */
    update(state, flying) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const rpm = 52 + state.throttle * 78 + (state.boosting ? 22 : 0);
      engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
      engineOsc2.frequency.setTargetAtTime(rpm / 2, t, 0.08);
      engineFilter.frequency.setTargetAtTime(300 + state.throttle * 750, t, 0.1);
      engineGain.gain.setTargetAtTime(flying ? 0.055 + state.throttle * 0.05 : 0, t, 0.15);
      windFilter.frequency.setTargetAtTime(420 + state.speed * 9, t, 0.2);
      windGain.gain.setTargetAtTime(flying ? Math.min(0.16, state.speed / 900) : 0, t, 0.2);
      if (flying && state.stall && t > stallBeepAt) {
        stallBeepAt = t + 0.55;
        tone(1180, 0.16, 'square', 0.045);
      }
    },
    ring(combo) {
      const base = 660 + Math.min(combo, 8) * 55;
      tone(base, 0.34, 'sine', 0.16);
      tone(base * 1.5, 0.42, 'sine', 0.13, 0.07);
    },
    perfect() {
      [880, 1108, 1318, 1760].forEach((f, i) => tone(f, 0.4, 'triangle', 0.14, i * 0.06));
    },
    star() {
      tone(1568, 0.22, 'sine', 0.12);
      tone(2093, 0.3, 'sine', 0.10, 0.06);
    },
    crash() {
      noiseBurst(0.7, 0.5, 320);
      tone(72, 0.8, 'sine', 0.4, 0, 34);
    },
    landed() {
      noiseBurst(0.25, 0.16, 900);
      tone(523, 0.3, 'triangle', 0.12, 0.05);
      tone(784, 0.42, 'triangle', 0.12, 0.14);
    },
    complete() {
      [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.55, 'triangle', 0.15, i * 0.11));
    },
    gameover() {
      [392, 330, 262, 196].forEach((f, i) => tone(f, 0.6, 'triangle', 0.14, i * 0.16));
    },
    click() { tone(840, 0.07, 'triangle', 0.08); },
  };
}
