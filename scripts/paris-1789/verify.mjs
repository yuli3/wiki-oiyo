/**
 * Quality gate for the Paris 1789 walk. Renders fixed views (every step from above, eye-level spots in the
 * streets, a phone-shaped frame) in headless Chromium and fails when one breaks a measurable rule; the
 * pictures and a contact sheet are for the part only eyes can judge, against QUALITY.md.
 *
 *   NODE_PATH=$(npm root -g) node scripts/paris-1789/verify.mjs [--out dir] [--only name,name] [--large]
 *
 * Needs Playwright (global here) and esbuild (from the repo). About a minute without a GPU.
 */
import { createServer } from "node:http";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve("playwright", { paths: [process.cwd(), ...(process.env.NODE_PATH ?? "").split(":").filter(Boolean)] }));
const ROOT = resolve(fileURLToPath(import.meta.url), "../../..");
const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const OUT = resolve(arg("--out", join(ROOT, "node_modules/.cache/paris-1789-verify")));
const only = arg("--only", "")?.split(",").filter(Boolean);
const large = process.argv.includes("--large");

/** Eye-level spots: a street of the plan, how far along it, which way to look. */
const VIEWS = [
  ...["above-town", "above-reveillon", "above-morning", "above-court", "above-guns", "above-surrender", "above-razed"].map((name, step) => ({ name, step })),
  { name: "eye-saint-antoine", step: 0, street: "Rue Saint Antoine", t: 0.42, back: false },
  { name: "eye-faubourg", step: 0, street: "Grande rue du Faubourg Saint Antoine", t: 0.12, back: false },
  { name: "eye-side-street", step: 0, street: "Rue des Tournelles", t: 0.4, back: false },
  { name: "eye-place-royale", step: 0, at: [-281, 229], yaw: 24 },
  { name: "eye-fortress", step: 2, fort: [22, -66], yaw: 118, pitch: 12 },
  { name: "eye-gate", step: 4, fort: [-88, -20], yaw: 58, pitch: 9 },
  { name: "eye-river", step: 0, at: [-97, -903], yaw: 306, pitch: 1 },
  { name: "eye-people", step: 4, fort: [-60.5, -12], yaw: 232, pitch: -3 },
  { name: "phone-start", step: 0, phone: true },
  { name: "phone-walk", step: 3, phone: true, walk: true },
];

/** The measurable rules. Each says what a visitor would see if it broke. */
const RULES = {
  meanLight: [0.24, 0.62], // too dark or washed out
  crushed: 0.06, // share of near-black pixels
  blown: 0.05, // share of pure-white pixels
  // Mean local contrast in the lower half: below this, surfaces read as flat or blurred. The first version,
  // turned down for its flat surfaces, scored 0.007 to 0.0135 from above and 0.005 in the street.
  detail: { above: 0.018, eye: 0.015 },
  colours: 0.035, // spread of colour: below this, the picture is one tone
  triangles: 2_600_000,
  calls: 140,
  payload: 4.5 * 1024 * 1024, // textures + models sent to the reader
};

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".webp": "image/webp", ".bin": "application/octet-stream" };
const entry = `
  import { createParisScene } from ${JSON.stringify(join(ROOT, "src/lib/paris-1789/scene.ts"))};
  import { PLAN } from ${JSON.stringify(join(ROOT, "src/lib/paris-1789/index.ts"))};
  import { along, lengthOf, fromFortress } from ${JSON.stringify(join(ROOT, "src/lib/paris-1789/logic.ts"))};
  window.open_ = async () => { window.S = await createParisScene(document.getElementById("host")); };
  window.view = (v) => {
    S.setWalk(false); S.go(v.step, true);
    if (v.walk) S.setWalk(true);
    if (v.street) {
      const s = PLAN.streets.filter((s) => s.name.startsWith(v.street)).sort((a, b) => lengthOf(b.pts) - lengthOf(a.pts))[0];
      if (!s) throw new Error("no street " + v.street);
      const { p, dir } = along(s.pts, lengthOf(s.pts) * v.t);
      S.stand([p[0] + dir[1] * 1.2, p[1] - dir[0] * 1.2], Math.atan2(dir[0], dir[1]) * 180 / Math.PI + (v.back ? 180 : 0) + (v.look ?? 0), v.pitch ?? 5);
    }
    if (v.at) S.stand(v.at, v.yaw, v.pitch ?? 5);
    if (v.fort) S.stand(fromFortress(...v.fort), v.yaw, v.pitch ?? 5);
    const t0 = performance.now();
    S.renderAt(20 + v.step);
    const c = document.createElement("canvas"); c.width = 320; c.height = Math.round(320 * S.canvas.height / S.canvas.width);
    const g = c.getContext("2d"); g.drawImage(S.canvas, 0, 0, c.width, c.height);
    const big = document.createElement("canvas"); big.width = S.canvas.width; big.height = S.canvas.height;
    const bg = big.getContext("2d"); bg.drawImage(S.canvas, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    let sum = 0, crushed = 0, blown = 0; const n = px.length / 4; const ch = [0, 0, 0], ch2 = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) {
      const l = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
      sum += l; if (l < 0.02) crushed++; if (l > 0.985) blown++;
      const d = [px[i] / 255 - l, px[i + 1] / 255 - l, px[i + 2] / 255 - l];
      for (let k = 0; k < 3; k++) { ch[k] += d[k]; ch2[k] += d[k] * d[k]; }
    }
    const h0 = Math.floor(big.height * 0.5), W = big.width, half = bg.getImageData(0, h0, W, big.height - h0).data;
    let det = 0, m = 0;
    for (let y = 1; y < big.height - h0 - 1; y += 2) for (let x = 1; x < W - 1; x += 2) {
      const i = (y * W + x) * 4 + 1; det += Math.abs(4 * half[i] - half[i - 4] - half[i + 4] - half[i - W * 4] - half[i + W * 4]) / 1020; m++;
    }
    return { ...S.stats(), parts: S.parts(), spot: S.spot(), ms: Math.round(performance.now() - t0), meanLight: sum / n, crushed: crushed / n, blown: blown / n, detail: det / m,
      colours: Math.sqrt(ch2.reduce((a, v, k) => a + v / n - (ch[k] / n) ** 2, 0)) };
  };`;

