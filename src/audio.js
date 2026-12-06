// Dragon Drift — synthesized audio (no asset files).
// Everything is built from Web Audio oscillators, a shared noise buffer,
// filters and envelopes. Every public call is wrapped so it never throws,
// and calls made before unlock() are silent no-ops (music/engine requests
// are remembered and start as soon as audio is unlocked).

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------
let ctx = null;
let master = null;
let sfxBus = null;
let musicBus = null;
let engineBus = null;
let noiseBuf = null;
let listenersAdded = false;

let muted = false;
let musicEnabled = true;

const MASTER_VOL = 0.9;
const MUSIC_VOL = 0.4;
const ENGINE_VOL = 0.55;

const active = Object.create(null); // name -> live voice count
let activeTotal = 0;
const MAX_TOTAL_VOICES = 32;
const DEFAULT_LIMIT = 3;
const LIMITS = {
  coin: 4, explosion: 4, smallBoom: 4, itemRoll: 2, click: 3, driftLevel: 2,
  hit: 3, wall: 2, land: 2, pass: 2, countdown: 2, go: 1, roar: 2, tornado: 2,
  lap: 1, finalLap: 1, finish: 1, lose: 1, unlock: 2, buy: 2, rocket: 3,
};

const engine = { wanted: false, nodes: null, speed: 0, boost: false, drift: false };

const music = {
  track: -1, // requested track (remembered even before unlock / while disabled)
  timer: null,
  step: 0,
  nextTime: 0,
  intensity: 0,
  out: null, // per-session gain so stopping cuts already-scheduled notes
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteToMidi(s) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(s);
  if (!m) return null;
  return PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
}
const hz = (n) => (typeof n === 'number' ? n : mtof(noteToMidi(n)));

function safe(fn) {
  try {
    const r = fn();
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch (e) { /* never throw */ }
}

function env(param, t, vol, attack, dur) {
  const a = Math.min(attack, dur * 0.5);
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(Math.max(vol, 0.0002), t + a);
  param.exponentialRampToValueAtTime(0.0001, t + dur);
}

function mkFilter(spec, t, dur) {
  const f = ctx.createBiquadFilter();
  f.type = spec.type || 'lowpass';
  f.frequency.setValueAtTime(spec.f || 2000, t);
  if (spec.f2) f.frequency.exponentialRampToValueAtTime(Math.max(10, spec.f2), t + (spec.glide || dur));
  f.Q.value = num(spec.q, 0.8);
  return f;
}

// One enveloped oscillator. s = { t, out, p } (start time, destination, pitch mult)
function tone(s, o) {
  const t = s.t + (o.at || 0);
  const dur = o.dur || 0.2;
  const p = s.p || 1;
  const osc = ctx.createOscillator();
  osc.type = o.type || 'square';
  osc.frequency.setValueAtTime(Math.max(1, o.f * p), t);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2 * p), t + (o.glide || dur));
  if (o.detune) osc.detune.setValueAtTime(o.detune, t);
  const g = ctx.createGain();
  env(g.gain, t, num(o.vol, 0.3), num(o.attack, 0.005), dur);
  let node = osc;
  if (o.filter) {
    const fl = mkFilter(o.filter, t, dur);
    osc.connect(fl);
    node = fl;
  }
  node.connect(g);
  g.connect(o.dest || s.out);
  if (o.vib) {
    const l = ctx.createOscillator();
    l.frequency.value = o.vib[0];
    const lg = ctx.createGain();
    lg.gain.value = o.vib[1] * p;
    l.connect(lg);
    lg.connect(osc.frequency);
    l.start(t);
    l.stop(t + dur + 0.05);
  }
  osc.start(t);
  osc.stop(t + dur + 0.05);
  return osc;
}

// Filtered noise burst. Returns the filter so callers can add automation.
function noise(s, o) {
  const t = s.t + (o.at || 0);
  const dur = o.dur || 0.2;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const fl = ctx.createBiquadFilter();
  fl.type = o.ftype || 'lowpass';
  fl.frequency.setValueAtTime(o.f || 2000, t);
  if (o.f2) fl.frequency.exponentialRampToValueAtTime(Math.max(10, o.f2), t + (o.glide || dur));
  fl.Q.value = num(o.q, 0.8);
  const g = ctx.createGain();
  env(g.gain, t, num(o.vol, 0.3), num(o.attack, 0.005), dur);
  src.connect(fl);
  fl.connect(g);
  g.connect(o.dest || s.out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.05);
  return fl;
}

// Sequence of notes: list of [note, at, dur, vol?]
function seq(s, type, list, vol, extra) {
  let end = 0;
  for (let i = 0; i < list.length; i++) {
    const [n, at, dur, v] = list[i];
    tone(s, Object.assign({ type, f: hz(n), at, dur, vol: num(v, vol) }, extra || {}));
    end = Math.max(end, at + dur);
  }
  return end;
}

// ---------------------------------------------------------------------------
// SFX — each returns its total length in seconds
// ---------------------------------------------------------------------------
function boostSfx(s, level) {
  const b = 1 + (level - 1) * 0.25;
  const d = 0.5 + 0.15 * level;
  noise(s, { ftype: 'bandpass', f: 300 * b, f2: 3500 * b, dur: d, vol: 0.4 + 0.1 * level, q: 1.2, attack: 0.02 });
  tone(s, { type: 'sawtooth', f: 180 * b, f2: 900 * b, dur: d - 0.1, vol: 0.1, attack: 0.02, filter: { type: 'lowpass', f: 2200 } });
  if (level >= 2) tone(s, { type: 'square', f: 440 * b, f2: 1760 * b, dur: 0.3, vol: 0.05, filter: { type: 'lowpass', f: 3000 } });
  if (level >= 3) seq(s, 'triangle', [['E6', 0.05, 0.12], ['G#6', 0.09, 0.12], ['B6', 0.13, 0.12], ['E7', 0.17, 0.2]], 0.07);
  return d + 0.1;
}

