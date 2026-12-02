// Sum the building register (건축물대장 표제부) per 법정동 and decade for building-years.py.
//
// Source: 국토교통부 건축HUB 건축물대장정보 서비스, 공공데이터포털 data 15134735 (getBrTitleInfo).
// The service key is personal: pass it in the DATA_GO_KR_KEY environment variable (the
// "일반 인증키" exactly as the portal shows it) and never commit it. apis.data.go.kr is not
// reachable from every network; run this where it is.
//
//   DATA_GO_KR_KEY=... node scripts/city-timelapse/building-years-harvest.mjs seoul
//   DATA_GO_KR_KEY=... node scripts/city-timelapse/building-years-harvest.mjs busan
//
// It writes scripts/city-timelapse/data/<city>-building-years.json: for every 법정동 its
// name and q = the years by which 10 / 50 / 90 % of the dated floor area (연면적) had its
// 사용승인일. `gu` holds the same three years for each 시군구 as a whole, for places whose
// 법정동 cannot be placed on the map. A 법정동 with fewer than MIN_DATED dated buildings
// among those read is left out.
//
// The files in the repository were made on 2026-12-03: Seoul read 187,876 of 498,676
// records (429 법정동 in the map window), Busan 101,990 of 334,390 (186 법정동).
//
// Limits that shaped it: 100 rows a page, 10,000 calls a day, and a per-second cap that
// answers 429. So a 법정동 with more than MAX_PAGES pages is sampled on evenly spaced
// pages (the register is ordered by lot number, so this spreads over the whole 법정동),
// and calls are spaced GAP_MS apart. Seoul takes about 2,700 calls, Busan about 1,900.

const API = "https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo";
const MAX_PAGES = 8;
const GAP_MS = 350;
const MIN_DATED = 12;
// Decade bins: before 1950 (read as 1930-1950), 1950s, ... 2020s.
const EDGES = [1930, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020, 2027];

const SEOUL_OUTLINES =
  "https://raw.githubusercontent.com/southkorea/seoul-maps/master/juso/2015/json/seoul_neighborhoods_geo_simple.json";
// Busan has no open 법정동 outline to hand, so every code 101..140 of each 구 is tried.
const BUSAN_GU = ["26110", "26140", "26170", "26200", "26230", "26260", "26290", "26320", "26350", "26380", "26410", "26440", "26470", "26500", "26530"];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const decade = (year) => (year < 1950 ? 0 : Math.min(8, Math.floor((year - 1950) / 10) + 1));

/** Years by which 10 / 50 / 90 % of the floor area stood, straight-line inside each decade. */
export function quantiles(area) {
  const sum = area.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return null;
  return [0.1, 0.5, 0.9].map((q) => {
    let before = 0;
    for (let i = 0; i < area.length; i++) {
      if (before + area[i] >= q * sum && area[i] > 0) return Math.round(EDGES[i] + ((q * sum - before) / area[i]) * (EDGES[i + 1] - EDGES[i]));
      before += area[i];
    }
    return EDGES[EDGES.length - 1];
  });
}

