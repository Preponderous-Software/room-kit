// The room game's shell: everything around the rooms that every room game does the same way.
//
//   - the engine: loading it, its calls (texture, mesh, rows, boardMesh), the Strata kit view
//   - the cards: title, pause menu and debrief panel, the settings in the menu, start over
//   - input: keys, the locked mouse, a drag on the view, the touch stick and Use button
//   - the HUD's captions and objective (hud.js)
//   - the field of view and the look ray (ray.js)
//
// The game keeps its rooms, its words, its save and its frame. It hands the shell what it needs
// through createShell's options (the hooks below) and calls the shell's functions back. The page
// (index.html) supplies the elements by id: view (the canvas), caption, objective, title, menu,
// panel, panel-title, panel-what, panel-why, panel-ok, begin, fresh, resume, restart, menubtn,
// fov, textsize, sens, invert, soundon, keys, how, stick, knob, use.
//
//   const shell = createShell({
//     name, title,                 console prefix ("tangle"); the loading card's title ("Tangle")
//     state,                       the game's state: the shell reads and sets state.card, reads state.room
//     settings, settingsKey,       the settings object ({sens, invert, sound, fov, text}) and its storage key
//     saveKey, store,              the progress key ("Start over" writes "{}" to it); store: {get, set}
//     me,                          () => the walker ({x, y, z, yaw, pitch}, walk.js)
//     focus, press,                () => what the crosshair is on ({id} or null); press(id)
//     save,                        () => save progress (on hide and page close)
//     hasProgress, begin,          the title card says Continue when hasProgress; begin() runs after Begin
//     help,                        {touch: [[key, what]...], desk: [...], howTouch, howDesk} (HTML)
//     onKey,                       (e) => the game's own keys (number keys and so on), optional
//     beforePlay,                  () => true when the game showed a card itself as the player left one, optional
//     objectiveText,               (text) => text, to rewrite every objective, optional
//     driven, touchFirst,          optional: default from the address (?drive=1) and the pointer
//   });
import * as Audio from "./audio.js";
import * as Walk from "./walk.js";
import * as Engine from "./engine.js";
import {createHud} from "./hud.js";
import {viewRay, fitFov as fovFor} from "./ray.js";

export const params = new URLSearchParams(location.search);
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } },
};
/** A stored JSON object, or {} when there is none or it doesn't parse. */
export function readJSON(k, from = store) { try { return JSON.parse(from.get(k) || "{}"); } catch (e) { return {}; } }
export const SETTINGS_DEFAULTS = {sens: 1, invert: false, sound: true, fov: 66, text: 1};
/** The settings stored under k: the defaults, overridden by whatever was stored. */
export function loadSettings(k, from = store) { return Object.assign({...SETTINGS_DEFAULTS}, readJSON(k, from)); }

const PITCH = 1.2;
const clampPitch = (p) => Math.min(Math.max(p, -PITCH), PITCH);