const SFX = {
  explosion(s) {
    noise(s, { f: 3500, f2: 80, dur: 1.1, vol: 0.9, q: 0.7 });
    tone(s, { type: 'sine', f: 140, f2: 30, dur: 0.6, vol: 0.9, attack: 0.003 });
    tone(s, { type: 'triangle', f: 70, f2: 35, at: 0.02, dur: 0.9, vol: 0.4 });
    noise(s, { ftype: 'highpass', f: 3000, dur: 0.25, vol: 0.22 });
    return 1.15;
  },
  smallBoom(s) {
    noise(s, { f: 2500, f2: 150, dur: 0.45, vol: 0.6 });
    tone(s, { type: 'sine', f: 180, f2: 50, dur: 0.3, vol: 0.6, attack: 0.003 });
    return 0.5;
  },
  coin(s) {
    tone(s, { type: 'square', f: hz('B5'), dur: 0.08, vol: 0.16 });
    tone(s, { type: 'square', f: hz('E6'), at: 0.07, dur: 0.28, vol: 0.16 });
    return 0.36;
  },
  item(s) {
    const notes = ['C6', 'E6', 'G6', 'C7', 'E7', 'G7'];
    notes.forEach((n, i) => {
      tone(s, { type: 'triangle', f: hz(n), at: i * 0.035, dur: 0.14, vol: 0.14 });
      tone(s, { type: 'square', f: hz(n), at: i * 0.035, dur: 0.08, vol: 0.04 });
    });
    noise(s, { ftype: 'highpass', f: 6000, dur: 0.35, vol: 0.07, attack: 0.05 });
    return 0.5;
  },
  itemRoll(s) {
    tone(s, { type: 'square', f: 1400, dur: 0.035, vol: 0.07 });
    tone(s, { type: 'triangle', f: 2100, dur: 0.03, vol: 0.05 });
    return 0.08;
  },
  rocket(s) {
    noise(s, { f: 500, dur: 0.2, vol: 0.4 });
    noise(s, { ftype: 'bandpass', f: 300, f2: 3000, dur: 0.7, vol: 0.55, q: 1.5, attack: 0.03 });
    tone(s, { type: 'sawtooth', f: 120, f2: 500, dur: 0.5, vol: 0.12, filter: { type: 'lowpass', f: 1200 } });
    return 0.75;
  },
  mine(s) {
    tone(s, { type: 'square', f: 260, f2: 120, dur: 0.07, vol: 0.25, filter: { type: 'lowpass', f: 1500 } });
    noise(s, { f: 900, dur: 0.08, vol: 0.4 });
    tone(s, { type: 'triangle', f: 110, f2: 70, at: 0.07, dur: 0.18, vol: 0.5 });
    tone(s, { type: 'square', f: 180, f2: 90, at: 0.07, dur: 0.05, vol: 0.15, filter: { type: 'lowpass', f: 1200 } });
    return 0.3;
  },
  shield(s) {
    for (let i = 0; i < 3; i++) {
      const m = 1 + i * 0.5;
      tone(s, { type: 'sine', f: 400 * m, f2: 1600 * m, dur: 0.55, vol: 0.11, attack: 0.03, detune: i * 7, vib: [12, 15] });
    }
    noise(s, { ftype: 'highpass', f: 5000, dur: 0.5, vol: 0.06, attack: 0.2 });
    return 0.6;
  },
  shockwave(s) {
    tone(s, { type: 'sine', f: 110, f2: 28, dur: 0.9, vol: 0.9, attack: 0.005 });
    tone(s, { type: 'sawtooth', f: 70, f2: 40, dur: 0.7, vol: 0.25, vib: [8, 6], filter: { type: 'lowpass', f: 1800, f2: 120 } });
    noise(s, { f: 1500, f2: 100, dur: 0.7, vol: 0.45 });
    return 0.95;
  },
  boost: (s) => boostSfx(s, 1),
  boost2: (s) => boostSfx(s, 2),
  boost3: (s) => boostSfx(s, 3),
  driftLevel(s) {
    tone(s, { type: 'triangle', f: 988, dur: 0.14, vol: 0.18 });
    tone(s, { type: 'sine', f: 1480, at: 0.03, dur: 0.16, vol: 0.12 });
    return 0.25;
  },
  crab(s) {
    noise(s, { ftype: 'highpass', f: 1800, dur: 0.06, vol: 0.7, attack: 0.001 });
    tone(s, { type: 'square', f: 400, f2: 90, dur: 0.07, vol: 0.25, filter: { type: 'lowpass', f: 2500 } });
    noise(s, { ftype: 'bandpass', f: 900, at: 0.02, dur: 0.1, vol: 0.35, q: 1.5 });
    const sq = tone(s, { type: 'sine', f: 1000, at: 0.1, dur: 0.28, vol: 0.2, attack: 0.01, vib: [25, 60] });
    sq.frequency.linearRampToValueAtTime(1900 * s.p, s.t + 0.19);
    sq.frequency.linearRampToValueAtTime(1200 * s.p, s.t + 0.36);
    return 0.45;
  },
  plant(s) {
    noise(s, { ftype: 'bandpass', f: 1200, f2: 4500, dur: 0.18, vol: 0.35, q: 2, attack: 0.03 });
    tone(s, { type: 'sine', f: 700, f2: 220, dur: 0.08, vol: 0.35 });
    tone(s, { type: 'triangle', f: 500, f2: 900, at: 0.06, dur: 0.1, vol: 0.12 });
    return 0.25;
  },
  chomp(s) {
    [0, 0.11].forEach((k) => {
      tone(s, { type: 'square', f: 260, f2: 90, at: k, dur: 0.06, vol: 0.28, filter: { type: 'lowpass', f: 2000 } });
      noise(s, { f: 3000, at: k, dur: 0.04, vol: 0.3 });
    });
    return 0.2;
  },
  spike(s) {
    tone(s, { type: 'triangle', f: 3200, dur: 0.18, vol: 0.2 });
    tone(s, { type: 'sine', f: 4800, dur: 0.12, vol: 0.1 });
    noise(s, { f: 2500, at: 0.05, dur: 0.07, vol: 0.55 });
    noise(s, { ftype: 'bandpass', f: 5000, f2: 2000, at: 0.08, dur: 0.4, vol: 0.2, q: 0.8, attack: 0.02 });
    return 0.5;
  },
  saw(s) {
    tone(s, { type: 'sawtooth', f: 150, dur: 0.4, vol: 0.22, attack: 0.02, vib: [28, 25], filter: { type: 'bandpass', f: 1400, q: 2 } });
    tone(s, { type: 'square', f: 152, dur: 0.4, vol: 0.08, attack: 0.02, vib: [28, 25], filter: { type: 'lowpass', f: 2000 } });
    return 0.45;
  },
  hit(s) {
    tone(s, { type: 'sine', f: 520, f2: 160, dur: 0.16, vol: 0.55 });
    tone(s, { type: 'triangle', f: 1040, f2: 320, dur: 0.12, vol: 0.2 });
    noise(s, { ftype: 'bandpass', f: 1000, dur: 0.08, vol: 0.25 });
    tone(s, { type: 'square', f: 700, f2: 180, at: 0.12, dur: 0.45, vol: 0.07, vib: [14, 40], filter: { type: 'lowpass', f: 2500 } });
    return 0.6;
  },
  wall(s) {
    noise(s, { f: 700, dur: 0.2, vol: 0.7 });
    tone(s, { type: 'sine', f: 110, f2: 45, dur: 0.18, vol: 0.6 });
    noise(s, { ftype: 'bandpass', f: 2200, q: 3, at: 0.04, dur: 0.28, vol: 0.15, attack: 0.02 });
    return 0.35;
  },
  land(s) {
    tone(s, { type: 'sine', f: 130, f2: 55, dur: 0.14, vol: 0.5 });
    noise(s, { f: 500, dur: 0.09, vol: 0.3 });
    return 0.2;
  },
  jump(s) {
    tone(s, { type: 'triangle', f: 180, f2: 560, glide: 0.12, dur: 0.3, vol: 0.35, vib: [16, 25] });
    tone(s, { type: 'square', f: 180, f2: 560, glide: 0.12, dur: 0.15, vol: 0.05, filter: { type: 'lowpass', f: 2000 } });
    return 0.35;
  },
  trick(s) {
    const w = tone(s, { type: 'sine', f: 700, f2: 1800, glide: 0.2, dur: 0.4, vol: 0.22, attack: 0.02, vib: [9, 25] });
    w.frequency.linearRampToValueAtTime(2400 * s.p, s.t + 0.38);
    tone(s, { type: 'triangle', f: 1050, f2: 2700, glide: 0.2, dur: 0.3, vol: 0.06, attack: 0.02 });
    return 0.45;
  },
  roar(s) {
    // Growl: everything goes through a gain wobbled by a ~32Hz LFO.
    const t = s.t;
    const growl = ctx.createGain();
    growl.gain.value = 0.8;
    growl.connect(s.out);
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(34, t);
    lfo.frequency.linearRampToValueAtTime(24, t + 1.1);
    const lg = ctx.createGain();
    lg.gain.value = 0.35;
    lfo.connect(lg);
    lg.connect(growl.gain);
    lfo.start(t);
    lfo.stop(t + 1.2);
    const lp = { type: 'lowpass', f: 1500, f2: 350, q: 2 };
    tone(s, { type: 'sawtooth', f: 190, f2: 65, dur: 1.1, vol: 0.28, attack: 0.08, filter: lp, dest: growl });
    tone(s, { type: 'sawtooth', f: 197, f2: 68, dur: 1.1, vol: 0.25, attack: 0.08, detune: 15, filter: lp, dest: growl });
    tone(s, { type: 'square', f: 95, f2: 38, dur: 1.1, vol: 0.12, attack: 0.08, filter: { type: 'lowpass', f: 600 }, dest: growl });
    noise(s, { f: 900, f2: 300, dur: 1.1, vol: 0.35, attack: 0.1, dest: growl });
    return 1.2;
  },
  fireball(s) {
    noise(s, { ftype: 'bandpass', f: 1500, f2: 400, dur: 0.55, vol: 0.55, q: 0.9, attack: 0.03 });
    noise(s, { ftype: 'highpass', f: 4000, dur: 0.3, vol: 0.12 });
    tone(s, { type: 'sawtooth', f: 220, f2: 80, dur: 0.4, vol: 0.12, filter: { type: 'lowpass', f: 900 } });
    return 0.6;
  },
  lightning(s) {
    noise(s, { ftype: 'highpass', f: 2000, dur: 0.1, vol: 0.85, attack: 0.001 });
    noise(s, { ftype: 'bandpass', f: 1200, f2: 300, at: 0.02, dur: 0.25, vol: 0.5 });
    noise(s, { f: 400, f2: 120, at: 0.08, dur: 1.3, vol: 0.6, attack: 0.08 });
    tone(s, { type: 'sine', f: 55, f2: 35, at: 0.05, dur: 1.2, vol: 0.4, attack: 0.1 });
    return 1.45;
  },
  freeze(s) {
    tone(s, { type: 'triangle', f: 3000, f2: 500, dur: 0.7, vol: 0.14 });
    tone(s, { type: 'sine', f: 4200, f2: 700, dur: 0.7, vol: 0.08, detune: 10 });
    [2637, 3136, 2349, 3520, 2794].forEach((f, i) => tone(s, { type: 'triangle', f, at: i * 0.08, dur: 0.12, vol: 0.07 }));
    noise(s, { ftype: 'highpass', f: 6000, dur: 0.6, vol: 0.06 });
    return 0.8;
  },
  tornado(s) {
    noise(s, { ftype: 'bandpass', f: 180, f2: 1600, dur: 1.6, vol: 0.55, q: 3, attack: 0.4 });
    noise(s, { ftype: 'bandpass', f: 400, f2: 2400, dur: 1.5, vol: 0.25, q: 5, attack: 0.5 });
    tone(s, { type: 'sine', f: 300, f2: 900, dur: 1.5, vol: 0.05, attack: 0.4, vib: [5, 40] });
    return 1.7;
  },
  giant(s) {
    tone(s, { type: 'sawtooth', f: 55, f2: 110, dur: 0.9, vol: 0.25, attack: 0.03, filter: { type: 'lowpass', f: 300, f2: 1500 } });
    tone(s, { type: 'sine', f: 40, f2: 80, dur: 0.9, vol: 0.6, attack: 0.02 });
    seq(s, 'square', [['C3', 0, 0.2], ['G3', 0.12, 0.2], ['C4', 0.24, 0.55]], 0.1, { filter: { type: 'lowpass', f: 1800 } });
    return 1.0;
  },
  super(s) {
    seq(s, 'square', [['C5', 0, 0.09], ['E5', 0.09, 0.09], ['G5', 0.18, 0.09], ['C6', 0.27, 0.45]], 0.13);
    seq(s, 'triangle', [['C4', 0, 0.09], ['E4', 0.09, 0.09], ['G4', 0.18, 0.09], ['E5', 0.27, 0.45], ['G5', 0.27, 0.45]], 0.14);
    noise(s, { ftype: 'highpass', f: 6000, at: 0.27, dur: 0.4, vol: 0.08 });
    return 0.8;
  },
  wings(s) {
    [0, 0.2].forEach((k) => {
      noise(s, { ftype: 'bandpass', f: 900, f2: 250, at: k, dur: 0.16, vol: 0.45, q: 1.5, attack: 0.03 });
      tone(s, { type: 'sine', f: 200, f2: 120, at: k, dur: 0.1, vol: 0.2 });
    });
    return 0.4;
  },
  countdown(s) {
    tone(s, { type: 'square', f: hz('A4'), dur: 0.2, vol: 0.22, filter: { type: 'lowpass', f: 3500 } });
    return 0.25;
  },
  go(s) {
    tone(s, { type: 'square', f: hz('A5'), dur: 0.6, vol: 0.22, filter: { type: 'lowpass', f: 4000 } });
    tone(s, { type: 'triangle', f: hz('A6'), dur: 0.6, vol: 0.08 });
    return 0.65;
  },
  lap(s) {
    seq(s, 'square', [['G5', 0, 0.08], ['C6', 0.08, 0.08], ['E6', 0.16, 0.08], ['G6', 0.24, 0.28]], 0.13);
    seq(s, 'triangle', [['G4', 0, 0.08], ['C5', 0.08, 0.08], ['E5', 0.16, 0.08], ['C5', 0.24, 0.28]], 0.14);
    return 0.55;
  },
  finalLap(s) {
    const lp = { filter: { type: 'lowpass', f: 2500 } };
    seq(s, 'sawtooth', [['G4', 0, 0.12], ['G4', 0.15, 0.12], ['G4', 0.3, 0.12],
      ['C5', 0.45, 0.75], ['Eb5', 0.45, 0.75], ['G5', 0.45, 0.75]], 0.1, lp);
    seq(s, 'square', [['C3', 0.45, 0.75]], 0.12, lp);
    tone(s, { type: 'sine', f: 90, f2: 60, at: 0.45, dur: 0.5, vol: 0.5 });
    return 1.25;
  },
  finish(s) {
    seq(s, 'square', [['C5', 0, 0.12], ['E5', 0.12, 0.12], ['G5', 0.24, 0.12], ['C6', 0.36, 0.3],
      ['G5', 0.72, 0.12], ['C6', 0.84, 1.0]], 0.13, { filter: { type: 'lowpass', f: 5000 } });
    seq(s, 'triangle', [['E4', 0, 0.3], ['G4', 0.36, 0.3], ['E5', 0.84, 1.0], ['G5', 0.84, 1.0]], 0.12);
    seq(s, 'square', [['C3', 0, 0.3], ['G2', 0.36, 0.3], ['C3', 0.84, 1.0]], 0.12, { filter: { type: 'lowpass', f: 900 } });
    noise(s, { ftype: 'highpass', f: 6000, at: 0.84, dur: 0.8, vol: 0.07, attack: 0.02 });
    tone(s, { type: 'sine', f: 120, f2: 60, at: 0.84, dur: 0.4, vol: 0.4 });
    return 1.9;
  },
  lose(s) {
    const lp = { type: 'lowpass', f: 1200, q: 2 };
    seq(s, 'sawtooth', [['D4', 0, 0.35], ['C#4', 0.38, 0.35], ['C4', 0.76, 0.35]], 0.16, { attack: 0.03, filter: lp });
    tone(s, { type: 'sawtooth', f: hz('B3'), at: 1.14, dur: 0.9, vol: 0.16, attack: 0.03, vib: [6, 8], filter: lp });
    return 2.1;
  },
  click(s) {
    tone(s, { type: 'square', f: 1100, dur: 0.035, vol: 0.1, filter: { type: 'lowpass', f: 4000 } });
    tone(s, { type: 'sine', f: 1600, dur: 0.02, vol: 0.08 });
    return 0.06;
  },
  buy(s) {
    noise(s, { ftype: 'highpass', f: 3000, dur: 0.05, vol: 0.3 });
    tone(s, { type: 'square', f: 1568, at: 0.06, dur: 0.08, vol: 0.09, filter: { type: 'lowpass', f: 4000 } });
    tone(s, { type: 'triangle', f: 2093, at: 0.1, dur: 0.5, vol: 0.2 });
    tone(s, { type: 'sine', f: 2637, at: 0.1, dur: 0.5, vol: 0.12 });
    tone(s, { type: 'sine', f: 3136, at: 0.12, dur: 0.45, vol: 0.08 });
    return 0.65;
  },
  unlock(s) {
    seq(s, 'triangle', [['C6', 0, 0.1], ['E6', 0.07, 0.1], ['G6', 0.14, 0.1], ['C7', 0.21, 0.5]], 0.16);
    seq(s, 'square', [['C5', 0.21, 0.5], ['E5', 0.21, 0.5]], 0.06, { filter: { type: 'lowpass', f: 3000 } });
    noise(s, { ftype: 'highpass', f: 7000, at: 0.2, dur: 0.6, vol: 0.07, attack: 0.1 });
    seq(s, 'sine', [['G7', 0.35, 0.1], ['E7', 0.45, 0.1], ['C8', 0.55, 0.15]], 0.05);
    return 0.85;
  },
  error(s) {
    const lp = { type: 'lowpass', f: 900 };
    tone(s, { type: 'square', f: 120, dur: 0.28, vol: 0.16, filter: lp });
    tone(s, { type: 'square', f: 127, dur: 0.28, vol: 0.12, filter: lp });
    return 0.32;
  },
  pass(s) {
    const fl = noise(s, { ftype: 'bandpass', f: 600, dur: 0.32, vol: 0.35, q: 2, attack: 0.08 });
    fl.frequency.exponentialRampToValueAtTime(2600, s.t + 0.16);
    fl.frequency.exponentialRampToValueAtTime(700, s.t + 0.32);
    return 0.36;
  },
};

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------
function loopNoise() {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  return src;
}