/** Harvest a list of 8-digit 법정동 codes (시군구 5 + 동 3). Returns { dongs, gu }. */
export async function harvest(key, codes, log = () => {}) {
  let next = 0;
  let calls = 0;
  const page = async (code, pageNo) => {
    const url = `${API}?serviceKey=${key}&sigunguCd=${code.slice(0, 5)}&bjdongCd=${code.slice(5)}00&numOfRows=100&pageNo=${pageNo}&_type=json`;
    for (let attempt = 0; attempt < 8; attempt++) {
      const at = Math.max(Date.now(), next);
      next = at + GAP_MS;
      await sleep(at - Date.now());
      calls++;
      try {
        const response = await fetch(url);
        if (response.ok) return (await response.json()).response.body;
      } catch {
        // network hiccup: retry below
      }
      await sleep(1500 * (attempt + 1));
    }
    throw new Error(`no answer for ${code} page ${pageNo}`);
  };
  const out = {};
  const guArea = {};
  const queue = [...codes];
  const worker = async () => {
    while (queue.length) {
      const code = queue.shift();
      const sums = { name: "", total: 0, undated: 0, c: Array(9).fill(0), a: Array(9).fill(0) };
      const add = (body) => {
        for (const item of [].concat(body.items?.item ?? [])) {
          if (!sums.name) sums.name = String(item.platPlc ?? "").split(" ").slice(1, 3).join(" ");
          const year = Number(String(item.useAprDay ?? "").trim().slice(0, 4));
          if (!(year >= 1850 && year <= 2026)) {
            sums.undated++;
            continue;
          }
          sums.c[decade(year)]++;
          sums.a[decade(year)] += Number(item.totArea) || 0;
        }
      };
      const first = await page(code, 1);
      sums.total = Number(first.totalCount) || 0;
      add(first);
      const pages = Math.ceil(sums.total / 100);
      const rest =
        pages <= MAX_PAGES
          ? Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2)
          : Array.from({ length: MAX_PAGES - 1 }, (_, i) => Math.round(2 + (i * (pages - 2)) / (MAX_PAGES - 2)));
      for (const pageNo of new Set(rest)) add(await page(code, pageNo));
      const dated = sums.c.reduce((a, b) => a + b, 0);
      const gu = (guArea[code.slice(0, 5)] ??= Array(9).fill(0));
      // Scale a sampled 법정동 back up so that every 법정동 weighs its true size in the 구.
      const read = dated + sums.undated;
      sums.a.forEach((v, i) => (gu[i] += read ? (v * sums.total) / read : 0));
      const q = dated >= MIN_DATED ? quantiles(sums.a) : null;
      if (q) out[code] = { name: sums.name.split(" ").pop(), q };
      log(`${Object.keys(out).length} 법정동, ${calls} calls`);
    }
  };
  await Promise.all([worker(), worker()]);
  return { dongs: out, gu: Object.fromEntries(Object.entries(guArea).map(([code, area]) => [code, quantiles(area)])) };
}

export async function codesFor(city, window) {
  if (city === "busan") return BUSAN_GU.flatMap((gu) => Array.from({ length: 40 }, (_, i) => gu + String(101 + i)));
  const inside = (feature) => {
    let [w, s, e, n] = [180, 90, -180, -90];
    const walk = (v) => {
      if (typeof v[0] === "number") [w, s, e, n] = [Math.min(w, v[0]), Math.min(s, v[1]), Math.max(e, v[0]), Math.max(n, v[1])];
      else v.forEach(walk);
    };
    walk(feature.geometry.coordinates);
    return e > window.west && w < window.east && n > window.south && s < window.north;
  };
  const outlines = await (await fetch(SEOUL_OUTLINES)).json();
  return outlines.features.filter(inside).map((f) => f.properties.EMD_CD);
}

// The windows of bake.py.
export const WINDOWS = {
  seoul: { south: 37.475, north: 37.625, west: 126.885, east: 127.145 },
  busan: { south: 35.035, north: 35.235, west: 128.94, east: 129.2 },
};

if (typeof process !== "undefined" && process.argv[1]?.endsWith("building-years-harvest.mjs")) {
  const { writeFileSync, mkdirSync } = await import("node:fs");
  const key = process.env.DATA_GO_KR_KEY;
  if (!key) throw new Error("Set DATA_GO_KR_KEY");
  for (const city of process.argv.slice(2)) {
    const found = await harvest(key, await codesFor(city, WINDOWS[city]), (line) => process.stdout.write(`\r${city}: ${line}`));
    mkdirSync(new URL("./data/", import.meta.url), { recursive: true });
    writeFileSync(
      new URL(`./data/${city}-building-years.json`, import.meta.url),
      JSON.stringify({ source: "국토교통부 건축HUB 건축물대장정보 서비스 (공공데이터포털 15134735), 표제부", fetched: new Date().toISOString().slice(0, 10), ...found }) + "\n",
    );
    process.stdout.write("\n");
  }
}
