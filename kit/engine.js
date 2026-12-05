// The room engine's page side: loading engine/tangle-engine.{js,wasm} through the Strata web kit's
// loader, and handing it textures, meshes and rows of primitives (engine/host.cpp's calls). The
// module is reached through getMod(), so these can be made before the engine has loaded.
import {MeshBuilder} from "./geom.js";

export const MESH_UNLIT = 1, LATE = 0x10000;   // mesh flags: no lighting; draw after the rest (big surfaces)
export const EMPTY = {positions: [], normals: [], colors: [], uvs: [], indices: []};
export const MIN_HFOV = 74;                    // the narrowest horizontal field of view, in degrees

/** Loads the engine (window.StrataLoader, engine/strata-loader.js) and resolves to its module. */
export function load(title, {poster = "assets/poster.jpg", base = "engine"} = {}) {
  return StrataLoader.load({script: `${base}/tangle-engine.js`, factory: "createTangleEngine", wasm: `${base}/tangle-engine.wasm`,
    title, poster, fallback: {href: "https://get.webgl.org/webgl2/", text: "Check WebGL 2 on this computer"}});
}

/** The WebGL 2 renderer's name, or "" when it can't be read. */
export function rendererName() {
  try {
    const g = document.createElement("canvas").getContext("webgl2");
    const x = g.getExtension("WEBGL_debug_renderer_info");
    return String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER));
  } catch (e) { return ""; }
}
/** A software renderer (SwiftShader, llvmpipe): the game draws less. */
export function isSoftware(name = rendererName()) { return /swiftshader|llvmpipe|software/i.test(name); }

/** The engine calls, bound to the module getMod() returns. name prefixes console errors. */
export function plumbing(getMod, name) {
  const heap = () => new Uint8Array(getMod().HEAPF32.buffer);
  function put(typed) {
    const mod = getMod(), bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    const ptr = mod._malloc(Math.max(bytes.length, 4));
    heap().set(bytes, ptr);
    return ptr;
  }
  // img: {w, h, rgba}
  function texture(slot, img) {
    const mod = getMod(), ptr = put(new Uint8Array(img.rgba.buffer, img.rgba.byteOffset, img.rgba.byteLength));
    try { return mod._tangle_texture(slot, img.w, img.h, ptr, 0); } finally { mod._free(ptr); }
  }
  // mb: a MeshBuilder (geom.js) or {positions, normals, colors, uvs, indices}
  function mesh(slot, mb, textureSlot = -1, flags = 0) {
    const mod = getMod();
    const p = put(new Float32Array(mb.positions)), n = put(new Float32Array(mb.normals));
    const c = put(new Float32Array(mb.colors)), u = mb.uvs.length ? put(new Float32Array(mb.uvs)) : 0;
    const i = put(new Uint32Array(mb.indices));
    try {
      const bad = mod._tangle_mesh(slot, p, n, c, u, mb.positions.length / 3, i, mb.indices.length, textureSlot, flags);
      if (bad && mb.positions.length) console.error(`${name}: the engine refused mesh slot ${slot}`);
      return bad;
    } finally { [p, n, c, u, i].forEach((x) => x && mod._free(x)); }
  }
  // fn: one of the module's row calls (mod._tangle_items, _tangle_points, _tangle_lights); list: rows of numbers
  function rows(fn, list) {
    const flat = new Float32Array(list.flat());
    const ptr = put(flat.length ? flat : new Float32Array(1));
    try { fn(ptr, list.length); } finally { getMod()._free(ptr); }
  }
  // A flat, unlit, textured board: img on a w x h panel centred at c, facing normal (up: its top edge's direction).
  function boardMesh(slot, img, c, normal, w, h, up) {
    texture(slot, img);
    const m = new MeshBuilder();
    m.panel(c, normal, w, h, up);
    mesh(slot, m, slot, MESH_UNLIT);
  }
  return {heap, put, texture, mesh, rows, boardMesh};
}