function buildEngine() {
  if (!ctx || engine.nodes) return;
  const t = ctx.currentTime;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.connect(engineBus);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 500;
  lp.Q.value = 2;

  const o1 = ctx.createOscillator();
  o1.type = 'sawtooth';
  o1.frequency.value = 55;
  const o2 = ctx.createOscillator();
  o2.type = 'square';
  o2.frequency.value = 55;
  o2.detune.value = 14;
  const o2g = ctx.createGain();
  o2g.gain.value = 0.5;
  o1.connect(lp);
  o2.connect(o2g);
  o2g.connect(lp);

  // "putt-putt" amplitude wobble tied to rpm
  const am = ctx.createGain();
  am.gain.value = 1;
  const lfo = ctx.createOscillator();
  lfo.type = 'triangle';
  lfo.frequency.value = 10;
  const lfoG = ctx.createGain();
  lfoG.gain.value = 0.25;
  lfo.connect(lfoG);
  lfoG.connect(am.gain);
  lp.connect(am);
  am.connect(out);

  // Boost jet hiss
  const bSrc = loopNoise();
  const bf = ctx.createBiquadFilter();
  bf.type = 'bandpass';
  bf.frequency.value = 1500;
  bf.Q.value = 0.8;
  const bg = ctx.createGain();
  bg.gain.setValueAtTime(0, t);
  bSrc.connect(bf);
  bf.connect(bg);
  bg.connect(engineBus);

  // Drift tire screech
  const sSrc = loopNoise();
  const sf = ctx.createBiquadFilter();
  sf.type = 'bandpass';
  sf.frequency.value = 2800;
  sf.Q.value = 6;
  const sLfo = ctx.createOscillator();
  sLfo.frequency.value = 7;
  const sLfoG = ctx.createGain();
  sLfoG.gain.value = 300;
  sLfo.connect(sLfoG);
  sLfoG.connect(sf.frequency);
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(0, t);
  sSrc.connect(sf);
  sf.connect(sg);
  sg.connect(engineBus);

  [o1, o2, lfo, sLfo].forEach((o) => o.start(t));
  bSrc.start(t, Math.random());
  sSrc.start(t, Math.random());

  engine.nodes = { out, lp, o1, o2, lfo, bg, sg, sources: [o1, o2, lfo, sLfo, bSrc, sSrc] };
  out.gain.setTargetAtTime(0.06, t, 0.1);
  applyEngine();
}

