// Every sound is synthesised (no recordings): cues, footsteps, a quiet tone for each room, and the
// "warmer" tone that guides you towards a viewpoint. Starts on the first gesture (start()).
//
// Room tones: six soft chords, the hall's first, then four rooms', then a sixth. A game names them
// once, in that order, with roomNames() (before start()); room(name) fades that chord in and the
// rest out, and step(name) gives footsteps that room's pitch ("wood" is a seventh, for stairs and
// ramps). A name with no chord is silent, and its footsteps take the hall's pitch.
let ctx = null, master = null, roomBus = null, warm = null, noise = null;
let muted = false;
const rooms = {};

const CHORDS = [
  [[110, 165, 220], "sine", 0.05],
  [[98, 147, 196, 247], "sine", 0.05],
  [[60, 120, 180], "triangle", 0.035],
  [[82.4, 123.5, 164.8, 207.7], "sine", 0.045],
  [[73.4, 110, 146.8, 174.6], "sine", 0.045],
  [[65.4, 98, 130.8, 155.6], "triangle", 0.03],
];
const STEP_HZ = [420, 300, 520, 380, 610, 470];
let names = ["hub", "tri", "miu", "scr", "list", "prv"];   // Tangle's, the default
let stepHz = null;

/** Names the six room tones, in order (the hall's first). Call before start(). */
export function roomNames(list) {
  if (!Array.isArray(list) || list.length !== CHORDS.length) throw new Error(`audio: roomNames needs ${CHORDS.length} names`);
  names = list.slice(); stepHz = null;
}
function stepPitch(surface) {
  if (!stepHz) { stepHz = {}; names.forEach((n, i) => { stepHz[n] = STEP_HZ[i]; }); stepHz.wood = 700; }
  return stepHz[surface] || 420;
}

export function start() {
  if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = ctx.createGain(); master.gain.value = muted ? 0 : 1; master.connect(ctx.destination);
  roomBus = ctx.createGain(); roomBus.gain.value = 1; roomBus.connect(master);
  // a second of white noise, reused for footsteps
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // room tones: soft chords, faded in by room()
  const chord = (freqs, type, gain) => {
    const g = ctx.createGain(); g.gain.value = 0; g.connect(roomBus);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900; lp.connect(g);
    for (const f of freqs) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
      const og = ctx.createGain(); og.gain.value = gain / freqs.length; o.connect(og); og.connect(lp); o.start();
      // a slow wobble, so the tone breathes
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.07 + Math.random() * 0.05; lg.gain.value = f * 0.003;
      lfo.connect(lg); lg.connect(o.frequency); lfo.start();
    }
    return g;
  };
  CHORDS.forEach(([freqs, type, gain], i) => { rooms[names[i]] = chord(freqs, type, gain); });
  // the warmer tone
  const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = 330;
  const g = ctx.createGain(); g.gain.value = 0; o.connect(g); g.connect(master); o.start();
  warm = {o, g};
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.1);
}

export function room(name) {
  if (!ctx) return;
  for (const [k, g] of Object.entries(rooms)) g.gain.setTargetAtTime(k === name ? 1 : 0, ctx.currentTime, 0.8);
}

// 0 (cold) .. 1 (lined up): louder and higher as you close in.
export function warmth(x) {
  if (!warm) return;
  const t = ctx.currentTime;
  warm.g.gain.setTargetAtTime(x > 0.02 ? 0.015 + 0.06 * x * x : 0, t, 0.12);
  warm.o.frequency.setTargetAtTime(262 + 262 * x, t, 0.12);
}

function note(f, at, dur, gain = 0.12, type = "sine") {
  const t = ctx.currentTime;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = f; o.connect(g); g.connect(master);
  g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(gain, t + at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0005, t + at + dur); o.start(t + at); o.stop(t + at + dur + 0.05);
}

export function step(surface = "hub") {
  if (!ctx) return;
  const src = ctx.createBufferSource(); src.buffer = noise;
  const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
  bp.frequency.value = stepPitch(surface) * (0.9 + Math.random() * 0.2); bp.Q.value = 1.2;
  const g = ctx.createGain(), t = ctx.currentTime;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.11);
  src.connect(bp); bp.connect(g); g.connect(master);
  src.start(t, Math.random() * 0.8, 0.14);
}

export function cue(kind) {
  if (!ctx) return;
  if (kind === "click") note(880, 0, 0.06, 0.05, "square");
  if (kind === "nope") { note(180, 0, 0.12, 0.06, "square"); note(150, 0.08, 0.14, 0.05, "square"); }
  if (kind === "gate") [392, 523, 659, 784].forEach((f, i) => note(f, i * 0.12, 0.7, 0.08));
  if (kind === "solve") [523, 659, 784, 1047, 1319].forEach((f, i) => note(f, i * 0.13, 1.6, 0.09));
  if (kind === "open") [440, 554].forEach((f, i) => note(f, i * 0.07, 0.3, 0.05));
}

// Machinery at work (Tangle's Prover): a burst of relay clicks (called a few times a second while it searches;
// busier as it speeds up), and the thump of its stamp.
function tick(at, freq, gain) {
  const t = ctx.currentTime + at, src = ctx.createBufferSource(); src.buffer = noise;
  const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = freq; bp.Q.value = 6;
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.025);
  src.connect(bp); bp.connect(g); g.connect(master); src.start(t, Math.random() * 0.9, 0.04);
}
export function proverWork(busy = 0.5) {
  if (!ctx) return;
  const n = 2 + Math.round(4 * Math.min(1, busy));
  for (let i = 0; i < n; i++) tick(Math.random() * 0.28, 1800 + Math.random() * 2600, 0.05 + Math.random() * 0.04);
}
export function stamp() {
  if (!ctx) return;
  const t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = noise;
  const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 500;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
  src.connect(lp); lp.connect(g); g.connect(master); src.start(t, 0, 0.2);
  note(90, 0, 0.18, 0.18, "sine");
}

// A Shepard tone for pitch class pc (semitones, any integer): the same note in eight octaves at
// once, loudest in the middle, so a scale of them seems to rise forever without getting high.
export function shepard(pc, dur = 0.35, gain = 0.07, at = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + at, base = 32.7, k = ((pc % 12) + 12) % 12;
  for (let oct = 0; oct < 8; oct++) {
    const pos = oct + k / 12, f = base * Math.pow(2, pos);
    const w = Math.exp(-Math.pow((pos - 4) / 1.6, 2));
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.value = f; o.connect(g); g.connect(master);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * w, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0003, t + dur); o.start(t); o.stop(t + dur + 0.05);
  }
}

// A landing's key, as a rising major chord of Shepard tones.
export function keyChord(pc) {
  if (!ctx) return;
  [0, 4, 7].forEach((iv, i) => shepard(pc + iv, 1.4, 0.05, i * 0.09));
}
