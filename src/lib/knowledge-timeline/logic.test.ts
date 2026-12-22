import assert from "node:assert/strict";
import test from "node:test";
import { KNOWLEDGE_TIMELINES } from "./index.ts";
import { formatDate, lineage, nextSteps, prerequisites, sortEvents, validate } from "./logic.ts";
import type { KnowledgeTimeline } from "./types.ts";

const tiny: KnowledgeTimeline = {
  id: "tiny",
  title: "작은 예",
  checked: "2026-12-22",
  eras: [{ id: "all", title: "전부", from: 1900, to: 2100 }],
  events: [
    { id: "a", year: 1950, title: "A", kind: "paper", status: "solved", who: "", where: "", summary: "", source: { title: "a", url: "https://example.org/a" } },
    { id: "b", year: 1960, title: "B", kind: "paper", status: "solved", who: "", where: "", summary: "", source: { title: "b", url: "https://example.org/b" } },
    { id: "gap", year: 1970, title: "빈칸", kind: "problem", status: "open", who: "", where: "", summary: "", blocker: "아무도 안 함", source: { title: "g", url: "https://example.org/g" } },
    { id: "stuck", year: 1980, title: "막힌 칸 뒤", kind: "problem", status: "open", who: "", where: "", summary: "", blocker: "빈칸이 먼저", source: { title: "s", url: "https://example.org/s" } },
  ],
  links: [
    { from: "a", to: "b", type: "requires" },
    { from: "b", to: "gap", type: "requires" },
    { from: "gap", to: "stuck", type: "requires" },
  ],
};

test("다음 칸은 선행이 모두 풀린 미해결 점만 고른다", () => {
  assert.deepEqual(nextSteps(tiny).map((step) => step.event.id), ["gap"]);
  assert.deepEqual(prerequisites(tiny, "gap").map((event) => event.id), ["b"]);
  assert.deepEqual(lineage(tiny, "stuck").map((event) => event.id), ["a", "b", "gap"]);
});

test("검사기는 원문 없는 점, 거꾸로 된 선행, 없는 점을 잡는다", () => {
  const broken: KnowledgeTimeline = {
    ...tiny,
    events: [...tiny.events.slice(0, 2), { ...tiny.events[0], id: "c", source: { title: "c", url: "" } }],
    links: [{ from: "b", to: "a", type: "requires" }, { from: "a", to: "zzz", type: "requires" }],
  };
  const problems = validate(broken);
  assert.ok(problems.some((p) => p.startsWith("원문 주소 없음: c")));
  assert.ok(problems.some((p) => p.startsWith("선행이 더 늦음: b → a")));
  assert.ok(problems.some((p) => p.startsWith("없는 점으로 도착: zzz")));
});

test("날짜 표기와 시간 정렬", () => {
  assert.equal(formatDate({ year: 1986, month: 10 }), "1986년 10월");
  assert.equal(formatDate({ year: 1989 }), "1989년");
  assert.deepEqual(sortEvents([...tiny.events].reverse()).map((event) => event.id), ["a", "b", "gap", "stuck"]);
});

for (const timeline of Object.values(KNOWLEDGE_TIMELINES)) {
  test(`${timeline.id} 시간선 자료가 규칙을 지킨다`, () => {
    assert.deepEqual(validate(timeline), []);
    assert.ok(nextSteps(timeline).length > 0, "다음 칸이 하나도 없다");
    for (const event of timeline.events) {
      assert.ok(event.summary.length > 10, `요약이 짧다: ${event.id}`);
      assert.ok(event.who && event.where, `누가·어디서가 비었다: ${event.id}`);
    }
  });
}
