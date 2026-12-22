/**
 * Film the 9:16 shorts for a 3D neighbourhood: bundles <place>.ts with the wiki's own scene code,
 * steps its clock frame by frame in headless Chromium and pipes JPEG frames into ffmpeg,
 * then lays a quiet synthesized pad under it (no narration; music can be swapped in on the Mac).
 *
 *   node scripts/neighborhood-3d/shorts/render.mjs seongsu                 full video
 *   node scripts/neighborhood-3d/shorts/render.mjs seongsu --stills 1,13,30   a few PNG stills to /tmp
 *
 * Writes public/videos/neighborhood-3d/<place>-shorts.mp4 and <place>-shorts.jpg (cover).
 * Needs: npm ci (esbuild, three, playwright from the machine), ffmpeg, network for `npm pack pretendard` (font, OFL).
 */
import { execFileSync, spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, copyFileSync, writeFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const name = process.argv[2] ?? "seongsu";
const stillsArg = process.argv.indexOf("--stills");
const stills = stillsArg > 0 ? process.argv[stillsArg + 1].split(",").map(Number) : null;

const work = mkdtempSync(join(tmpdir(), `nb-${name}-`));
execFileSync(join(root, "node_modules/.bin/esbuild"), [join(here, `${name}.ts`), "--bundle", "--format=esm", `--outfile=${join(work, "bundle.js")}`, "--log-level=warning"], { cwd: root, stdio: "inherit" });
copyFileSync(join(here, "page.html"), join(work, "index.html"));
execFileSync("npm", ["pack", "pretendard@1.3.9", "-q", "--pack-destination", work], { stdio: "ignore" });
execFileSync("tar", ["xzf", join(work, "pretendard-1.3.9.tgz"), "-C", work, "package/dist/web/variable/woff2/PretendardVariable.woff2"]);
copyFileSync(join(work, "package/dist/web/variable/woff2/PretendardVariable.woff2"), join(work, "Pretendard.woff2"));

const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = url.startsWith("/data/") ? join(root, "public", url) : join(work, url === "/" ? "index.html" : url);
  if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(0);
const port = server.address().port;

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
page.on("pageerror", (e) => console.error("page:", e));
await page.goto(`http://localhost:${port}/`);
await page.waitForFunction(() => window.__ready === true || window.__err, null, { timeout: 300000 });
const failed = await page.evaluate(() => window.__err);
if (failed) throw new Error(failed);
await page.evaluate(() => document.fonts.ready);
const { duration, fps } = await page.evaluate(() => ({ duration: window.__duration, fps: window.__fps }));

if (stills) {
  for (const s of stills) {
    await page.evaluate((t) => window.__frame(t), s);
    await page.screenshot({ path: `/tmp/nb-still-${s}.jpg`, type: "jpeg", quality: 85 });
    console.log(`/tmp/nb-still-${s}.jpg`);
  }
} else {
  const outDir = join(root, "public/videos/neighborhood-3d");
  mkdirSync(outDir, { recursive: true });
  const wav = join(work, "pad.wav");
  writeFileSync(wav, pad(duration));
  const out = join(outDir, `${name}-shorts.mp4`);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-", "-i", wav,
    "-c:v", "libx264", "-preset", "slow", "-crf", "28", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    "-c:a", "aac", "-b:a", "128k", "-shortest", out], { stdio: ["pipe", "inherit", "inherit"] });
  const frames = Math.round(duration * fps);
  for (let f = 0; f < frames; f++) {
    await page.evaluate((t) => window.__frame(t), f / fps);
    const jpg = await page.screenshot({ type: "jpeg", quality: 92 });
    if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once("drain", r));
    if (f % 150 === 0) console.log(`frame ${f}/${frames}`);
    if (f === Math.round(29 * fps)) writeFileSync(join(outDir, `${name}-shorts.jpg`), jpg);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  console.log(out);
}
await browser.close();
server.close();

/** A slow, quiet minor-key pad (16-bit mono WAV) so the shorts are not silent. */
function pad(seconds) {
  const rate = 44100;
  const n = Math.round(seconds * rate);
  const data = new Int16Array(n);
  const chords = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 207.65, 246.94]]; // Am F G E
  const bar = 6;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const c = chords[Math.floor(t / bar) % chords.length];
    const within = (t % bar) / bar;
    const swell = Math.sin(Math.PI * within) ** 0.6;
    let v = 0;
    for (const f of c) v += Math.sin(2 * Math.PI * f * t) * 0.6 + Math.sin(2 * Math.PI * f * 2.003 * t) * 0.12;
    v += Math.sin(2 * Math.PI * (c[0] / 2) * t) * 0.5;
    const fade = Math.min(1, t / 2, (seconds - t) / 2.5);
    data[i] = Math.max(-1, Math.min(1, v * 0.06 * swell * fade + v * 0.02 * fade)) * 32767;
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + n * 2, 4); header.write("WAVE", 8); header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(n * 2, 40);
  return Buffer.concat([header, Buffer.from(data.buffer)]);
}