function applyEngine() {
  const n = engine.nodes;
  if (!ctx || !n) return;
  const t = ctx.currentTime;
  const s = clamp(num(engine.speed, 0), 0, 1.7);
  const s1 = Math.min(s, 1);
  let f = 55 + 165 * s1 + (s > 1 ? (s - 1) * 120 : 0);
  if (engine.boost) f *= 1.1;
  n.o1.frequency.setTargetAtTime(f, t, 0.06);
  n.o2.frequency.setTargetAtTime(f, t, 0.06);
  n.lp.frequency.setTargetAtTime(300 + 1600 * Math.min(s, 1.3) + (engine.boost ? 600 : 0), t, 0.08);
  n.lfo.frequency.setTargetAtTime(8 + 30 * s, t, 0.1);
  n.out.gain.setTargetAtTime(0.06 + 0.06 * s1, t, 0.1);
  n.bg.gain.setTargetAtTime(engine.boost ? 0.12 : 0, t, engine.boost ? 0.05 : 0.15);
  n.sg.gain.setTargetAtTime(engine.drift ? 0.1 * clamp(s * 1.5, 0.3, 1) : 0, t, 0.06);
}

function teardownEngine() {
  const n = engine.nodes;
  if (!n || !ctx) { engine.nodes = null; return; }
  engine.nodes = null;
  const t = ctx.currentTime;
  safe(() => n.out.gain.setTargetAtTime(0, t, 0.05));
  safe(() => n.bg.gain.setTargetAtTime(0, t, 0.05));
  safe(() => n.sg.gain.setTargetAtTime(0, t, 0.05));
  n.sources.forEach((src) => safe(() => src.stop(t + 0.4)));
  setTimeout(() => {
    safe(() => n.out.disconnect());
    safe(() => n.bg.disconnect());
    safe(() => n.sg.disconnect());
  }, 600);
}

