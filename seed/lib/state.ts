// seed/.state.json (gitignored): maps spec ids to the ids the site assigned, so re-runs update
// or skip instead of duplicating. Labels (understudy-seed, nw-<id>) are the fallback when the
// state file is lost.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const STATE_PATH = fileURLToPath(new URL('../.state.json', import.meta.url));

export interface SeedState {
  site: string;
  /** YYYY-MM-DD the due-date offsets were last resolved against. */
  referenceDate: string | null;
  issues: Record<string, { id: string; key: string }>;
  /** `${itemId}#${n}` → comment id (Jira or Confluence). */
  comments: Record<string, string>;
  links: Record<string, true>;
  pages: Record<string, { id: string }>;
  /** `${pageId}:${editor}` → version number written. */
  pageEdits: Record<string, number>;
  dueDates: Record<string, string>;
  /** Jira project ids and the Confluence space id, by key. */
  spaces: Record<string, string>;
  /** UTC start/end of every non-dry-run seed run that wrote something. */
  runs: { start: string; end: string; writes: number }[];
}

export function loadState(site: string, path = STATE_PATH): SeedState {
  const empty: SeedState = {
    site,
    referenceDate: null,
    issues: {},
    comments: {},
    links: {},
    pages: {},
    pageEdits: {},
    dueDates: {},
    spaces: {},
    runs: [],
  };
  if (!existsSync(path)) return empty;
  const state = { ...empty, ...(JSON.parse(readFileSync(path, 'utf8')) as Partial<SeedState>) };
  if (state.site !== site) throw new Error(`${path} belongs to another site; move it aside first`);
  return state;
}

export function saveState(state: SeedState, path = STATE_PATH): void {
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`);
}
