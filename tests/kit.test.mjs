// The kit's pure parts, run by node: walking, meshes, aiming, the HUD's queue, the engine calls.
import test from "node:test";
import assert from "node:assert/strict";
import {v3, MeshBuilder} from "../kit/geom.js";
import {step, spawn, resolve, floorAt, lookDir} from "../kit/walk.js";
import {rayHit, viewRay, fitFov} from "../kit/ray.js";
import {createHud} from "../kit/hud.js";
import * as Engine from "../kit/engine.js";

const room = {boxes: [{x0: -5, z0: -5.2, x1: 5, z1: -5}, {x0: 2, z0: -1, x1: 3, z1: 1, when: (me) => me.gate}],
  floors: [{x0: 0, z0: 2, x1: 4, z1: 3, h: (x) => x * 0.5}]};

test("walk: eased start, never auto-turns, slides on walls", () => {
  let me = spawn(0, 0, Math.PI / 2);  // looking along -z
  me = step(me, {forward: 1, right: 0}, 0.1, room);
  const v1 = Math.hypot(me.vx, me.vz);
  me = step(me, {forward: 1, right: 0}, 0.5, room);
  assert.ok(v1 < Math.hypot(me.vx, me.vz), "speeds up gradually");
  for (let i = 0; i < 100; i++) me = step(me, {forward: 1, right: 0.3}, 0.05, room);
  assert.ok(me.z > -5 - 1e-9 + 0.29, "stays out of the wall");
  assert.equal(me.yaw, Math.PI / 2);
  const d = lookDir(Math.PI / 2, 0);
  assert.ok(Math.abs(d[2] + 1) < 1e-9);
});

test("walk: conditional boxes and ramps", () => {
  assert.equal(resolve(room, {gate: false}, 2.5, 0).x, 2.5);
  assert.notEqual(resolve(room, {gate: true}, 2.5, 0).x, 2.5);
  assert.equal(floorAt(room, 0.4, 2.5, 0), 0.2);
  assert.equal(floorAt(room, 3.8, 2.5, 0), 0, "too high a step from the ground");
});

test("geom: a panel is two triangles facing its normal", () => {
  const m = new MeshBuilder();
  m.panel([0, 1, 0], [0, 0, 1], 2, 1);
  assert.equal(m.count, 4);
  assert.equal(m.indices.length, 6);
  for (let i = 0; i < 4; i++) assert.deepEqual(m.normals.slice(i * 3, i * 3 + 3), [0, 0, 1]);
  assert.equal(v3.len(v3.norm([3, 4, 0])), 1);
});

test("ray: hits a box in front, misses one behind or out of reach", () => {
  const o = [0, 1.6, 0], d = [0, 0, -1];
  assert.equal(rayHit(o, d, [-0.5, 1, -3], [0.5, 2, -2]), 2);
  assert.equal(rayHit(o, d, [-0.5, 1, 2], [0.5, 2, 3]), null);
  assert.equal(rayHit(o, d, [-0.5, 1, -6], [0.5, 2, -5]), null, "past the default reach of 4");
  assert.equal(rayHit(o, d, [-0.5, 1, -6], [0.5, 2, -5], 6), 5);
});

test("ray: the centre of the view looks where the walker looks; fov widens on narrow screens", () => {
  const c = viewRay(0.7, 0.2, 66, 16 / 9, 0, 0), f = lookDir(0.7, 0.2);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(c[i] - f[i]) < 1e-12);
  assert.equal(fitFov(66, 16 / 9, 74), 66);
  assert.ok(fitFov(66, 0.5, 74) > 100 - 1e-9);
  assert.ok(fitFov(66, 1, 74) > 73 && fitFov(66, 1, 74) < 75);
});

test("hud: captions queue, skip repeats, urgent clears; objective rewrites", () => {
  globalThis.requestAnimationFrame = (fn) => fn();
  const el = (id) => ({id, textContent: "", hidden: true, classList: {add() {}, remove() {}}});
  const els = {caption: el("caption"), objective: el("objective")};
  let carded = false;
  const hud = createHud({$: (id) => els[id], carded: () => carded, objectiveText: (t) => t.replace(/^Next: /, "")});
  hud.say("one"); hud.say("one"); hud.say("two");
  hud.captions(0);
  assert.equal(els.caption.textContent, "one");
  hud.captions(7000); hud.captions(7001);
  assert.equal(els.caption.textContent, "two");
  hud.say("three"); hud.say("now", 1000, true);
  carded = true; hud.captions(20000); hud.captions(20001);
  assert.equal(els.caption.textContent, "two", "nothing new while a card is up");
  carded = false; hud.captions(20002);
  assert.equal(els.caption.textContent, "now");
  hud.objective("Next: the door");
  assert.equal(els.objective.textContent, "the door");
});

test("engine: meshes and rows go through the module's heap and are freed", () => {
  const heap = new ArrayBuffer(1 << 16);
  let next = 8; const live = new Set(), calls = [];
  const mod = {
    HEAPF32: new Float32Array(heap),
    _malloc(n) { const p = next; next += (n + 7) & ~7; live.add(p); return p; },
    _free(p) { live.delete(p); },
    _tangle_mesh(...a) { calls.push(["mesh", ...a]); return 0; },
    _tangle_texture(...a) { calls.push(["texture", ...a]); return 0; },
  };
  const E = Engine.plumbing(() => mod, "test");
  E.boardMesh(7, {w: 2, h: 1, rgba: new Uint8Array(8)}, [0, 1, 0], [0, 0, 1], 1, 1);
  assert.deepEqual(calls.map((c) => c[0]), ["texture", "mesh"]);
  const mc = calls[1];
  assert.equal(mc[1], 7); assert.equal(mc[6], 4); assert.equal(mc[8], 6); assert.equal(mc[9], 7); assert.equal(mc[10], Engine.MESH_UNLIT);
  let got = null;
  E.rows((ptr, n) => { got = [Array.from(new Float32Array(heap, ptr, 4)), n]; }, [[1, 2], [3, 4]]);
  assert.deepEqual(got, [[1, 2, 3, 4], 2]);
  assert.equal(live.size, 0, "everything put on the heap is freed");
});
