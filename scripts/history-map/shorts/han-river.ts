/**
 * 9:16 shorts for 3D 지도로 보는 한국사 1장 (han-river). Bundled by render.mjs and filmed frame by frame
 * with the same scene code the wiki page uses. The script below is ours, written from the chapter text.
 */
import { HAN_RIVER as data } from "../../../src/lib/history-map/maps/han-river.ts";
import { createMapScene, type MapScene, type ViewOffset } from "../../../src/lib/history-map/scene.ts";
import { ease } from "../../../src/lib/history-map/logic.ts";

interface Cut {
  /** Seconds. */
  start: number;
  end: number;
  step: number;
  badge: string;
  title: string;
  sub?: string;
  /** Orbit while the cut holds: degrees of turn and the zoom at start and end. */
  turn?: [number, number];
  zoom?: [number, number];
}

export const FPS = 30;
const FLIGHT = 1.8;

export const CUTS: Cut[] = [
  { start: 0, end: 4.5, step: 0, badge: "질문", title: "삼국은 왜\n한강을 두고 싸웠을까?", turn: [-24, -6], zoom: [0.82, 1] },
  { start: 4.5, end: 6.9, step: 0, badge: "답 ①", title: "가장 넓은 들판", sub: "산 많은 한반도 중부에서 제일 큰 평지", turn: [-6, 2], zoom: [1, 1.12] },
  { start: 6.9, end: 9.3, step: 0, badge: "답 ②", title: "서해로 나가는 바닷길", sub: "강어귀가 곧 중국 가는 뱃길", turn: [2, 8], zoom: [1.12, 1.16] },
  { start: 9.3, end: 11.8, step: 0, badge: "답 ③", title: "남북을 잇는 길목", sub: "평양에서 금강·낙동강 가는 길이 다 지난다", turn: [8, 12], zoom: [1.16, 1.2] },
  { start: 11.8, end: 17.6, step: 1, badge: "371년", title: "백제, 평양성까지 진격", sub: "고구려 고국원왕 전사 · 『삼국사기』", turn: [0, 6], zoom: [1, 1.05] },
  { start: 17.6, end: 23.4, step: 2, badge: "396년", title: "광개토왕, 아리수를 건너다", sub: "비문은 한강을 '아리수'라 적었다 · 광개토왕릉비", turn: [0, -5], zoom: [1, 1.06] },
  { start: 23.4, end: 29.6, step: 3, badge: "475년", title: "고구려, 한성 함락", sub: "백제는 금강가 웅진(공주)으로 · 『삼국사기』", turn: [0, 6], zoom: [1, 1.05] },
  { start: 29.6, end: 35.6, step: 4, badge: "551년", title: "백제+신라, 한강 되찾기", sub: "백제 하류 6군 · 신라 상류 10군", turn: [0, -6], zoom: [1, 1.05] },
  { start: 35.6, end: 41.6, step: 5, badge: "553년", title: "신라, 하류까지 독차지", sub: "동맹은 2년 만에 깨졌다 · 『삼국사기』", turn: [0, 6], zoom: [1, 1.05] },
  { start: 41.6, end: 47.6, step: 6, badge: "554년", title: "관산성, 백제 성왕 전사", sub: "한강을 쥔 신라가 100여 년 뒤 삼국 통일", turn: [0, -6], zoom: [1, 1.04] },
  { start: 47.6, end: 53, step: 6, badge: "정리", title: "한강을 쥐면\n들판·바닷길·길목을\n한꺼번에 쥔다", sub: "직접 돌려 보는 3D 지도 · wiki.oiyo.net", turn: [-6, -30], zoom: [1.04, 0.86] },
];
export const DURATION = CUTS[CUTS.length - 1].end;

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;

async function main() {
  const host = $("#map");
  const scene: MapScene = await createMapScene(host, data, { base: "/public", keepFrames: true, shiftY: -0.1 });
  const labels = $("#labels");
  const tags = new Map<string, HTMLElement>();
  const tag = (key: string, text: string, kind: string, placeKind?: string) => {
    const el = document.createElement("span");
    el.className = `tag ${kind}`;
    if (placeKind) el.dataset.placeKind = placeKind;
    el.textContent = text;
    labels.appendChild(el);
    tags.set(key, el);
  };
  for (const place of data.places) tag(`place:${place.id}`, place.name, "place", place.kind);
  for (const power of data.powers) tag(`power:${power.id}`, power.name, "power");

  let shownCut = -1;
  const frame = (time: number) => {
    const i = Math.max(0, CUTS.findIndex((c) => time >= c.start && time < c.end));
    const cut = CUTS[i === -1 ? CUTS.length - 1 : i];
    const prevStep = i > 0 ? CUTS[i - 1].step : cut.step;
    const local = time - cut.start;
    const flying = prevStep !== cut.step && local < FLIGHT;
    const t = flying ? local / FLIGHT : 1;
    const from = flying ? prevStep : cut.step;
    const hold = Math.min(1, Math.max(0, (local - (flying ? FLIGHT : 0)) / (cut.end - cut.start - (flying ? FLIGHT : 0))));
    const k = ease(hold);
    const offset: ViewOffset = {
      turn: cut.turn ? cut.turn[0] + (cut.turn[1] - cut.turn[0]) * k : 0,
      tilt: 6,
      zoom: 1.12 * (cut.zoom ? cut.zoom[0] + (cut.zoom[1] - cut.zoom[0]) * k : 1),
    };
    scene.view(from, cut.step, t, offset);

    // Labels: fade the old step's names out in the first half of a flight, the new ones in the second.
    const want = new Map<string, { at: [number, number]; a: number }>();
    const add = (key: string, at: [number, number], a: number) => {
      const had = want.get(key);
      if (!had || had.a < a) want.set(key, { at, a });
    };
    const e = from === cut.step ? 1 : Math.min(1, Math.max(0, (t - 0.5) * 2));
    const fromStep = data.steps[from];
    const toStep = data.steps[cut.step];
    if (from !== cut.step) {
      const out = Math.min(1, Math.max(0, 1 - t * 2));
      for (const tr of fromStep.territories) add(`power:${tr.power}`, tr.label, out);
      for (const id of fromStep.places) add(`place:${id}`, data.places.find((p) => p.id === id)!.at, out);
    }
    for (const tr of toStep.territories) add(`power:${tr.power}`, tr.label, e);
    for (const id of toStep.places) add(`place:${id}`, data.places.find((p) => p.id === id)!.at, e);
    for (const [key, el] of tags) {
      const w = want.get(key);
      const p = w ? scene.project(w.at) : null;
      if (!w || !p || w.a <= 0.01) {
        el.style.opacity = "0";
        continue;
      }
      el.style.opacity = String(w.a);
      el.style.left = `${p.left}px`;
      el.style.top = `${p.top}px`;
    }

    // Captions: a short slide-up as each cut starts.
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

  (window as unknown as { __frame: typeof frame; __ready: boolean; __duration: number; __fps: number }).__frame = frame;
  Object.assign(window, { __ready: true, __duration: DURATION, __fps: FPS });
  frame(0);
}

main();