// ---------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------
function parseMelody(str) {
  return str.split(/\s+/).filter((x) => x && x !== '|').map((tok) => {
    if (tok === '.') return null;
    if (tok === '-') return '-';
    return noteToMidi(tok);
  });
}
function parseChord(c) {
  const m = /^([A-G])([#b]?)(m?)$/.exec(c);
  const pc = (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  return { pc, minor: m[3] === 'm' };
}
function mkTrack(d) {
  return Object.assign({}, d, { mel: parseMelody(d.melody), ch: d.chords.map(parseChord), bars: d.chords.length });
}

// Melody: one token per 8th note (8 per bar). '.' rest, '-' hold previous.
// Bass/drums: 16 chars per bar (16th notes). Bass: R root, 3 third, 5 fifth, 8 octave.
const TRACKS = [
  mkTrack({ // 0 jungle — bouncy
    bpm: 140, lead: 'square', leadVol: 0.09, arp: true, echo: false, percF: 300,
    chords: ['C', 'Am', 'F', 'G', 'F', 'G', 'C', 'C'],
    melody: `E5 . G5 E5 C5 . G4 . | A4 . C5 E5 A5 - G5 . | F5 . A5 F5 C5 . A4 C5 | D5 - B4 . G4 . B4 D5 |
             C6 . A5 . F5 . A5 C6 | B5 - G5 . D5 . G5 B5 | C6 . G5 E5 C5 E5 G5 C6 | E6 - - . C6 . . .`,
    bass: 'R..R..R.R..R..5.',
    kick: 'x..x..x...x..x..', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', perc: '..x..x.x..x..xx.',
  }),
  mkTrack({ // 1 beach — sunny surf rock
    bpm: 150, lead: 'square', leadVol: 0.09, arp: false, echo: true, percF: 0,
    chords: ['G', 'G', 'C', 'D', 'G', 'Em', 'C', 'D'],
    melody: `G4 B4 D5 G5 - D5 B4 D5 | G5 . F#5 . E5 . D5 . | E5 G5 C6 - B5 A5 G5 E5 | F#5 - A5 - D5 . . . |
             B5 . B5 A5 G5 . D5 . | E5 G5 B5 - A5 G5 E5 G5 | C6 . B5 . A5 . G5 E5 | D5 F#5 A5 D6 - . . .`,
    bass: 'R.R.5.R.R.R.5.8.',
    kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', perc: '',
  }),
  mkTrack({ // 2 canyon — western gallop
    bpm: 145, lead: 'triangle', leadVol: 0.2, arp: false, echo: true, percF: 900,
    chords: ['Am', 'Am', 'G', 'Am', 'F', 'G', 'E', 'Am'],
    melody: `A4 - - C5 E5 - D5 C5 | A4 - - - E4 . A4 . | G4 - B4 D5 G5 - F5 D5 | E5 - - - . . . . |
             F5 - E5 F5 A5 - G5 F5 | G5 - F5 G5 B5 - A5 G5 | G#5 - - B5 E5 - D5 B4 | A4 - - - - . . .`,
    bass: 'R.RR5.55R.RR5.88',
    kick: 'x.....x.x.....x.', snare: '....x.......x...', hat: '..x...x...x...x.', perc: 'x..x..x...x..x..',
  }),
  mkTrack({ // 3 volcano — minor, intense
    bpm: 160, lead: 'square', leadVol: 0.09, arp: false, echo: false, percF: 0,
    chords: ['Cm', 'Cm', 'Ab', 'Bb', 'Cm', 'Cm', 'Ab', 'G'],
    melody: `C5 . C5 Eb5 G5 . F5 Eb5 | D5 . Eb5 . C5 - - . | C5 . Eb5 Ab5 G5 . F5 Eb5 | D5 . F5 . Bb5 - - . |
             G5 G5 . G5 Ab5 G5 F5 Eb5 | F5 Eb5 D5 C5 Eb5 - - . | Ab5 . G5 . F5 . Eb5 . | D5 - G4 - B4 - D5 -`,
    bass: 'R.8.R.8.R.8.R.88',
    kick: 'x...x...x...x.x.', snare: '....x.......x..x', hat: 'x.xxx.xxx.xxx.xx', perc: '',
  }),
  mkTrack({ // 4 menu — chill but fun
    bpm: 120, lead: 'triangle', leadVol: 0.2, arp: true, echo: false, percF: 0,
    chords: ['F', 'Dm', 'Bb', 'C', 'F', 'Dm', 'Gm', 'C'],
    melody: `A5 - C6 - A5 . F5 . | D5 - F5 A5 - . G5 . | F5 - D5 - Bb4 . D5 F5 | E5 - - - G5 - - . |
             C6 - A5 . F5 . A5 C6 | D6 - C6 . A5 . F5 . | G5 - Bb5 - D6 . C6 Bb5 | A5 - G5 - E5 - - .`,
    bass: 'R.....5.8.....5.',
    kick: 'x.......x.....x.', snare: '....x.......x...', hat: '..x...x...x...x.', perc: '',
  }),
];

function sec16() {
  const tr = TRACKS[music.track] || TRACKS[0];
  return 60 / (tr.bpm * (1 + 0.06 * music.intensity)) / 4;
}

function drumKick(s) { tone(s, { type: 'sine', f: 150, f2: 45, glide: 0.1, dur: 0.16, vol: 0.55, attack: 0.002 }); }
function drumSnare(s, v) {
  noise(s, { ftype: 'highpass', f: 1200, dur: 0.12, vol: 0.22 * v });
  tone(s, { type: 'triangle', f: 190, f2: 150, dur: 0.06, vol: 0.14 * v });
}
function drumHat(s, v) { noise(s, { ftype: 'highpass', f: 7500, dur: 0.035, vol: 0.08 * v }); }
function drumPerc(s, f) { tone(s, { type: 'triangle', f, f2: f * 0.8, dur: 0.07, vol: 0.13 }); }

function scheduleStep(step, t) {
  const tr = TRACKS[music.track];
  if (!tr || !music.out) return;
  const d16 = sec16();
  const total = tr.bars * 16;
  const st = step % total;
  const bar = Math.floor(st / 16);
  const i = st % 16;
  const ch = tr.ch[bar];
  const s = { t, out: music.out, p: 1 };
  const hot = music.intensity > 0.5;

  // Lead melody (8th-note grid)
  if (i % 2 === 0) {
    const idx = bar * 8 + i / 2;
    const tok = tr.mel[idx];
    if (typeof tok === 'number') {
      let h = 1;
      while (tr.mel[idx + h] === '-') h++;
      const dur = h * 2 * d16 * 0.92;
      const f = mtof(tok);
      const filter = tr.lead === 'square' ? { type: 'lowpass', f: 3200 } : null;
      tone(s, { type: tr.lead, f, dur, vol: tr.leadVol, attack: 0.006, filter });
      if (tr.echo) tone(s, { type: tr.lead, f, at: 3 * d16, dur, vol: tr.leadVol * 0.3, attack: 0.006, filter });
    }
  }

  // Bass
  const b = tr.bass[i];
  if (b && b !== '.') {
    const off = b === 'R' ? 0 : b === '5' ? 7 : b === '8' ? 12 : b === '3' ? (ch.minor ? 3 : 4) : 0;
    let n = 1;
    while (n < 4 && i + n < 16 && tr.bass[i + n] === '.') n++;
    tone(s, { type: 'square', f: mtof(36 + ch.pc + off), dur: n * d16 * 0.85, vol: 0.13, attack: 0.004, filter: { type: 'lowpass', f: 900, q: 1 } });
  }

  // Arpeggio layer (always on some tracks, added on final lap)
  if (tr.arp || hot) {
    const chord = [0, ch.minor ? 3 : 4, 7, 12];
    tone(s, { type: 'triangle', f: mtof(60 + ch.pc + chord[i % 4]), dur: d16 * 0.8, vol: 0.05 });
  }

  // Drums
  if (tr.kick[i] === 'x') drumKick(s);
  if (tr.snare[i] === 'x') drumSnare(s, 1);
  if (tr.hat[i] === 'x') drumHat(s, 1);
  if (tr.perc && tr.perc[i] === 'x') drumPerc(s, tr.percF * (i % 3 === 0 ? 1.33 : 1));
  if (hot) {
    if (tr.hat[i] !== 'x') drumHat(s, 0.6 * music.intensity);
    if (i === 14 || i === 15) drumSnare(s, 0.5);
    if (i % 4 === 2) drumPerc(s, 520);
  }
}

function tick() {
  try {
    if (!ctx || music.track < 0 || !music.out) return;
    const now = ctx.currentTime;
    if (music.nextTime < now - 0.25) music.nextTime = now + 0.05; // recovered from a stall
    let guard = 0;
    while (music.nextTime < now + 0.12 && guard++ < 32) {
      scheduleStep(music.step, music.nextTime);
      music.nextTime += sec16();
      music.step++;
    }
  } catch (e) { /* never throw */ }
}

function haltMusic() {
  if (music.timer) { clearInterval(music.timer); music.timer = null; }
  const out = music.out;
  music.out = null;
  if (out && ctx) {
    safe(() => out.gain.setTargetAtTime(0, ctx.currentTime, 0.04));
    setTimeout(() => safe(() => out.disconnect()), 400);
  }
}

function beginMusic() {
  haltMusic();
  if (!ctx || !musicEnabled || music.track < 0) return;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, ctx.currentTime);
  out.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.05);
  out.connect(musicBus);
  music.out = out;
  music.step = 0;
  music.nextTime = ctx.currentTime + 0.08;
  music.timer = setInterval(tick, 25);
  tick();
}

// ---------------------------------------------------------------------------
// Context lifecycle
// ---------------------------------------------------------------------------
function isHidden() {
  return typeof document !== 'undefined' && !!document.hidden;
}

function onVisibility() {
  if (!ctx) return;
  if (isHidden()) safe(() => ctx.suspend());
  else if (!muted) safe(() => ctx.resume());
}

function createContext() {
  const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : {});
  const AC = g.AudioContext || g.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();

  master = ctx.createGain();
  master.gain.value = muted ? 0 : MASTER_VOL;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 12;
  comp.ratio.value = 6;
  comp.attack.value = 0.003;
  comp.release.value = 0.25;
  master.connect(comp);
  comp.connect(ctx.destination);

  sfxBus = ctx.createGain();
  sfxBus.gain.value = 1;
  sfxBus.connect(master);
  musicBus = ctx.createGain();
  musicBus.gain.value = MUSIC_VOL;
  musicBus.connect(master);
  engineBus = ctx.createGain();
  engineBus.gain.value = ENGINE_VOL;
  engineBus.connect(master);

  const len = Math.floor(ctx.sampleRate * 2);
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

  if (!listenersAdded && typeof document !== 'undefined' && document.addEventListener) {
    listenersAdded = true;
    document.addEventListener('visibilitychange', onVisibility);
  }
  return true;
}

