/**
 * 지식 시간선(Knowledge Timeline) 자료 형식.
 *
 * 점(Event)은 발견·발명·증명·출시·정책 하나다. 정본 시간선에 오르려면 1차 원문(논문 DOI·arXiv,
 * 발표문, 법령 원문) 주소가 반드시 있어야 한다. 선(Link)은 점 사이의 관계다. 아직 풀리지 않은
 * 문제도 점으로 두고(status가 solved가 아님), 앞선 점이 모두 풀렸는데 이 점만 남아 있으면
 * "다음 칸"으로 계산한다(logic.ts nextSteps).
 */

/** solved 해결됨 · active 진행 중 · blocked 막힘 · open 비어 있음(아무도 본격적으로 안 함) */
export type EventStatus = "solved" | "active" | "blocked" | "open";

export type EventKind = "paper" | "system" | "release" | "policy" | "award" | "problem";

/**
 * requires   from이 있어야 to가 된다 (선행 → 후행)
 * generalizes to가 from을 넓혀 일반화했다 (하위 → 상위)
 * supersedes to가 from을 밀어냈다
 * refutes    to가 from의 한계를 보이거나 반박했다
 * parallel   서로 모르고 비슷한 시기에 같은 것을 찾았다
 */
export type LinkType = "requires" | "generalizes" | "supersedes" | "refutes" | "parallel";

export interface Source {
  /** 원문 이름 그대로 (논문 제목, 발표문 제목, 법령 이름) */
  title: string;
  /** 1차 원문 주소. DOI는 https://doi.org/..., arXiv는 https://arxiv.org/abs/... */
  url: string;
  /** 실린 곳 (학술지·학회·기관) */
  venue?: string;
}

export interface TimelineEvent {
  id: string;
  year: number;
  /** 1~12, 모르면 비운다 */
  month?: number;
  title: string;
  kind: EventKind;
  status: EventStatus;
  /** 누가 (사람·조직) */
  who: string;
  /** 어디서 (기관 · 나라) */
  where: string;
  /** 한두 문장. 무엇을 했고 왜 중요한가 */
  summary: string;
  source: Source;
  /** 풀리지 않은 점에서: 무엇이 막혀 있는지, 무엇이 있으면 풀리는지 */
  blocker?: string;
}

export interface TimelineLink {
  from: string;
  to: string;
  type: LinkType;
}

export interface Era {
  id: string;
  title: string;
  from: number;
  to: number;
}

export interface KnowledgeTimeline {
  id: string;
  title: string;
  /** 자료를 마지막으로 확인한 날 (YYYY-MM-DD) */
  checked: string;
  eras: Era[];
  events: TimelineEvent[];
  links: TimelineLink[];
}
