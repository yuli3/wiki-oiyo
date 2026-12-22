import { aiTimeline } from "./timelines/ai.ts";
import type { KnowledgeTimeline } from "./types.ts";

export const KNOWLEDGE_TIMELINES: Record<string, KnowledgeTimeline> = {
  [aiTimeline.id]: aiTimeline,
};
