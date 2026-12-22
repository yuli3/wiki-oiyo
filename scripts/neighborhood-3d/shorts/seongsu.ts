/**
 * 9:16 shorts for 3D로 보는 우리 동네 1편 (성수동). Bundled by render.mjs and filmed frame by frame
 * with the same scene code the wiki page uses. Captions are ours, written from the chapter text.
 */
import { NEIGHBORHOODS } from "../../../src/lib/neighborhood-3d/index.ts";
import { createNeighborhoodScene, type ViewOffset } from "../../../src/lib/neighborhood-3d/scene.ts";
import { ease } from "../../../src/lib/neighborhood-3d/logic.ts";

const hood = NEIGHBORHOODS.seongsu;

interface Cut {
  start: number;
  end: number;
  step: number;
  badge: string;
  title: string;
  sub?: string;
  turn?: [number, number];
  zoom?: [number, number];
  /** Extra tilt in degrees (the tall frame shows more sky than the wiki view). */
  tilt?: number;
}

export const FPS = 30;
const FLIGHT = 2.6;

export const CUTS: Cut[] = [
  { start: 0, end: 5, step: 0, badge: "3D 동네", title: "성수동을\n공공 지도로 세워 봤다", sub: "실제 건물 바닥 5,815동 · Overture Maps 공개 자료", turn: [-18, -4], zoom: [1.1, 0.85], tilt: 20 },
  { start: 5, end: 12, step: 1, badge: "1908 → 2005", title: "수원지·경마장 자리가\n서울숲으로", sub: "2005년 6월 18일 개원 · 48만 994㎡", turn: [0, 10], zoom: [1, 0.92] },
  { start: 12, end: 19.5, step: 2, badge: "1964", title: "준공업지역,\n구두 공장 골목", sub: "2017년 수제화 업체 420여 곳 · 서울시", turn: [0, 14], zoom: [1, 0.9] },
  { start: 19.5, end: 27, step: 3, badge: "1980", title: "2호선 고가역 성수,\n그 옆의 유리 빌딩", sub: "2000년대부터 공장 자리에 IT·벤처 기업", turn: [0, -12], zoom: [1, 0.92] },
  { start: 27, end: 34.5, step: 4, badge: "지금", title: "카페 533곳 · 술집 143곳", sub: "공개 장소 자료 기준 · 서울숲 동쪽~연무장길에 몰림", turn: [0, 8], zoom: [1, 0.9] },
  { start: 34.5, end: 41, step: 4, badge: "2015", title: "그래서 성동구는\n'내몰림' 막는 조례를", sub: "전국 첫 젠트리피케이션 조례(구 설명) · 서울신문", turn: [8, 16], zoom: [0.9, 0.85] },
  { start: 41, end: 46, step: 4, badge: "직접 돌려 보기", title: "우리 동네도\n이렇게 세울 수 있다", sub: "wiki.oiyo.net · 3D로 보는 우리 동네", turn: [16, 40], zoom: [0.85, 1.15] },
];
export const DURATION = CUTS[CUTS.length - 1].end;

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;

async function main() {
  const host = $("#map");
  const scene = await createNeighborhoodScene(host, hood, { quality: "high", maxPixelRatio: 2, fov: 58 });
  const labels = $("#labels");
  const tags = new Map<string, HTMLElement>();
  for (const place of hood.places) {
    const el = document.createElement("span");
    el.className = `tag ${place.kind}`;
    el.textContent = place.name;
    labels.appendChild(el);
    tags.set(place.id, el);
  }

  let shownCut = -1;
  const frame = (time: number) => {
    const i = Math.max(0, CUTS.findIndex((c) => time >= c.start && time < c.end));
    const cut = CUTS[i === -1 ? CUTS.length - 1 : i];
    const prevStep = i > 0 ? CUTS[i - 1].step : cut.step;
    const local = time - cut.start;
    const flying = prevStep !== cut.step && local < FLIGHT;
    const t = flying ? local / FLIGHT : 1;
    const from = flying ? prevStep : cut.step;
    const holdStart = flying ? FLIGHT : 0;
    const hold = Math.min(1, Math.max(0, (local - holdStart) / (cut.end - cut.start - holdStart)));
    const k = ease(hold);
    const offset: ViewOffset = {
      turn: cut.turn ? cut.turn[0] + (cut.turn[1] - cut.turn[0]) * (flying ? 0 : k) : 0,
      tilt: (flying ? (CUTS[i - 1]?.tilt ?? 0) * (1 - ease(t)) + (cut.tilt ?? 0) * ease(t) : cut.tilt ?? 0) + 4,
      zoom: cut.zoom ? cut.zoom[0] + (cut.zoom[1] - cut.zoom[0]) * (flying ? 0 : k) : 1,
    };
    scene.view(from, cut.step, t, offset, time);

    const want = new Map<string, number>();
    const e = from === cut.step ? 1 : Math.min(1, Math.max(0, (t - 0.6) / 0.4));
    if (from !== cut.step) for (const id of hood.steps[from].places) want.set(id, Math.max(0, 1 - t * 2.5));
    for (const id of hood.steps[cut.step].places) want.set(id, Math.max(want.get(id) ?? 0, e));
    for (const place of hood.places) {
      const el = tags.get(place.id)!;
      const a = want.get(place.id) ?? 0;
      const p = a > 0.01 ? scene.project(place.at) : null;
      if (!p || p.top < 170 || p.top > 640 || p.left < 20 || p.left > 520) {
        el.style.opacity = "0";
        continue;
      }
      el.style.opacity = String(a);
      el.style.left = `${p.left}px`;
      el.style.top = `${p.top}px`;
    }

    const capIn = Math.min(1, local / 0.45);
    const cap = $("#caption");
    if (shownCut !== i) {
      shownCut = i;
      $("#badge").textContent = cut.badge;
      $("#title").textContent = cut.title;
      $("#sub").textContent = cut.sub ?? "";
      $("#sub").style.display = cut.sub ? "block" : "none";
    }
    cap.style.opacity = String(ease(capIn));
    cap.style.transform = `translateY(${(1 - ease(capIn)) * 24}px)`;
  };

  Object.assign(window, { __frame: frame, __ready: true, __duration: DURATION, __fps: FPS });
  frame(0);
}

main().catch((e) => Object.assign(window, { __err: String((e && e.stack) || e) }));
