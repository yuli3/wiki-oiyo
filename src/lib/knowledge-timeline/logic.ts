/**
 * 지식 시간선 계산. 화면(KnowledgeTimeline.astro)과 공개 JSON(/knowledge/timeline/*.json)이 같이 쓴다.
 */
import type { KnowledgeTimeline, TimelineEvent } from "./types.ts";

/** 원문 주소로 인정하는 형식: https 주소만. */
export function isPrimarySourceUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

/** 자료가 스스로 맞는지 검사한다. 문제 목록을 돌려주고, 없으면 빈 배열. */
export function validate(timeline: KnowledgeTimeline): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const event of timeline.events) {
    if (ids.has(event.id)) problems.push(`중복 id: ${event.id}`);
    ids.add(event.id);
    if (!isPrimarySourceUrl(event.source.url)) problems.push(`원문 주소 없음: ${event.id}`);
    if (event.month !== undefined && (event.month < 1 || event.month > 12)) problems.push(`달 범위: ${event.id}`);
    if (event.status !== "solved" && !event.blocker) problems.push(`막힌 이유 없음: ${event.id}`);
    if (!timeline.eras.some((era) => event.year >= era.from && event.year <= era.to)) problems.push(`시대 밖: ${event.id}`);
  }
  const byId = new Map(timeline.events.map((event) => [event.id, event]));
  for (const link of timeline.links) {
    const from = byId.get(link.from);
    const to = byId.get(link.to);
    if (!from) problems.push(`없는 점에서 출발: ${link.from}`);
    if (!to) problems.push(`없는 점으로 도착: ${link.to}`);
    if (from && to && link.type === "requires" && from.year > to.year) problems.push(`선행이 더 늦음: ${link.from} → ${link.to}`);
    if (link.from === link.to) problems.push(`자기 자신을 가리킴: ${link.from}`);
  }
  return problems;
}

/** 시간 순서 (해, 달, 원래 순서). */
export function sortEvents(events: TimelineEvent[]): TimelineEvent[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => a.event.year - b.event.year || (a.event.month ?? 0) - (b.event.month ?? 0) || a.index - b.index)
    .map(({ event }) => event);
}

/** 이 점보다 먼저 있어야 했던 점들 (requires 선만). */
export function prerequisites(timeline: KnowledgeTimeline, id: string): TimelineEvent[] {
  const byId = new Map(timeline.events.map((event) => [event.id, event]));
  return timeline.links
    .filter((link) => link.type === "requires" && link.to === id)
    .map((link) => byId.get(link.from))
    .filter((event): event is TimelineEvent => event !== undefined);
}

/** 이 점 덕분에 가능해진 점들 (requires 선만). */
export function successors(timeline: KnowledgeTimeline, id: string): TimelineEvent[] {
  const byId = new Map(timeline.events.map((event) => [event.id, event]));
  return timeline.links
    .filter((link) => link.type === "requires" && link.from === id)
    .map((link) => byId.get(link.to))
    .filter((event): event is TimelineEvent => event !== undefined);
}

/** 이 점까지 이어진 모든 선행 점 (조상), 시간 순. */
export function lineage(timeline: KnowledgeTimeline, id: string): TimelineEvent[] {
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const parent of prerequisites(timeline, current)) {
      if (!seen.has(parent.id)) {
        seen.add(parent.id);
        stack.push(parent.id);
      }
    }
  }
  return sortEvents(timeline.events.filter((event) => seen.has(event.id)));
}

export interface NextStep {
  event: TimelineEvent;
  /** 이미 풀린 선행 점 */
  ready: TimelineEvent[];
}

/**
 * 다음 칸: 아직 풀리지 않았는데(solved가 아님), 선행 점이 모두 풀린 점.
 * 비어 있는 칸(open)을 먼저, 그다음 막힌 칸(blocked), 진행 중(active) 순으로 놓는다.
 */
export function nextSteps(timeline: KnowledgeTimeline): NextStep[] {
  const rank = { open: 0, blocked: 1, active: 2, solved: 3 } as const;
  return sortEvents(timeline.events)
    .filter((event) => event.status !== "solved")
    .map((event) => ({ event, ready: prerequisites(timeline, event.id) }))
    .filter(({ ready }) => ready.every((parent) => parent.status === "solved"))
    .sort((a, b) => rank[a.event.status] - rank[b.event.status]);
}

/** 점이 어느 시대에 속하는지. */
export function eraOf(timeline: KnowledgeTimeline, event: TimelineEvent) {
  return timeline.eras.find((era) => event.year >= era.from && event.year <= era.to);
}

/** 화면에 쓰는 날짜: "1986년 10월" 또는 "1986년". */
export function formatDate(event: Pick<TimelineEvent, "year" | "month">): string {
  return event.month ? `${event.year}년 ${event.month}월` : `${event.year}년`;
}
