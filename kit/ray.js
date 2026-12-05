// Aiming: a ray against an axis-aligned box, and the look ray through a point of the view.
// Pure: no DOM, no engine.
import {v3} from "./geom.js";
import {lookDir} from "./walk.js";

/** Where the ray o + t d (t in [0, far]) enters the box lo..hi, or null if it misses. */
export function rayHit(o, d, lo, hi, far = 4) {
  let t0 = 0, t1 = far;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return null; continue; }
    let a = (lo[i] - o[i]) / d[i], b = (hi[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}

/** The world direction through normalised device coords (nx, ny) for a walker looking along
 *  yaw/pitch, with a vertical field of view of fov degrees and aspect ratio asp. */
export function viewRay(yaw, pitch, fov, asp, nx, ny) {
  const f = lookDir(yaw, pitch), r = v3.norm(v3.cross(f, [0, 1, 0])), u = v3.cross(r, f);
  const th = Math.tan(fov * Math.PI / 360);
  return v3.norm(v3.add(f, v3.add(v3.mul(r, nx * th * asp), v3.mul(u, ny * th))));
}

/** The vertical field of view that keeps the horizontal one at least minH degrees, from the
 *  player's setting (clamped to 100). */
export function fitFov(setting, asp, minH) {
  const need = 2 * Math.atan(Math.tan(minH * Math.PI / 360) / asp) * 180 / Math.PI;
  return Math.min(100, Math.max(setting, need));
}
