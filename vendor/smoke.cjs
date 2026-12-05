// The room game smoke run: serves the game, boots it in headless Chromium (software WebGL), checks
// it loads with no console errors, walks into its rooms (driven frame by frame, ?drive=1) and plays
// a player's first seconds (title card, Begin, walk, menu, resume).
//
//   node tools/room-kit/smoke.cjs [--shots DIR]      (needs playwright and its Chromium)
//
// The game describes itself in tools/room-kit/smoke.json:
//   {"page": "index.html",                 the page to load
//    "ready": "window.__tangle",           a JS expression that is true once the game has booted
//    "api": "__tangle",                    the game's driving hook (window[api]: pose, card, reset, state, me),
//                                          or null for a page with none (then only the load is checked)
//    "poses": [{"name": "hall", "pose": [x, z, yaw, pitch], "room": "hub"}, ...],
//                                          poses to stand at; room: what state.room must say there
//    "player": true}                       also play the first seconds as a player
// A game that only uses the engine (no window[api]) lists its pages instead; each must boot with no
// console errors, and its "expect" expression (if any) must then be true:
//   {"api": null, "pages": [{"page": "play.html", "ready": "window.__fp", "expect": "...", "settle": 2000}]}
// --shots DIR saves a screenshot per pose (deterministic: frames are driven at fixed times), for
// comparing a change's before and after. SMOKE_PORT picks the server's port (default: any free one).
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..", "..");
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "smoke.json"), "utf8"));
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? path.resolve(process.argv[shotsAt + 1]) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json",
  ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  const file = path.join(root, url.endsWith("/") ? url + "index.html" : url);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(file).pipe(res);
});

function fail(msg) { console.error("smoke: FAIL " + msg); process.exitCode = 1; }

(async () => {
  await new Promise((ok) => server.listen(Number(process.env.SMOKE_PORT || 0), "127.0.0.1", ok));
  const origin = `http://127.0.0.1:${server.address().port}/`;
  const base = origin + (cfg.page || "index.html");
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors = [];
  const watch = (page, tag) => {
    page.on("pageerror", (e) => errors.push(`${tag}: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`${tag}: ${m.text()}`); });
  };
  try {
    if (!cfg.api) {
      for (const [i, p] of (cfg.pages || [{ page: cfg.page, ready: cfg.ready }]).entries()) {
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
        watch(page, p.page);
        await page.goto(origin + p.page, { waitUntil: "commit" });
        await page.waitForFunction(p.ready, null, { timeout: 120000 });
        await page.waitForTimeout(p.settle ?? 1500);
        if (p.expect && !(await page.evaluate(p.expect))) fail(`${p.page}: ${p.expect} is false`);
        else console.log("smoke: booted", p.page);
        if (shots) await page.screenshot({ path: path.join(shots, `page${i}.png`) });
        await page.close();
      }
    } else await driven(browser, base, watch);
  } catch (e) {
    fail(String(e && e.stack || e));
  } finally {
    await browser.close();
    server.close();
  }
  for (const e of errors) fail("console: " + e);
  if (!process.exitCode) console.log("smoke: OK");
})();

// The game's rooms, driven frame by frame, then a player's first seconds.
async function driven(browser, base, watch) {
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    watch(page, "driven");
    await page.goto(base + "?drive=1", { waitUntil: "commit" });
    await page.waitForFunction(cfg.ready, null, { timeout: 120000 });
    console.log("smoke: booted", cfg.page || "index.html");
    {
      await page.evaluate((api) => window[api].reset(), cfg.api);
      let t = 1;
      const drive = async (n) => { for (let i = 0; i < n; i++) { t += 1 / 30; await page.evaluate((tt) => window.__strataKit.drive(tt), t); } };
      for (const p of cfg.poses || []) {
        await page.evaluate(({ api, pose }) => { const g = window[api]; if (g.state.card) g.card(null); g.pose(...pose); }, { api: cfg.api, pose: p.pose });
        await drive(p.frames || 4);
        const got = await page.evaluate((api) => window[api].state.room, cfg.api);
        if (p.room && got !== p.room) fail(`pose ${p.name}: in room ${got}, expected ${p.room}`);
        else console.log(`smoke: pose ${p.name}: room ${got}`);
        if (shots) await page.screenshot({ path: path.join(shots, p.name + ".png") });
      }
    }
    await page.close();
    if (cfg.player) {
      const p2 = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      watch(p2, "player");
      await p2.goto(base, { waitUntil: "commit" });
      await p2.waitForFunction(cfg.ready, null, { timeout: 120000 });
      await p2.evaluate((api) => window[api].reset(), cfg.api);
      await p2.waitForSelector("#begin", { state: "visible", timeout: 30000 });
      if (shots) await p2.screenshot({ path: path.join(shots, "title.png") });
      const z0 = await p2.evaluate((api) => window[api].me.z, cfg.api);
      const x0 = await p2.evaluate((api) => window[api].me.x, cfg.api);
      await p2.click("#begin");
      await p2.keyboard.down("KeyW"); await p2.waitForTimeout(1500); await p2.keyboard.up("KeyW");
      const after = await p2.evaluate((api) => ({ x: window[api].me.x, z: window[api].me.z, card: window[api].state.card }), cfg.api);
      if (after.card) fail(`after Begin a card is still up: ${after.card}`);
      if (Math.hypot(after.x - x0, after.z - z0) < 0.05) fail("W didn't move the player");
      await p2.evaluate((api) => window[api].openMenu(), cfg.api);
      const menu = await p2.evaluate((api) => window[api].state.card, cfg.api);
      if (menu !== "menu") fail(`the menu didn't open (card ${menu})`);
      await p2.click("#resume");
      const resumed = await p2.evaluate((api) => window[api].state.card, cfg.api);
      if (resumed) fail(`Resume left a card up: ${resumed}`);
      console.log(`smoke: player walked ${Math.hypot(after.x - x0, after.z - z0).toFixed(2)} m; menu and resume work`);
    }
  }
}
