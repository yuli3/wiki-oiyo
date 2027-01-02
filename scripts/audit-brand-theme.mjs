#!/usr/bin/env node
// Generated from oiyo-company-brain design/audit-brand-theme.mjs.template. Do not edit here.
// 2027-01-02 세운: 모든 사이트가 같은 애플 디자인 + 남보라 강조색. 옛 오이요 결·사이트별 테마 색이 다시 들어오면 실패한다.
// 게임 속 색처럼 일부러 남기는 줄에는 oiyo-theme-ok 를 적는다.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, extname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "src");
const EXT = new Set([".astro", ".css", ".ts", ".tsx", ".jsx", ".js", ".mjs"]);
const OLD = [
  "F4F6EF", "2F5520", "234117", "FAFBF7", "E3E9DA", "D8E0CF", "EDF1E6", "45662B", // oiyo.net, blog, wiki
  "EEF5F4", "17675F", "0F4F48", "F8FCFB", "DCEAE7", "CFE0DC", // tools
  "EFF2F7", "24416B", "E1E7F0", "D3DAE5", // news
  "F7ECEC", "F3EEE2", "F5ECF1", "7D3B5D", "F9ECE4", "B84412", // blog, wiki, show, game
];
const RE = new RegExp(`#(?:${OLD.join("|")})\\b|font[\\w-]*\\s*[:=][^;}]*['\"]Gowun|GowunBatang`, "i");

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (EXT.has(extname(path))) yield path;
  }
}

const hits = [];
for (const file of walk(SRC)) {
  readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    const m = line.match(RE);
    if (m && !line.includes("oiyo-theme-ok")) hits.push(`${relative(ROOT, file)}:${i + 1}  ${m[0]}`);
  });
}
if (!existsSync(join(SRC, "styles/oiyo-theme.css"))) hits.push("src/styles/oiyo-theme.css 가 없어요");
if (hits.length) {
  console.error(`FAIL 옛 테마 색이나 글꼴 ${hits.length}곳. var(--oiyo-*) 나 사이트 토큰을 쓰세요.`);
  for (const hit of hits.slice(0, 40)) console.error("  " + hit);
  process.exit(1);
}
console.log("PASS 옛 테마 색·글꼴 0곳");
