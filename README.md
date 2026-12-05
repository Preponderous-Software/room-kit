# room-kit

The shared first-person room kit behind [Tangle](https://github.com/Preponderous-Software/tangle),
[Inkling](https://github.com/Preponderous-Software/inkling),
[Tapeworks](https://github.com/Preponderous-Software/tapeworks) and (its engine)
[Casework](https://github.com/Preponderous-Software/casework): walk through a house of rooms, each
one a puzzle, in the browser. Static files, no build step for players, no npm package.

| Part | What it is |
| --- | --- |
| `engine/host.cpp` | The engine: a small [Strata](https://github.com/Preponderous-Software/strata) web-kit host. The page hands it textures, meshes and rows of buttons, glow points and lights; each frame it only moves the eye. |
| `engine/build.sh`, `engine/STRATA` | Builds `tangle-engine.{js,wasm}` against the Strata release pinned in `engine/STRATA`, and copies Strata's `strata-kit.js` and `strata-loader.js` beside them. The build is byte-reproducible: CI rebuilds it and fails if the committed files differ. |
| `engine/tangle-engine.{js,wasm}`, `engine/strata-{kit,loader}.js` | The built engine and the Strata web kit's page scripts, committed. (The engine keeps Tangle's names, `tangle-engine` and `createTangleEngine`.) |
| `kit/geom.js` | Meshes in plain arrays (`MeshBuilder`: boxes, panels, cylinders). |
| `kit/walk.js` | First-person walking: eased velocity, sliding along walls, floors at several heights, the touch stick. |
| `kit/audio.js` | Every sound, synthesised: cues, footsteps, a tone per room (`roomNames`), the "warmer" tone, Shepard tones. |
| `kit/ray.js` | Aiming: a ray against a box, the look ray through the view, the field of view for narrow screens. |
| `kit/engine.js` | The engine's page side: loading it, `texture`, `mesh`, `rows`, `boardMesh`. |
| `kit/hud.js` | Captions (queued) and the objective box. |
| `kit/shell.js` | The game shell: the cards (title, pause menu, debrief), the menu's settings, keys, mouse, touch stick and Use button, the view, booting. The game plugs its rooms in through hooks. |
| `vendor/update.sh`, `vendor/check.sh`, `vendor/smoke.cjs` | What a game vendors to pull the kit in, check it hasn't drifted, and smoke-test itself in headless Chromium. |

geom.js, walk.js, ray.js and hud.js are pure, so `npm test` runs them in node.

## How games use it

Each game carries a **vendored, pinned copy** (no submodule, no package):

```
src/kit/*.js                 the kit's modules (kit/), unchanged
engine/                      the engine and Strata's page scripts (engine/), unchanged
tools/room-kit/PIN           the room-kit commit (and its version) the copy came from
tools/room-kit/SHA256SUMS    every vendored file's hash
tools/room-kit/room-kit.conf what to vendor (parts="kit engine", or "engine" for the engine only)
tools/room-kit/update.sh     pulls a kit version in
tools/room-kit/check.sh      fails if a vendored file was edited or differs from the pinned commit
tools/room-kit/smoke.cjs     the headless smoke run; tools/room-kit/smoke.json describes the game
```

The game's CI runs `tools/room-kit/check.sh` (the drift check) and the smoke run beside its own
tests. Fixes to vendored files go here first, then into the games with `update.sh`.

## Updating a game

One command, safe to run unattended (CI can run it and open a pull request):

```sh
tools/room-kit/update.sh            # the kit's main
tools/room-kit/update.sh <sha|tag>  # or a given commit
npm test && node tools/room-kit/smoke.cjs && tools/room-kit/check.sh
```

## Changing the engine or moving to a new Strata

Edit `engine/host.cpp`, then `engine/build.sh` (with emsdk activated, or
`engine/build.sh --install-emsdk` to fetch the pinned emsdk). To move to another Strata release,
`tools/bump-strata.sh <version>` pins it (tarball hash and emsdk version from the release) and
rebuilds; the **bump-strata** workflow does the same in CI and opens a pull request. Commit the
rebuilt files; CI checks they are exactly what the source builds.

## Making a new room game

1. **Start from the newest game's page.** Copy a game's `index.html` (the canvas `#view`, the HUD,
   the title, menu and panel cards, the touch stick: the ids `kit/shell.js` lists), `assets/`,
   `tools/serve.py` and `.github/workflows/test.yml`, and change the title, colours and words.
2. **Vendor the kit.** Copy `vendor/update.sh` to `tools/room-kit/update.sh`, add
   `tools/room-kit/room-kit.conf` (`parts="kit engine"`, `kit_dir=src/kit`, `engine_dir=engine`)
   and run `tools/room-kit/update.sh`. Commit what it writes.
3. **Write the game**, in `src/` beside `src/kit/`:
   - `world.js` (pure): the rooms' geometry as `MeshBuilder` meshes, the walls and floors to collide
     with (`{boxes, floors}`, see `walk.js`), the lights, and `roomAt(x, z)`.
   - `text.js`: plaques and boards drawn on a canvas, as `{w, h, rgba}` textures.
   - your puzzles' rules, pure, with node tests.
   - `game.js`: the state and save (pick a localStorage key and keep it forever), and the shell:

   ```js
   import * as Walk from "./kit/walk.js";
   import * as Audio from "./kit/audio.js";
   import {createShell, store, loadSettings, readJSON} from "./kit/shell.js";

   const SAVE_KEY = "mygame.v1", SETTINGS_KEY = "mygame.settings";
   const saved = readJSON(SAVE_KEY), settings = loadSettings(SETTINGS_KEY);
   const state = {room: "hub", card: "title", frames: 0, solved: {}, seenRooms: new Set(saved.seenRooms || [])};
   let me = Walk.spawn(0, 0, Math.PI / 2, 0), focus = null, kit = null, mod = null;
   Audio.roomNames(["hub", "a", "b", "c", "d", "e"]);   // the hall's tone, then the rooms'

   const shell = createShell({
     name: "mygame", title: "My Game", state, settings, settingsKey: SETTINGS_KEY, saveKey: SAVE_KEY, store,
     me: () => me, focus: () => focus, press, save, hasProgress: state.seenRooms.size > 0,
     begin: () => shell.objective("Go through the first door."),
     help: {touch: [["Stick", "walk"], ["Drag", "look around"]], desk: [["W A S D", "walk"], ["E / click", "use"]],
       howTouch: "<b>Walk</b> with the stick.", howDesk: "<b>Walk</b> with W A S D."},
   });
   const {say, objective, debrief, mesh, rows, boardMesh, input, settleDrag, fitFov} = shell;

   function tick(t, now) {          // every frame: walk, rooms, aim, HUD
     settleDrag(); me.yaw = kit.cam.yaw; me.pitch = kit.cam.pitch; fitFov();
     if (!state.card) me = Walk.step(me, input(1 / 60), 1 / 60, World.collision());
     kit.cam.tx = me.x; kit.cam.ty = me.y + Walk.EYE; kit.cam.tz = me.z; kit.cam.dist = 1;
     // ... rooms, focus = aim(...), prompt
     shell.captions(now);
   }
   shell.run((async () => {
     ({mod, kit} = await shell.boot({frame: tick, aim}));
     buildScene();                   // mesh(...), boardMesh(...), rows(mod._tangle_items, ...)
     shell.ready(() => objective("..."));
     window.__mygame = {state, get me() { return me; }, pose, press, card: shell.setCard, openMenu: shell.openMenu,
       reset() { store.set(SAVE_KEY, "{}"); }};
   })());
   ```

   Tangle's, Inkling's and Tapeworks' `src/game.js` are complete examples (the frame there walks in
   50 ms steps and plays footsteps).
4. **Smoke test it.** Write `tools/room-kit/smoke.json` (the page, its `window.__mygame` hook, a few
   poses and the room each should be in) and run `node tools/room-kit/smoke.cjs`. Add it, the
   tests and `tools/room-kit/check.sh` to CI.

## Licence

MIT (see LICENSE). The engine links Strata (MIT).
