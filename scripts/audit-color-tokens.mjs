#!/usr/bin/env node
// 색 토큰 감사 — 2026-09-02. 토큰 값의 원본: src/styles/oiyo-theme.css (2027-01-02부터)
//
// 두 가지를 본다.
//
// **① 토큰이 원본과 어긋났는가.** 2026-09-02 이전에 `--primary` 가 oiyo 만
// 다른 값이었다 — oiyo 는 더 탁하고 노랬다. 값을 맞춰도 원본이 없으면 다시
// 갈라지므로, 원본을 두고 어긋나면 실패시킨다.
//
// **② 토큰 밖 하드코딩이 늘었는가.** 이게 더 큰 문제다. 실측하면 oiyo 는 색
// 사용의 **81%가 토큰 밖**이다(`text-green-950` 706회, `bg-white` 581회…).
// 그래서 토큰을 바꿔도 화면의 일부에만 적용된다 — 지면·카드·경계는 바뀌고
// 제목·본문은 Tailwind 팔레트 색 그대로 남는다. 깨지지는 않지만 일관되지도
// 않다.
//
// 한 번에 고칠 수 없는 규모라 **예산으로 잡는다.** 지금 수치를 기록해 두고
// 늘면 실패한다. 줄이는 방향으로만 갱신한다.
//
// usage: node scripts/audit-color-tokens.mjs
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { join, basename } from "node:path";

// repo 이름 → 토큰 밖 색 사용 예산. 2026-09-02 실측.
//
// oiyo 는 2026-09-02 에 `bg-white`→`bg-card`(516), `text-green-950`→
// `text-foreground`(704) 를 치환해 7,915 → 6,695 로 줄였다(토큰 비율
// 18.6% → 31.1%). 투명도 변형(`bg-white/[0.04]` 등 67곳)은 건드리지 않았다 —
// 어두운 패널 위의 반투명 흰색이라 "떠 있는 표면"과 뜻이 다르다.
//
// 2026-09-02 두 번째 라운드: `bg-green-50`(308) → `bg-surface-subtle`.
// 기존 토큰 중에는 맞는 값이 없어서 **원본에 토큰을 하나 더했다** —
// `--accent`(0.915)로 옮기면 눈에 띄게 어두워진다. 6,695 → 6,388 (34.3%).
//
// 세 번째 라운드: `bg-green-700`(91) + 짝인 `text-white`(86) →
// `bg-primary` + `text-primary-foreground`. green-700 은 --primary 와 ΔL 이
// 0.027 뿐이라 화면이 바뀌지 않는다. green-600(+0.054)·800(-0.098)·900(-0.160)
// 은 눈에 띄게 달라서 남겨 뒀다. 6,388 → 6,211 (36.1%).
//
// 네 번째 라운드: `bg-green-600`(75) → `bg-primary`. 그런데 그 24곳은 호버로
// `bg-green-700`(= 이미 primary)을 쓰고 있어서, 바탕까지 primary 로 바꾸면
// **호버가 사라진다.** `--primary-hover` 를 더해 호버를 한 단계 더 어둡게
// 했다(ΔL -0.060 은 옮기기 전 호버 폭 -0.054 와 거의 같다). 6,211 → 6,093.
//
// 다섯 번째 라운드: `bg-green-800`(40). 세어 보니 **27곳이 바탕이 아니라
// 호버**였고 그중 22곳은 바탕이 이미 primary 였다. 나머지 13곳은 선택된
// 토글과 강한 CTA — 호버와 같은 의미다. 그래서 `--primary-hover` 를
// `--primary-strong` 으로 **이름을 고치고**(상태마다 비슷한 진녹을 따로 두면
// 어느 것을 써야 할지 알 수 없다) 40곳을 모두 옮겼다. 6,093 → 6,053.
//
// 이 감사가 첫 실행에서 세 가지를 잡았다 — blog 에 팔레트가 아예 적용되지
// 않았고(폰트만 했다), wiki·game 은 `--card-foreground` 를 빠뜨렸고, oiyo 는
// 기록해 둔 예산보다 17개가 늘어 있었다. 셋 다 눈으로는 안 보이는 것들이다.
// 줄이는 방향으로만 갱신한다 — 늘리는 것은 하드코딩을 승인하는 것이다.
const PALETTE_BUDGET = {
  oiyo: 6053,
  blog: 10764,
  wiki: 3200, // 2026-10-05 2차: 흰 바탕 → bg-card, 연한 테두리 → border-border (세운 승인, 눈에 띄는 변화). 호버가 같은 토큰인 줄은 남김.
  game: 7428,
  news: 0, // news 는 처음부터 var(--*) 만 쓴다. 이 0 을 지킨다.
  ai: 0,
};