export function createShell(o) {
  const $ = (id) => document.getElementById(id);
  const canvas = $("view");
  const {state, settings} = o;
  const st = o.store || store;
  const driven = o.driven ?? params.get("drive") === "1";
  const touchFirst = o.touchFirst ?? matchMedia("(pointer: coarse)").matches;
  let mod = null, kit = null;
  const view = {ambient: 0.45, fov: 66};   // set from settings at boot
  document.documentElement.style.setProperty("--ui", settings.text);

  const engine = Engine.plumbing(() => mod, o.name);
  const hud = createHud({$, carded: () => !!state.card, objectiveText: o.objectiveText});

  function saveSettings() { st.set(o.settingsKey, JSON.stringify(settings)); }

  // ---------------------------------------------------------------- cards
  const afterCard = [];
  let pendingDebrief = null;
  /** Runs fn now, or once the player is back in the rooms if a card is up. */
  function after(fn) { if (state.card) afterCard.push(fn); else fn(); }
  function setCard(name) {
    for (const id of ["title", "menu", "panel"]) $(id).hidden = id !== name;
    state.card = name;
    document.body.classList.toggle("carded", !!name);
    if (name && document.pointerLockElement) document.exitPointerLock();
    if (name) keys.clear();
    holdView(!!name);
  }
  // While a card is up nothing in the rooms needs to move, so stop drawing them: on a slow, software-
  // rendered machine each frame can take a second or more, and the card's buttons wait behind it. A
  // frame or two still draws first, so the rooms show (dimmed) behind the card.
  function holdView(hold) {
    if (!kit || driven) return;
    if (hold) {
      requestAnimationFrame(() => requestAnimationFrame(() => { if (state.card) kit.running = false; }));
    } else {
      // A loop frame still pending from before the hold was asked for earlier than this one, so it
      // runs first, sees running is false and stops: there is never a second loop.
      requestAnimationFrame(() => {
        if (state.card || kit.running) return;
        document.dispatchEvent(new Event("visibilitychange"));  // the kit restarts its frame-time window
        kit.start();
      });
    }
  }
  function play() {  // leave a card and go back to the rooms
    setCard(null);
    if (pendingDebrief) { const d = pendingDebrief; pendingDebrief = null; debrief(d); return; }
    if (o.beforePlay && o.beforePlay()) return;
    while (afterCard.length) afterCard.shift()();
    Audio.start(); Audio.setMuted(!settings.sound); Audio.room(state.room);
    if (!touchFirst && !driven) lockPointer();
    canvas.focus();
  }
  // Chrome refuses a re-lock within about a second of Esc (and says so through a promise): then a
  // click on the view locks it.
  function lockPointer() {
    try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* unsupported */ }
  }
  /** Shows the debrief panel ({title, what, why}); if a card is up, once the player leaves it. */
  function debrief(d) {
    if (state.card) { pendingDebrief = d; return; }  // shown when the player is back in the rooms
    const {title, what, why} = d;
    $("panel-title").textContent = title; $("panel-what").textContent = what; $("panel-why").textContent = why;
    setCard("panel"); $("panel-ok").focus();
  }
  let restartArmed = false;
  function openMenu() {
    restartArmed = false; $("restart").textContent = "Start over"; $("restart").classList.remove("danger");
    setCard("menu"); $("resume").focus();
  }
  $("panel-ok").addEventListener("click", play);
  $("begin").addEventListener("click", () => { play(); o.begin(); });
  let freshArmed = false;
  $("fresh").addEventListener("click", (e) => {
    if (!freshArmed) { freshArmed = true; e.target.textContent = "Sure? This forgets your progress"; return; }
    st.set(o.saveKey, "{}"); location.reload();
  });
  $("resume").addEventListener("click", play);
  $("restart").addEventListener("click", (e) => {
    if (!restartArmed) { restartArmed = true; e.target.textContent = "Sure? This forgets your progress"; e.target.classList.add("danger"); return; }
    st.set(o.saveKey, "{}"); location.reload();
  });
  $("menubtn").addEventListener("click", () => openMenu());
  $("fov").value = settings.fov; $("textsize").value = String(settings.text);
  $("fov").addEventListener("input", (e) => { settings.fov = Number(e.target.value); saveSettings(); });
  $("textsize").addEventListener("change", (e) => { settings.text = Number(e.target.value); document.documentElement.style.setProperty("--ui", settings.text); saveSettings(); });
  $("sens").value = settings.sens; $("invert").checked = settings.invert; $("soundon").checked = settings.sound;
  $("sens").addEventListener("input", (e) => { settings.sens = Number(e.target.value); saveSettings(); });
  $("invert").addEventListener("change", (e) => { settings.invert = e.target.checked; saveSettings(); });
  $("soundon").addEventListener("change", (e) => { settings.sound = e.target.checked; Audio.setMuted(!settings.sound); saveSettings(); });

  const help = o.help;
  const KEYS = touchFirst ? help.touch : help.desk;
  $("keys").innerHTML = KEYS.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join("");
  $("how").innerHTML = touchFirst ? help.howTouch : help.howDesk;
  if (o.hasProgress) { $("begin").textContent = "Continue"; $("fresh").hidden = false; }

  // ---------------------------------------------------------------- input
  const keys = new Set();
  let camSeen = null;  // the camera as this page last left it; a drag (the kit's) moves it in between
  const seeCam = () => { camSeen = {yaw: kit.cam.yaw, pitch: kit.cam.pitch}; };
  function use() {
    if (state.card) return;
    const f = o.focus();
    if (f) o.press(f.id);
  }
  addEventListener("keydown", (e) => {
    if (state.card === "panel" && (e.key === "Enter" || e.key === "Escape") && document.activeElement !== $("panel-ok")) { play(); return; }
    if (state.card === "menu" && e.key === "Escape") { play(); return; }
    if (state.card) return;
    keys.add(e.code);
    if (e.code === "KeyE" && !e.repeat) use();
    if (o.onKey) o.onKey(e);
    // a tap of PageUp/PageDown tilts a small, fixed step (holding keeps tilting)
    if ((e.code === "PageUp" || e.code === "PageDown") && !e.repeat && kit) {
      kit.cam.pitch = clampPitch(kit.cam.pitch + (e.code === "PageDown" ? 0.06 : -0.06));
      seeCam();
    }
    if (["KeyW", "KeyA", "KeyS", "KeyD", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown"].includes(e.code)) e.preventDefault();
  });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("blur", () => keys.clear());
  canvas.addEventListener("click", () => {
    if (touchFirst || state.card) return;
    if (document.pointerLockElement !== canvas) lockPointer();
    else use();
  });
  // Esc frees the mouse: that is the pause menu (unless a card is already up)
  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement !== canvas && !state.card && !driven && !touchFirst) openMenu();
  });
  document.addEventListener("mousemove", (e) => {
    if (document.pointerLockElement !== canvas || !kit || state.card) return;
    const k = 0.0024 * settings.sens;
    kit.cam.yaw += e.movementX * k;
    kit.cam.pitch = clampPitch(kit.cam.pitch + e.movementY * k * (settings.invert ? -1 : 1));
    seeCam();
  });
  // A drag on the view (touch, or a mouse without the pointer lock) turns the camera through the kit:
  // scale that turn by the look speed and flip it for invert, as the locked mouse is. Call every frame.
  function settleDrag() {
    if (camSeen) {
      const dy = kit.cam.yaw - camSeen.yaw, dp = kit.cam.pitch - camSeen.pitch;
      if (dy || dp) {
        kit.cam.yaw = camSeen.yaw + dy * settings.sens;
        kit.cam.pitch = clampPitch(camSeen.pitch + dp * settings.sens * (settings.invert ? -1 : 1));
      }
    }
    seeCam();
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden && kit) o.save(); });
  addEventListener("pagehide", () => { if (kit) o.save(); });

  // touch: a stick on the left, a Use button on the right; dragging the view looks around (the kit's drag)
  let stickInput = {forward: 0, right: 0, run: false}, stickId = null, stickOrigin = null;
  const stickEl = $("stick"), knob = $("knob");
  stickEl.addEventListener("pointerdown", (e) => { stickId = e.pointerId; stickOrigin = [e.clientX, e.clientY]; stickEl.setPointerCapture(e.pointerId); e.preventDefault(); Audio.start(); });
  stickEl.addEventListener("pointermove", (e) => {
    if (e.pointerId !== stickId) return;
    const dx = e.clientX - stickOrigin[0], dy = e.clientY - stickOrigin[1], R = 56;
    stickInput = Walk.stick(dx, dy, R);
    const m = Math.min(1, Math.hypot(dx, dy) / R), a = Math.atan2(dy, dx);
    knob.style.transform = `translate(${Math.cos(a) * m * R}px, ${Math.sin(a) * m * R}px)`;
  });
  const stickEnd = (e) => { if (e.pointerId !== stickId) return; stickId = null; stickInput = {forward: 0, right: 0, run: false}; knob.style.transform = ""; };
  stickEl.addEventListener("pointerup", stickEnd); stickEl.addEventListener("pointercancel", stickEnd);
  $("use").addEventListener("click", () => use());
  if (touchFirst) document.body.classList.add("touch");

  /** This frame's walking input ({forward, right, run}, walk.js), and the arrow keys' turning. */
  function input(dt) {
    const k = (c) => keys.has(c);
    let forward = (k("KeyW") || k("ArrowUp") ? 1 : 0) - (k("KeyS") || k("ArrowDown") ? 1 : 0);
    let right = (k("KeyD") ? 1 : 0) - (k("KeyA") ? 1 : 0);
    // the arrow keys turn at a steady 1.8 rad a second (about 103 degrees), whatever the frame rate
    if (k("ArrowLeft") && kit) { kit.cam.yaw -= 1.8 * dt * settings.sens; seeCam(); }
    if (k("ArrowRight") && kit) { kit.cam.yaw += 1.8 * dt * settings.sens; seeCam(); }
    // Page Up / Page Down tilt the view (for keyboard-only players)
    if ((k("PageUp") || k("PageDown")) && kit) {
      kit.cam.pitch = clampPitch(kit.cam.pitch + (k("PageDown") ? 1 : -1) * 0.8 * dt * settings.sens);
      seeCam();
    }
    if (stickId != null) { forward = stickInput.forward; right = stickInput.right; }
    return {forward, right, run: k("ShiftLeft") || k("ShiftRight") || stickInput.run};
  }

  // ---------------------------------------------------------------- view
  const aspect = () => canvas.clientWidth / Math.max(1, canvas.clientHeight);
  /** Widens the field of view on narrow screens; call every frame. */
  function fitFov() {
    const f = fovFor(settings.fov, aspect(), Engine.MIN_HFOV);
    if (Math.abs(f - view.fov) > 0.1) { view.fov = f; mod._tangle_view(view.ambient, view.fov); }
  }
  /** Normalised device coords -> the world direction from the walker's eye. */
  function screenRay(nx, ny) { const me = o.me(); return viewRay(me.yaw, me.pitch, view.fov, aspect(), nx, ny); }

  /** Loads the engine and makes the view. frame(t, now) runs every frame; after(t, now) after it,
   *  optional; aim(dir) => {id} or null finds what a tap hits. Resolves to {mod, kit}. */
  async function boot({frame, after: afterFrame, aim}) {
    mod = await Engine.load(o.title);
    const software = Engine.isSoftware();
    mod._tangle_configure(software ? 0 : 1, driven ? 1 : 0);
    const me = o.me();
    const opts = {
      module: mod, canvas,
      camera: {yaw: me.yaw, pitch: me.pitch, dist: 1, tx: me.x, ty: me.y + Walk.EYE, tz: me.z},
      limits: {minPitch: -PITCH, maxPitch: PITCH, minDist: 1, maxDist: 1},
      idleOrbit: false, dprCap: software ? 0.75 : 1.5, quality: software ? 0 : undefined,
      frame,
    };
    if (afterFrame) opts.after = afterFrame;
    Object.assign(opts, {
      onKey: (e) => e.key !== "Tab",
      pick: (x, y) => aim(screenRay(x / canvas.clientWidth * 2 - 1, 1 - y / canvas.clientHeight * 2)),
      idOf: (hit) => hit.id,
      onTap: (hit) => { if (touchFirst && hit && !state.card) o.press(hit.id); },
      // still slow at the lowest tier: fewer pixels and brighter ambient instead of point lights
      onSlow: () => { kit.dprCap = Math.max(0.5, kit.dprCap * 0.75); view.ambient = 0.62; mod._tangle_view(view.ambient, view.fov); },
      onFatal: (code, msg) => StrataLoader.fallback(code, msg),
    });
    kit = StrataKit.create(opts);
    view.ambient = software ? 0.62 : 0.45; view.fov = settings.fov;
    mod._tangle_view(view.ambient, view.fov);
    return {mod, kit};
  }
  /** After the game has built its rooms: the title card (or, driven, straight in: welcome()), start
   *  drawing, and take the loading card down. */
  function ready(welcome) {
    if (driven) { setCard(null); welcome(); } else { setCard("title"); $("begin").focus(); }
    if (!driven) kit.start();  // setCard("title") above stops it again after the first frame
    // The loader fades out over a few frames, which on a slow machine is seconds of a ghostly "Loading"
    // card over the title. index.html hides it outright once it's done; this makes sure.
    StrataLoader.done();
    for (const l of document.querySelectorAll(".sk-loader")) if (StrataLoader.state === "done") l.hidden = true;
  }
  /** Runs boot's promise and shows the loader's fallback if it fails. */
  function run(p) { p.catch((e) => { console.error(e); StrataLoader.fallback && StrataLoader.fallback("engine", String(e)); }); }

  return {
    $, canvas, driven, touchFirst, params, store: st, view,
    get mod() { return mod; }, get kit() { return kit; },
    ...engine, ...hud,
    saveSettings, setCard, holdView, play, debrief, after, openMenu, lockPointer,
    keys, use, input, settleDrag, seeCam, fitFov, screenRay,
    boot, ready, run,
  };
}
