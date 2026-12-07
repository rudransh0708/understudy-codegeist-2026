// A BriefModel that replays recorded outputs, in order: CI never calls the live LLM.
import type { BriefModel } from './brief';

export interface Recording {
  /** Where it came from: "live <date> <model>" or "synthetic: <why>". */
  provenance: string;
  unit: string;
  model: string;
  outputs: {
    arguments: unknown;
    usage: { input_tokens: number; output_tokens: number };
    costUsd: number;
  }[];
}

export function recordedModel(r: Recording): BriefModel {
  let i = 0;
  return {
    model: r.model,
    async call() {
      const out = r.outputs[i++];
      if (!out) throw new Error(`recording ${r.unit} has no output ${i}`);
      return out;
    },
  };
}
