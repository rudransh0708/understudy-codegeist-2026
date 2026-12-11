// npm run seed:verify — reads Northwind back through REST and checks it against the spec:
// counts, creators, assignees, labels, statuses, due dates, parents, links, comment authors,
// page authors/editors/labels/decisions. Prints a pass/fail table; exits 1 on any failure.
import { plainText } from './lib/adf';
import { loadEnv } from './lib/env';
import { profileOf } from './lib/profile';
import {
  accounts,
  CATEGORY,
  client,
  confluenceSpace,
  footerComments,
  makeClients,
  pageVersionAuthors,
  seededIssues,
  seededPages,
  specIdOf,
} from './lib/site';
import { loadSpec, spaceOf } from './lib/spec';
import { loadState } from './lib/state';

const spec = loadSpec();
const profile = profileOf();
const env = loadEnv(spec, profile.envPath);
const clients = makeClients(env, true);
const state = loadState(env.site, profile.statePath);
const reader = client(clients, spec.people[0]?.key ?? 'priya');

const rows: { check: string; expected: string; actual: string; ok: boolean; failures: string[] }[] =
  [];
function tally(check: string, results: [subject: string, ok: boolean, detail?: string][]) {
  const bad = results.filter(([, ok]) => !ok);
  rows.push({
    check,
    expected: String(results.length),
    actual: String(results.length - bad.length),
    ok: bad.length === 0,
    failures: bad.map(([s, , d]) => `${s}${d ? `: ${d}` : ''}`),
  });
}
const sortJoin = (xs: string[]) => [...xs].sort().join(',');

