import type { APIRoute, GetStaticPaths } from "astro";
import { siteConfig } from "../../../config/site.config";
import { KNOWLEDGE_TIMELINES } from "../../../lib/knowledge-timeline";
import { nextSteps, sortEvents } from "../../../lib/knowledge-timeline/logic";

/**
 * Public, machine-citable knowledge timeline: events (each with its primary source),
 * links between them, and the computed "next steps" (unsolved events whose prerequisites
 * are all solved). Output: /knowledge/timeline/<id>.json
 */
export const getStaticPaths: GetStaticPaths = () => Object.keys(KNOWLEDGE_TIMELINES).map((id) => ({ params: { id } }));

export const GET: APIRoute = ({ params }) => {
  const timeline = KNOWLEDGE_TIMELINES[params.id as string];
  const body = {
    id: timeline.id,
    title: timeline.title,
    checked: timeline.checked,
    url: `${siteConfig.url}/knowledge/timeline/${timeline.id}.json`,
    license: "CC BY 4.0 (요약·관계). 원문의 권리는 각 원문에 있습니다.",
    eras: timeline.eras,
    events: sortEvents(timeline.events),
    links: timeline.links,
    nextSteps: nextSteps(timeline).map(({ event, ready }) => ({ id: event.id, status: event.status, blocker: event.blocker, ready: ready.map((p) => p.id) })),
  };
  return new Response(JSON.stringify(body, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8" } });
};
