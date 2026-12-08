// A BriefModel that replays recorded outputs, in order: CI never calls the live LLM.
import type { BriefModel } from './brief';

export interface Recording {
  /** Where it came from: "live <date> <model>" or "synthetic: <why>". */
  provenance: string;
  unit: string;
  model: string;
  /**
   * Live recordings cite real Jira comment ids; this maps them to the fixture's ids (from the
   * seed's creation order) so the replay is verified against the fixture's comments.
   */
  commentIds?: Record<string, string>;
  commentIdsNote?: string;
  outputs: {
    arguments: unknown;
    /** Absent when only the total was captured (the app shows tokens as one number). */
    usage?: { input_tokens: number; output_tokens: number };
    totalTokens?: number;
    costUsd: number;
  }[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Rewrites every mapped id, in commentId fields and in "[comment …]" text alike. */
function mapIds(value: unknown, ids: Record<string, string>): unknown {
  const keys = Object.keys(ids);
  if (!keys.length) return value;
  const re = new RegExp(`(?<![\\w:])(${keys.map(escape).join('|')})(?![\\w])`, 'g');
  return JSON.parse(JSON.stringify(value).replace(re, (id) => ids[id] ?? id)) as unknown;
}

export function recordedModel(r: Recording): BriefModel {
  let i = 0;
  return {
    model: r.model,
    async call() {
      const out = r.outputs[i++];
      if (!out) throw new Error(`recording ${r.unit} has no output ${i}`);
      return {
        arguments: mapIds(out.arguments, r.commentIds ?? {}),
        usage: out.usage ?? { input_tokens: out.totalTokens ?? 0, output_tokens: 0 },
        costUsd: out.costUsd,
      };
    },
  };
}
