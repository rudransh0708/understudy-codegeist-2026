// Frontend-side orchestration for the spike page: builds input ARIs, chains ids discovered by
// earlier queries into later ones, and merges runs over several inputs. Pure, so it is testable.
// ARI formats: https://developer.atlassian.com/platform/teamwork-graph/understanding-aris/
import type { CuratedQuery, InputKind } from '../adapters/twg/curated';
import type { CuratedRunResult } from '../adapters/twg/paging';

export type Inputs = Record<InputKind, string>;

export interface SpikeContext {
  accountId?: string;
  cloudId?: string;
  projectId?: string;
}

export function initialInputs({ accountId, cloudId, projectId }: SpikeContext): Inputs {
  return {
    user: accountId ? `ari:cloud:identity::user/${accountId}` : '',
    jiraSpace: cloudId && projectId ? `ari:cloud:jira:${cloudId}:project/${projectId}` : '',
    confluenceSpace: '',
    workItem: '',
    page: '',
    goal: '',
    team: '',
  };
}

/** Accepts a page ARI, a page URL (…/pages/<id>/…) or a bare numeric page id. */
export function toPageAri(value: string, cloudId: string | undefined): string {
  const v = value.trim();
  if (v.startsWith('ari:')) return v;
  const id = /\/pages\/(\d+)/.exec(v)?.[1] ?? (/^\d+$/.test(v) ? v : undefined);
  return id && cloudId ? `ari:cloud:confluence:${cloudId}:page/${id}` : '';
}

/** One input field may hold several ARIs (comma or whitespace separated). */
export function inputAris(q: CuratedQuery, inputs: Inputs, cloudId?: string): string[] {
  const raw = inputs[q.input];
  if (q.input === 'page') {
    const ari = toPageAri(raw, cloudId);
    return ari ? [ari] : [];
  }
  return raw.split(/[\s,]+/).filter(Boolean);
}

/** Which input each returned node type can feed. */
const DISCOVERS: Record<string, InputKind> = {
  JiraWorkItem: 'workItem',
  AtlassianGoal: 'goal',
  AtlassianTeam: 'team',
  ConfluenceSpace: 'confluenceSpace',
};

/** Fills still-empty inputs with ids a query returned; never overwrites what is set. */
export function discover(inputs: Inputs, result: CuratedRunResult): Inputs {
  const next = { ...inputs };
  for (const [type, ids] of Object.entries(result.idsByType)) {
    const kind = DISCOVERS[type];
    if (kind && !next[kind] && ids.length) next[kind] = ids.join(', ');
  }
  return next;
}

export interface CaseResult extends CuratedRunResult {
  /** Rows per input ARI when a query ran over several inputs. */
  perInput: { ari: string; rows: number }[];
}

/** Sums the runs of one query over several input ARIs into a single table row. */
export function mergeRuns(
  key: string,
  runs: { ari: string; result: CuratedRunResult }[],
): CaseResult {
  const merged: CaseResult = {
    query: key,
    rows: 0,
    nullNodes: 0,
    pages: 0,
    shortPagesWithMore: 0,
    ms: 0,
    truncated: false,
    typeCounts: {},
    idsByType: {},
    nodes: [],
    perInput: [],
  };
  const errors: string[] = [];
  for (const { ari, result: r } of runs) {
    merged.rows += r.rows;
    merged.nullNodes += r.nullNodes;
    merged.pages += r.pages;
    merged.shortPagesWithMore += r.shortPagesWithMore;
    merged.ms += r.ms;
    merged.truncated ||= r.truncated;
    for (const [t, n] of Object.entries(r.typeCounts)) {
      merged.typeCounts[t] = (merged.typeCounts[t] ?? 0) + n;
    }
    for (const [t, ids] of Object.entries(r.idsByType)) {
      merged.idsByType[t] = [...new Set([...(merged.idsByType[t] ?? []), ...ids])];
    }
    merged.nodes.push(...r.nodes);
    merged.perInput.push({ ari, rows: r.rows });
    if (r.error) errors.push(r.error);
  }
  if (errors.length) merged.error = [...new Set(errors)].join('; ');
  return merged;
}

/** Markdown table of all results, for pasting into docs/spike-teamwork-graph.md. */
export function toMarkdown(
  queries: readonly CuratedQuery[],
  results: Record<string, CaseResult>,
): string {
  const lines = [
    '| Query | Rows | Pages | Short pages w/ more | Null nodes | ms | Types | Per input | Error |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const q of queries) {
    const r = results[q.key];
    if (!r) {
      lines.push(`| ${q.key} | not run | | | | | | | |`);
      continue;
    }
    const types = Object.entries(r.typeCounts)
      .map(([t, n]) => `${t}×${n}`)
      .join(' ');
    const per = r.perInput.length > 1 ? r.perInput.map((p) => p.rows).join('/') : '';
    lines.push(
      `| ${q.key} | ${r.rows}${r.truncated ? '+' : ''} | ${r.pages} | ${r.shortPagesWithMore} | ` +
        `${r.nullNodes} | ${r.ms} | ${types} | ${per} | ${r.error ?? ''} |`,
    );
  }
  return lines.join('\n');
}
