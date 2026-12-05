// The room tones and footsteps are named by the game; the chords and pitches stay as Tangle's.
import test from "node:test";
import assert from "node:assert/strict";

class Param { constructor() { this.value = 0; } setTargetAtTime(v) { this.target = v; } setValueAtTime() {} linearRampToValueAtTime() {} exponentialRampToValueAtTime() {} }
class Node { constructor() { this.gain = new Param(); this.frequency = new Param(); this.Q = new Param(); } connect() {} start() {} stop() {} }
const made = {bandpass: []};
class Ctx {
  constructor() { this.currentTime = 0; this.sampleRate = 100; this.destination = new Node(); this.state = "running"; }
  createGain() { return new Node(); }
  createOscillator() { return new Node(); }
  createBiquadFilter() { const n = new Node(); made.bandpass.push(n); return n; }
  createBuffer(c, n) { return {getChannelData: () => new Float32Array(n)}; }
  createBufferSource() { return new Node(); }
}
globalThis.window = {AudioContext: Ctx};

test("audio: roomNames maps the game's rooms onto the six tones, in order", async () => {
  const A = await import("../kit/audio.js");
  assert.throws(() => A.roomNames(["a"]));
  A.roomNames(["hub", "cut", "bet", "furn", "stack", "prv"]);
  A.start();
  const rnd = Math.random; Math.random = () => 0.5;
  const pitch = (s) => { A.step(s); return made.bandpass[made.bandpass.length - 1].frequency.value; };
  try {
    assert.deepEqual(["hub", "cut", "bet", "furn", "stack", "prv", "wood", "hall"].map(pitch), [420, 300, 520, 380, 610, 470, 700, 420]);
  } finally { Math.random = rnd; }
});