const TOKEN_CLASS = new RegExp(
  String.raw`\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration|shadow|accent|caret|placeholder)-` +
    String.raw`(?:background|foreground|card|card-foreground|popover|popover-foreground|primary|primary-foreground|` +
    String.raw`secondary|secondary-foreground|muted|muted-foreground|accent|accent-foreground|destructive|border|input|ring|chart-[1-5]|surface-subtle|primary-strong|sidebar[\w-]*)\b`,
  "g",
);
const PALETTE_CLASS = new RegExp(
  String.raw`\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration|placeholder)-` +
    String.raw`(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b`,
  "g",
);

const repoRoot = process.cwd();
// 워크트리 디렉터리명은 repo 이름이 아니다(`.worktrees/oiyotok`). 원격 URL 로
// 판정하되 **규칙으로 유추하지 않는다** — 이름이 제각각이라(`oiyo-astro`,
// `blog-oiyo`, `wiki-oiyo`…) 접두사를 떼는 식의 규칙은 `oiyo-astro` 를
// `astro` 로 만든다. 대응표를 적어 두는 편이 짧고 틀리지 않는다.
const REMOTE_TO_REPO = {
  "oiyo-astro": "oiyo",
  "blog-oiyo": "blog",
  "wiki-oiyo": "wiki",
  "game-oiyo": "game",
  "news-oiyo": "news",
};
let repo = basename(repoRoot);
try {
  const url = execSync("git config --get remote.origin.url", { cwd: repoRoot, encoding: "utf8" }).trim();
  const m = url.match(/([^/]+?)(?:\.git)?$/);
  if (m && REMOTE_TO_REPO[m[1]]) repo = REMOTE_TO_REPO[m[1]];
} catch { /* git 이 없거나 remote 가 없으면 디렉터리명을 쓴다 */ }
const failures = [];

// ── ① 토큰 값 ───────────────────────────────────────────────────────────────
// 2027-01-02 세운: 모든 사이트가 같은 애플 디자인 + 남보라 강조색을 쓴다. 값은 src/styles/oiyo-theme.css
// (company-brain 생성물) 하나이고, 옛 색이 남았는지는 scripts/audit-brand-theme.mjs 가 본다. 여기서는 예산만 본다.

// ── ② 토큰 밖 하드코딩이 늘었는가 ──────────────────────────────────────────
const budget = PALETTE_BUDGET[repo];
if (budget === undefined) {
  console.log(`색 토큰 감사 SKIP — ${repo} 는 예산이 등록되지 않았다.`);
} else {
  const exts = /\.(tsx?|jsx?|astro|css|mdx)$/;
  let tokenCount = 0;
  let paletteCount = 0;
  const top = new Map();
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "dist" || name === ".git") continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (exts.test(name)) {
        const s = readFileSync(p, "utf8");
        tokenCount += (s.match(TOKEN_CLASS) ?? []).length;
        for (const hit of s.match(PALETTE_CLASS) ?? []) {
          paletteCount++;
          top.set(hit, (top.get(hit) ?? 0) + 1);
        }
      }
    }
  };
  if (existsSync(join(repoRoot, "src"))) walk(join(repoRoot, "src"));

  if (paletteCount > budget) {
    const worst = [...top].sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([k, v]) => `${k}(${v})`).join(" ");
    failures.push(
      `토큰 밖 색 사용이 ${paletteCount.toLocaleString()}개다(기록된 ${budget.toLocaleString()}개보다 ${(paletteCount - budget).toLocaleString()}개 늘었다).\n` +
        `      가장 흔한 것: ${worst}\n` +
        `      새 코드는 --background/--foreground/--primary 같은 토큰을 쓴다. 팔레트 색을 직접 쓰면 토큰을 바꿔도 그 화면은 따라오지 않는다.\n` +
        `      기존 것을 줄였다면 예산을 그 수치로 낮춰 잠근다.`,
    );
  }
  if (!failures.length) {
    const pct = tokenCount + paletteCount ? (tokenCount / (tokenCount + paletteCount)) * 100 : 100;
    console.log(
      `색 토큰 감사 PASS — 토큰 밖 ${paletteCount.toLocaleString()}/${budget.toLocaleString()}개 ` +
        `(토큰 비율 ${pct.toFixed(1)}%).`,
    );
  }
}

if (failures.length) {
  console.error("색 토큰 감사 FAIL\n");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