async function main() {
  const acct = await accounts(clients);
  const keyOf = new Map([...acct].map(([k, a]) => [a.accountId, k]));
  const who = (accountId?: string) =>
    accountId ? (keyOf.get(accountId) ?? 'someone-else') : 'none';

  // ------------------------------------------------------------- Jira
  const issues = await seededIssues(reader, spec, ['comment', 'issuelinks']);
  const bySpec = new Map<string, typeof issues>();
  for (const i of issues) {
    const sid = specIdOf(i.fields.labels, spec) ?? `(no ${spec.idLabelPrefix} label)`;
    bySpec.set(sid, [...(bySpec.get(sid) ?? []), i]);
  }
  const work = [
    ...spec.epics.map((e) => ({ ...e, kind: 'epic' as const })),
    ...spec.items.map((i) => ({ ...i, kind: 'task' as const })),
  ];
  const spaceFor = (w: (typeof work)[number]) => (w.kind === 'epic' ? w.space : spaceOf(spec, w));

  for (const s of spec.spaces.jira) {
    const expected = work.filter((w) => spaceFor(w) === s.key).length;
    const actual = issues.filter((i) => i.fields.project.key === s.key).length;
    rows.push({
      check: `work items in ${s.key}`,
      expected: String(expected),
      actual: String(actual),
      ok: expected === actual,
      failures: [],
    });
  }
  tally(
    'present exactly once',
    work.map((w) => [
      w.id,
      bySpec.get(w.id)?.length === 1,
      `found ${bySpec.get(w.id)?.length ?? 0}`,
    ]),
  );
  const one = (id: string) => bySpec.get(id)?.[0];
  const keyFor = (id: string) => one(id)?.key;

  tally(
    'labels',
    work.map((w) => {
      const l = one(w.id)?.fields.labels ?? [];
      return [w.id, l.includes(spec.seedLabel) && l.includes(`${spec.idLabelPrefix}${w.id}`)];
    }),
  );
  tally(
    'creator',
    work.map((w) => {
      const f = one(w.id)?.fields;
      const c = who(f?.creator?.accountId ?? f?.reporter?.accountId);
      return [w.id, c === w.creator, `${c} ≠ ${w.creator}`];
    }),
  );
  tally(
    'assignee',
    work.map((w) => {
      const a = who(one(w.id)?.fields.assignee?.accountId);
      // Unassigned is null in the spec and 'none' from who().
      return [w.id, (a === 'none' ? null : a) === w.assignee, `${a} ≠ ${w.assignee ?? 'none'}`];
    }),
  );
  tally(
    'status',
    work.map((w) => {
      const c = one(w.id)?.fields.status.statusCategory.key;
      return [w.id, c === CATEGORY[w.status], `${c} ≠ ${CATEGORY[w.status]}`];
    }),
  );
  tally(
    'parent epic',
    spec.items.map((i) => {
      const p = one(i.id)?.fields.parent?.key;
      const want = i.epic ? keyFor(i.epic) : undefined;
      return [i.id, p === want, `${p ?? 'none'} ≠ ${want ?? 'none'}`];
    }),
  );
  tally(
    'due date',
    spec.epics.map((e) => {
      const d = one(e.id)?.fields.duedate ?? null;
      if (e.due === undefined) return [e.id, d === null, `unexpected ${d}`];
      // With a state file the exact date is known; without one, only presence can be checked.
      const want = state.dueDates[e.id];
      return [e.id, want ? d === want : d !== null, `${d ?? 'none'} ≠ ${want ?? '(any)'}`];
    }),
  );
  tally(
    'links',
    spec.epics.flatMap((e) =>
      (e.links ?? []).map((l): [string, boolean, string] => {
        const to = keyFor(l.to);
        const links = one(e.id)?.fields.issuelinks ?? [];
        return [
          `${e.id}→${l.to}`,
          links.some((x) => x.outwardIssue?.key === to || x.inwardIssue?.key === to),
          'missing',
        ];
      }),
    ),
  );
  tally(
    'comment authors',
    work.map((w) => {
      const got = (one(w.id)?.fields.comment?.comments ?? []).map((c) => who(c.author.accountId));
      const want = (w.comments ?? []).map((c) => c.author);
      return [w.id, sortJoin(got) === sortJoin(want), `[${sortJoin(got)}] ≠ [${sortJoin(want)}]`];
    }),
  );
  // Northwind's one decision recorded as a Jira comment (other specs record theirs elsewhere).
  if (work.some((w) => w.id === 'rw-2')) {
    const rw2 = (one('rw-2')?.fields.comment?.comments ?? []).map((c) => plainText(c.body));
    tally('decision comment', [['rw-2', rw2.some((t) => t.startsWith('We decided'))]]);
  }

  // ------------------------------------------------------------- Confluence
  // A spec with no Confluence space (the replay) has nothing to check here.
  const confluenceKey = spec.spaces.confluence[0]?.key;
  if (confluenceKey) {
    const space = await confluenceSpace(reader, confluenceKey);
    const pages = await seededPages(reader, spec, space);
    const pageBy = new Map<string, typeof pages>();
    for (const p of pages) {
      const sid = specIdOf(p.labels, spec) ?? `(no ${spec.idLabelPrefix} label)`;
      pageBy.set(sid, [...(pageBy.get(sid) ?? []), p]);
    }
    rows.push({
      check: `pages in ${space.key}`,
      expected: String(spec.pages.length),
      actual: String(pages.length),
      ok: pages.length === spec.pages.length,
      failures: [],
    });
    tally(
      'page present once',
      spec.pages.map((p) => [
        p.id,
        pageBy.get(p.id)?.length === 1,
        `found ${pageBy.get(p.id)?.length ?? 0}`,
      ]),
    );
    const page = (id: string) => pageBy.get(id)?.[0];
    tally(
      'page creator',
      spec.pages.map((p) => [
        p.id,
        who(page(p.id)?.authorId) === p.creator,
        who(page(p.id)?.authorId),
      ]),
    );
    const editorResults: [string, boolean, string][] = [];
    const commentResults: [string, boolean, string][] = [];
    const decisionResults: [string, boolean, string][] = [];
    for (const p of spec.pages) {
      const pg = page(p.id);
      if (!pg) {
        editorResults.push([p.id, false, 'page missing']);
        commentResults.push([p.id, false, 'page missing']);
        continue;
      }
      const authors = new Set((await pageVersionAuthors(reader, pg.id)).map(who));
      const missing = p.editors.filter((e) => !authors.has(e));
      editorResults.push([p.id, missing.length === 0, `no version by ${missing.join(', ')}`]);
      const got = (await footerComments(reader, pg.id)).map((c) => who(c.version.authorId));
      const want = (p.comments ?? []).map((c) => c.author);
      commentResults.push([
        p.id,
        sortJoin(got) === sortJoin(want),
        `[${sortJoin(got)}] ≠ [${sortJoin(want)}]`,
      ]);
      if (p.decision) {
        // GET /wiki/api/v2/pages/{id}?body-format=atlas_doc_format
        const body = await reader.get<{ body: { atlas_doc_format: { value: string } } }>(
          `/wiki/api/v2/pages/${pg.id}?body-format=atlas_doc_format`,
        );
        const ok = body.body.atlas_doc_format.value.includes(
          `"localId":"${spec.idLabelPrefix}${p.decision}"`,
        );
        decisionResults.push([p.id, ok, 'decision item missing']);
      }
    }
    tally('page editors', editorResults);
    tally('page comment authors', commentResults);
    tally('page decision items', decisionResults);
  }

  // ------------------------------------------------------------- report
  console.log(`Seed verify (${spec.idLabelPrefix}) → ${env.site}\n`);
  console.log(`  ${'check'.padEnd(24)} ${'expected'.padStart(8)} ${'actual'.padStart(7)}  result`);
  for (const r of rows) {
    console.log(
      `  ${r.check.padEnd(24)} ${r.expected.padStart(8)} ${r.actual.padStart(7)}  ${r.ok ? 'PASS' : 'FAIL'}`,
    );
    for (const f of r.failures.slice(0, 8)) console.log(`      - ${f}`);
  }
  const failed = rows.filter((r) => !r.ok).length;
  console.log(`\n${failed ? `${failed} check(s) FAILED` : 'All checks passed'}.`);
  if (failed) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error(`verify stopped: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