const bundle = await build({ stdin: { contents: entry, resolveDir: ROOT, loader: "ts" }, bundle: true, write: false, format: "iife", minify: true });
const page = '<!doctype html><body style="margin:0"><div id="host" style="width:100vw;height:100vh"></div><script src="/bundle.js"></script>';
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/") return void res.writeHead(200, { "content-type": TYPES[".html"] }).end(page);
  if (path === "/bundle.js") return void res.writeHead(200, { "content-type": TYPES[".js"] }).end(bundle.outputFiles[0].text);
  const file = join(ROOT, "public", path);
  try {
    if (!file.startsWith(join(ROOT, "public"))) throw new Error();
    const body = readFileSync(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/`;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const views = VIEWS.filter((v) => !only.length || only.some((o) => v.name.includes(o)));
const results = [];
async function run(list, viewport, scale) {
  if (!list.length) return;
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale });
  const tab = await context.newPage();
  const errors = [];
  tab.on("console", (m) => ["error", "warning"].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text()) && errors.push(m.text().slice(0, 600)));
  tab.on("pageerror", (e) => errors.push(e.message));
  tab.on("requestfailed", (r) => errors.push(`request failed: ${r.url()}`));
  tab.setDefaultTimeout(180_000);
  await tab.goto(url);
  try {
    await tab.evaluate(() => window.open_());
    for (const v of list) {
      const stats = await tab.evaluate((view) => window.view(view), v);
      await tab.screenshot({ path: join(OUT, `${v.name}.jpg`), type: "jpeg", quality: 88 });
      results.push({ view: v.name, ...stats, errors: errors.splice(0) });
    }
  } catch (e) {
    results.push({ view: list.map((v) => v.name).join("+"), errors: [...errors.splice(0), String(e.message).slice(0, 500)] });
  }
  await context.close();
}
const wide = views.filter((v) => !v.phone);
const size = large ? { width: 1600, height: 900 } : { width: 1200, height: 675 };
const mid = Math.ceil(wide.length / 2);
await Promise.all([run(wide.slice(0, mid), size, 1), run(wide.slice(mid), size, 1), run(views.filter((v) => v.phone), { width: 390, height: 390 }, 2)]);

const bytes = ["images", "models"].flatMap((d) => readdirSync(join(ROOT, "public", d, "paris-1789")).map((f) => statSync(join(ROOT, "public", d, "paris-1789", f)).size)).reduce((a, b) => a + b, 0);
let failed = 0;
const say = (ok, text) => {
  if (!ok) failed++;
  console.log(`${ok ? "pass" : "FAIL"}  ${text}`);
};
say(bytes <= RULES.payload, `payload ${(bytes / 1048576).toFixed(2)} MB (max ${(RULES.payload / 1048576).toFixed(1)})`);
results.sort((a, b) => VIEWS.findIndex((v) => v.name === a.view) - VIEWS.findIndex((v) => v.name === b.view));
for (const r of results) {
  const bad = r.errors.map((e) => `error: ${e}`);
  if (r.meanLight !== undefined) {
    if (r.meanLight < RULES.meanLight[0] || r.meanLight > RULES.meanLight[1]) bad.push(`meanLight ${r.meanLight.toFixed(2)}`);
    for (const k of ["crushed", "blown"]) if (r[k] > RULES[k]) bad.push(`${k} ${r[k].toFixed(3)}`);
    if (r.detail < (r.spot ? RULES.detail.eye : RULES.detail.above)) bad.push(`detail ${r.detail.toFixed(3)}`);
    if (r.colours < RULES.colours) bad.push(`colours ${r.colours.toFixed(3)}`);
    for (const k of ["triangles", "calls"]) if (r[k] > RULES[k]) bad.push(`${k} ${r[k]}`);
    if (r.spot && !r.spot.free) bad.push("the walker stands inside something");
  }
  say(!bad.length, `${r.view.padEnd(18)} light ${r.meanLight?.toFixed(2)} black ${r.crushed?.toFixed(3)} white ${r.blown?.toFixed(3)} detail ${r.detail?.toFixed(3)} colour ${r.colours?.toFixed(3)} tris ${r.triangles} calls ${r.calls}${bad.length ? `\n      ${bad.join("\n      ")}` : ""}`);
}
writeFileSync(join(OUT, "report.json"), JSON.stringify({ bytes, results }, null, 1));
await browser.close();
server.close();
console.log(`${failed ? `${failed} failed` : "all passed"}; pictures in ${OUT}`);
process.exit(failed ? 1 : 0);