function playSilent() {
  // iOS needs a sound started inside a user gesture to fully unlock output.
  const b = ctx.createBuffer(1, 1, ctx.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = b;
  src.connect(ctx.destination);
  src.start(0);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export const audio = {
  unlock() {
    try {
      const first = !ctx;
      if (first && !createContext()) return;
      if (first || ctx.state !== 'running') {
        safe(() => ctx.resume());
        safe(playSilent);
      }
      if (engine.wanted && !engine.nodes) buildEngine();
      if (music.track >= 0 && musicEnabled && !music.timer) beginMusic();
    } catch (e) { /* never throw */ }
  },

  get muted() { return muted; },
  get musicEnabled() { return musicEnabled; },

  setMuted(m) {
    try {
      muted = !!m;
      if (!ctx) return;
      master.gain.setTargetAtTime(muted ? 0 : MASTER_VOL, ctx.currentTime, 0.02);
      if (!muted && !isHidden() && ctx.state !== 'running') safe(() => ctx.resume());
    } catch (e) { /* never throw */ }
  },

  setMusicEnabled(on) {
    try {
      musicEnabled = !!on;
      if (!musicEnabled) haltMusic();
      else if (ctx && music.track >= 0 && !music.timer) beginMusic();
    } catch (e) { /* never throw */ }
  },

  play(name, opts) {
    try {
      if (!ctx || muted || !noiseBuf) return;
      if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(SFX, name)) return;
      const limit = LIMITS[name] || DEFAULT_LIMIT;
      if ((active[name] || 0) >= limit || activeTotal >= MAX_TOTAL_VOICES) return;
      const o = opts || {};
      const vol = clamp(num(o.volume, 1), 0, 2);
      if (vol <= 0) return;
      const p = clamp(num(o.pitch, 1), 0.25, 4);
      const out = ctx.createGain();
      out.gain.value = vol;
      out.connect(sfxBus);
      const s = { t: ctx.currentTime + 0.005, out, p };
      let dur = 0.5;
      try { dur = num(SFX[name](s), 0.5); } catch (e) { /* ignore */ }
      active[name] = (active[name] || 0) + 1;
      activeTotal++;
      setTimeout(() => {
        active[name] = Math.max(0, (active[name] || 1) - 1);
        activeTotal = Math.max(0, activeTotal - 1);
        safe(() => out.disconnect());
      }, (dur + 0.25) * 1000);
    } catch (e) { /* never throw */ }
  },

  startEngine() {
    try {
      engine.wanted = true;
      if (ctx) buildEngine();
    } catch (e) { /* never throw */ }
  },

  stopEngine() {
    try {
      engine.wanted = false;
      teardownEngine();
    } catch (e) { /* never throw */ }
  },

  setEngine(speed01, boosting, drifting) {
    try {
      engine.speed = num(speed01, 0);
      engine.boost = !!boosting;
      engine.drift = !!drifting;
      applyEngine();
    } catch (e) { /* never throw */ }
  },

  startMusic(trackIndex) {
    try {
      const i = Math.floor(num(trackIndex, -1));
      if (i < 0 || i >= TRACKS.length) return;
      music.track = i;
      music.intensity = 0;
      if (ctx && musicEnabled) beginMusic();
    } catch (e) { /* never throw */ }
  },

  stopMusic() {
    try {
      music.track = -1;
      music.intensity = 0;
      haltMusic();
    } catch (e) { /* never throw */ }
  },

  setMusicIntensity(x) {
    try {
      music.intensity = clamp(num(x, 0), 0, 1);
    } catch (e) { /* never throw */ }
  },
};

export default audio;
