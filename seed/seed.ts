// npm run seed [-- --dry-run]
// Creates Northwind in Jira (PAY, NWPLAT) and Confluence (NWP) through REST, authenticating as
// each author so creators, assignees, editors and commenters are the real seed users.
// Idempotent: everything is labelled understudy-seed + nw-<id>, seed/.state.json maps spec ids
// to site ids, and a re-run updates or skips instead of duplicating. --dry-run sends no writes.
import { decision, doc, heading, paragraph, plainText, type AdfNode } from './lib/adf';
import { loadEnv } from './lib/env';
import { profileOf } from './lib/profile';
import { HttpError, type Client } from './lib/http';
import {
  accounts,
  CATEGORY,
  client,
  confluenceSpace,
  contentPermission,
  createFields,
  footerComments,
  jiraPermissions,
  makeClients,
  pageVersionAuthors,
  project,
  seededIssues,
  seededPages,
  specIdOf,
  spacePages,
  type Account,
  type ProjectInfo,
  type SeededIssue,
  type SpaceInfo,
} from './lib/site';
import {
  loadSpec,
  parseOffset,
  spaceOf,
  type Comment,
  type Epic,
  type Item,
  type Spec,
} from './lib/spec';
import { loadState, saveState } from './lib/state';
import { offsetToDate } from '../src/engine/graph';

const dryRun = process.argv.includes('--dry-run');
// --max-seconds N: pause cleanly before the next write once N seconds have passed (a run stays
// short; rerun the same command to continue). Never between a page and its label.
const maxIdx = process.argv.indexOf('--max-seconds');
const deadline = maxIdx >= 0 ? Date.now() + Number(process.argv[maxIdx + 1]) * 1000 : Infinity;
class Paused extends Error {}
const spec = loadSpec();
const profile = profileOf();
const env = loadEnv(spec, profile.envPath);
const clients = makeClients(env, dryRun);
const state = loadState(env.site, profile.statePath);
const as = (key: string): Client => client(clients, key);

/** Every write the run makes (or, in dry-run, would make). */
const actions: { kind: string; what: string }[] = [];
async function act<T>(
  kind: string,
  what: string,
  fn: () => Promise<T | undefined>,
): Promise<T | undefined> {
  if (!dryRun && kind !== 'label page' && Date.now() > deadline) throw new Paused();
  actions.push({ kind, what });
  if (!dryRun) console.log(`  ${kind.padEnd(16)} ${what}`);
  const out = await fn();
  if (!dryRun) saveState(state, profile.statePath);
  return out;
}

type Row = [check: string, subject: string, ok: boolean | 'info', detail: string];
const rows: Row[] = [];
const check = (c: string, s: string, ok: boolean | 'info', d = '') => rows.push([c, s, ok, d]);

function printRows(title: string) {
  console.log(`\n${title}`);
  const w = [28, 22, 6];
  for (const [c, s, ok, d] of rows)
    console.log(
      `  ${c.padEnd(w[0] ?? 0)} ${s.padEnd(w[1] ?? 0)} ${(ok === 'info' ? 'info' : ok ? 'PASS' : 'FAIL').padEnd(w[2] ?? 0)} ${d}`,
    );
}

interface Context {
  acct: Map<string, Account>;
  projects: Map<string, ProjectInfo>;
  space: SpaceInfo;
}

// ---------------------------------------------------------------- preflight (read-only)
async function preflight(): Promise<Context> {
  const acct = await accounts(clients);
  for (const p of spec.people) {
    const a = acct.get(p.key);
    check(
      'account is a human user',
      p.key,
      a?.accountType === 'atlassian' && a.active,
      a ? `accountType=${a.accountType}` : 'missing',
    );
  }

  const projects = new Map<string, ProjectInfo>();
  const reader = as(spec.people[0]?.key ?? 'priya');
  for (const s of spec.spaces.jira) {
    const info = await project(reader, s.key);
    projects.set(s.key, info);
    check(
      'Jira space exists',
      s.key,
      true,
      `id ${info.id}, ${info.style === 'next-gen' ? 'team-managed' : info.style}`,
    );
    for (const [label, typeId, needed] of [
      ['Epic', info.epicTypeId, ['summary', 'labels', 'assignee', 'duedate', 'description']],
      ['Task', info.taskTypeId, ['summary', 'labels', 'assignee', 'parent', 'description']],
    ] as const) {
      const fields = await createFields(reader, s.key, typeId);
      const missing = needed.filter((f) => !fields.includes(f));
      check(
        `${label} create screen fields`,
        s.key,
        missing.length === 0,
        missing.length ? `missing: ${missing.join(', ')}` : needed.join(', '),
      );
    }
    // What each person must be able to do in this space, from the spec.
    const work = [
      ...spec.epics.filter((e) => e.space === s.key),
      ...spec.items.filter((i) => spaceOf(spec, i) === s.key),
    ];
    for (const p of spec.people) {
      const perms = await jiraPermissions(as(p.key), s.key);
      const need = new Set(['BROWSE_PROJECTS']);
      if (work.some((w) => w.creator === p.key)) need.add('CREATE_ISSUES');
      if (work.some((w) => w.creator === p.key && w.assignee && w.assignee !== p.key))
        need.add('ASSIGN_ISSUES');
      if (work.some((w) => w.assignee === p.key))
        need.add('ASSIGNABLE_USER').add('TRANSITION_ISSUES');
      if (work.some((w) => w.creator === p.key && !w.assignee)) need.add('TRANSITION_ISSUES');
      // An approver who moves someone else's item (NREL: Priya on "Release sync engine 3.2").
      if (work.some((w) => 'transitionBy' in w && w.transitionBy === p.key))
        need.add('TRANSITION_ISSUES');
      if (work.some((w) => w.comments?.some((c) => c.author === p.key))) need.add('ADD_COMMENTS');
      // Linking needs the permission on both ends, so cross-space targets count too.
      const linksHere = spec.epics.some(
        (e) =>
          e.creator === p.key &&
          (e.links ?? []).some((l) => e.space === s.key || work.some((w) => w.id === l.to)),
      );
      if (linksHere) need.add('LINK_ISSUES');
      const missing = [...need].filter((n) => !perms[n]);
      check(
        'Jira permissions',
        `${s.key} ${p.key}`,
        missing.length === 0,
        missing.length ? `missing: ${missing.join(', ')}` : [...need].join(', '),
      );
    }
    const del = await jiraPermissions(reader, s.key);
    check(
      'DELETE_ISSUES (for reset)',
      `${s.key} ${spec.people[0]?.key}`,
      'info',
      String(del.DELETE_ISSUES),
    );
  }
  const linkTypes = await reader.get<{ issueLinkTypes: { name: string }[] }>(
    '/rest/api/3/issueLinkType',
  );
  check(
    'link type "Relates"',
    'site',
    linkTypes.issueLinkTypes.some((t) => t.name === 'Relates'),
  );

  const wikiKey = spec.spaces.confluence[0]?.key ?? 'NWP';
  const space = await confluenceSpace(reader, wikiKey);
  check('Confluence space exists', wikiKey, true, `id ${space.id}`);
  for (const p of spec.people) {
    const a = acct.get(p.key);
    if (!a) continue;
    // The permission-check API supports read/update/delete only; "update" on the space homepage
    // stands in for "can add pages and comments". The real create is proven by the first seed.
    const read = await contentPermission(as(p.key), space.homepageId, a.accountId, 'read');
    const update = await contentPermission(as(p.key), space.homepageId, a.accountId, 'update');
    check(
      'Confluence read + edit',
      `${wikiKey} ${p.key}`,
      read && update,
      `read=${read} update=${update}`,
    );
  }
  return { acct, projects, space };
}

// ---------------------------------------------------------------- Jira
const id = (key: string, ctx: Context) => {
  const a = ctx.acct.get(key);
  if (!a) throw new Error(`no account for ${key}`);
  return a.accountId;
};
const labelsFor = (specId: string) => [spec.seedLabel, `${spec.idLabelPrefix}${specId}`];

function dueFor(e: Epic | Item): string | null {
  if (!('due' in e) || e.due === undefined) return null;
  const ref = new Date(`${state.referenceDate ?? offsetToDate(0, new Date())}T00:00:00Z`);
  return offsetToDate(parseOffset(e.due), ref);
}

async function upsertIssue(
  w: Epic | Item,
  kind: 'epic' | 'task',
  ctx: Context,
  existing: Map<string, SeededIssue>,
) {
  const space = kind === 'epic' ? (w as Epic).space : spaceOf(spec, w as Item);
  const info = ctx.projects.get(space);
  if (!info) throw new Error(`unknown project ${space}`);
  const parentKey = 'epic' in w && w.epic ? state.issues[w.epic]?.key : undefined;
  const due = dueFor(w);
  const description = 'description' in w ? (w as Epic).description : undefined;
  const fields: Record<string, unknown> = {
    summary: w.title,
    labels: labelsFor(w.id),
    assignee: w.assignee ? { accountId: id(w.assignee, ctx) } : null,
    ...(due ? { duedate: due } : {}),
    ...(description ? { description: doc(paragraph(description)) } : {}),
  };
  const found = existing.get(w.id);
  if (found) {
    state.issues[w.id] = { id: found.id, key: found.key };
    const drift =
      found.fields.summary !== w.title ||
      (found.fields.assignee?.accountId ?? null) !== (w.assignee ? id(w.assignee, ctx) : null) ||
      (found.fields.duedate ?? null) !== due;
    if (drift)
      // PUT /rest/api/3/issue/{key} — Edit issue
      await act('update issue', `${found.key} (${w.id})`, () =>
        as(w.creator).write('PUT', `/rest/api/3/issue/${found.key}`, { fields }),
      );
  } else {
    const parent = parentKey
      ? { parent: { key: parentKey } }
      : 'epic' in w && w.epic
        ? { parent: { key: `(new:${w.epic})` } }
        : {};
    // POST /rest/api/3/issue — Create issue (as the item's creator, so creator/reporter are real)
    const res = await act('create issue', `${space} ${kind} ${w.id} as ${w.creator}`, () =>
      as(w.creator).write<{ id: string; key: string }>('POST', '/rest/api/3/issue', {
        fields: {
          project: { key: space },
          issuetype: { id: kind === 'epic' ? info.epicTypeId : info.taskTypeId },
          ...fields,
          ...parent,
        },
      }),
    );
    if (res) state.issues[w.id] = res;
  }
  if (due) state.dueDates[w.id] = due;
  await ensureStatus(w, found);
}

async function ensureStatus(w: Epic | Item, found?: SeededIssue) {
  const target = CATEGORY[w.status];
  const current = found?.fields.status.statusCategory.key ?? 'new';
  if (current === target) return;
  const key = state.issues[w.id]?.key;
  if (!key) {
    actions.push({ kind: 'transition', what: `${w.id} → ${w.status} (after create)` });
    return;
  }
  // GET/POST /rest/api/3/issue/{key}/transitions — as the approver when the spec names one
  // (transitionBy; never a knowledge signal, R8), else the assignee (the creator if unassigned)
  const actor = ('transitionBy' in w ? w.transitionBy : undefined) ?? w.assignee ?? w.creator;
  const { transitions } = await as(actor).get<{
    transitions: { id: string; to: { statusCategory: { key: string } } }[];
  }>(`/rest/api/3/issue/${key}/transitions`);
  const t = transitions.find((x) => x.to.statusCategory.key === target);
  if (!t) throw new Error(`${key}: no transition to status category ${target}`);
  await act('transition', `${key} → ${w.status} as ${actor}`, () =>
    as(actor).write('POST', `/rest/api/3/issue/${key}/transitions`, {
      transition: { id: t.id },
    }),
  );
}

async function ensureComments(w: Epic | Item, ctx: Context) {
  const list = w.comments ?? [];
  if (!list.length) return;
  const key = state.issues[w.id]?.key;
  // GET /rest/api/3/issue/{key}/comment — match existing comments by author + text.
  const existing = key
    ? (
        await as(w.creator).get<{
          comments: { id: string; author: { accountId: string }; body: unknown }[];
        }>(`/rest/api/3/issue/${key}/comment?maxResults=100`)
      ).comments
    : [];
  for (const [n, c] of list.entries()) {
    const slot = `${w.id}#${n + 1}`;
    const match = existing.find(
      (x) => x.author.accountId === id(c.author, ctx) && plainText(x.body).trim() === c.text,
    );
    if (match) {
      state.comments[slot] = match.id;
      continue;
    }
    // POST /rest/api/3/issue/{key}/comment — as the comment's author
    const res = await act('comment', `${key ?? `(new:${w.id})`} by ${c.author}`, () =>
      as(c.author).write<{ id: string }>('POST', `/rest/api/3/issue/${key}/comment`, {
        body: doc(paragraph(c.text)),
      }),
    );
    if (res) state.comments[slot] = res.id;
  }
}

async function ensureLinks(e: Epic, existing: Map<string, SeededIssue>) {
  for (const l of e.links ?? []) {
    const slot = `${e.id}->${l.to}`;
    if (state.links[slot]) continue;
    const from = state.issues[e.id]?.key;
    const to = state.issues[l.to]?.key;
    const links = existing.get(e.id)?.fields.issuelinks ?? [];
    if (from && to && links.some((x) => x.outwardIssue?.key === to || x.inwardIssue?.key === to)) {
      state.links[slot] = true;
      continue;
    }
    // POST /rest/api/3/issueLink — as the epic's creator
    await act('link', `${from ?? e.id} relates to ${to ?? l.to}`, () =>
      as(e.creator).write('POST', '/rest/api/3/issueLink', {
        type: { name: l.type },
        outwardIssue: { key: from },
        inwardIssue: { key: to },
      }),
    );
    if (!dryRun) state.links[slot] = true;
  }
}

// ---------------------------------------------------------------- Confluence
function pageBody(p: Spec['pages'][number]): AdfNode {
  const epic = p.relatesTo ? spec.epics.find((e) => e.id === p.relatesTo) : undefined;
  const key = epic ? state.issues[epic.id]?.key : undefined;
  const nodes: AdfNode[] = [paragraph(p.body)];
  if (epic)
    nodes.push(
      paragraph(`Related work: ${key ?? epic.id} ${epic.title} (${env.site}/browse/${key ?? ''})`),
    );
  const d = p.decision ? spec.decisions.find((x) => x.id === p.decision) : undefined;
  if (d)
    nodes.push(
      heading('Decisions'),
      decision(`${spec.idLabelPrefix}${d.id}`, `${d.what} Why: ${d.why}`),
    );
  return doc(...nodes);
}

const confluenceHint = (err: unknown, who: string, what: string) => {
  if (err instanceof HttpError && (err.status === 403 || err.status === 404))
    return new Error(
      `${who} cannot ${what} in ${spec.spaces.confluence[0]?.key}. In Space settings → Permissions, give ${who} ` +
        `(or a group they are in) "Add: Pages" and "Add: Comments". (${err.message})`,
    );
  return err;
};

async function upsertPages(ctx: Context) {
  const reader = as(spec.people[0]?.key ?? 'priya');
  const seeded = new Map(
    (await seededPages(reader, spec, ctx.space)).map((p) => [specIdOf(p.labels, spec) ?? '', p]),
  );
  const titles = new Set((await spacePages(reader, ctx.space.id)).map((p) => p.title));
  for (const p of spec.pages) {
    let pageId = seeded.get(p.id)?.id ?? state.pages[p.id]?.id;
    if (!pageId && titles.has(p.title))
      throw new Error(
        `${ctx.space.key} already has a page titled "${p.title}" without the seed label; rename or delete it first`,
      );
    if (!pageId) {
      // POST /wiki/api/v2/pages — as the page creator
      const res = await act('create page', `${p.id} as ${p.creator}`, async () => {
        try {
          return await as(p.creator).write<{ id: string }>('POST', '/wiki/api/v2/pages', {
            spaceId: ctx.space.id,
            status: 'current',
            title: p.title,
            parentId: ctx.space.homepageId,
            body: { representation: 'atlas_doc_format', value: JSON.stringify(pageBody(p)) },
          });
        } catch (err) {
          throw confluenceHint(err, p.creator, 'add pages');
        }
      });
      if (res) {
        pageId = res.id;
        state.pages[p.id] = { id: res.id };
      }
      // POST /wiki/rest/api/content/{id}/label — global labels
      await act('label page', `${p.id}`, () =>
        as(p.creator).write(
          'POST',
          `/wiki/rest/api/content/${pageId}/label`,
          labelsFor(p.id).map((name) => ({ prefix: 'global', name })),
        ),
      );
    } else state.pages[p.id] = { id: pageId };

    const authors = pageId ? await pageVersionAuthors(reader, pageId) : [];
    for (const editor of p.editors) {
      if (authors.includes(id(editor, ctx))) continue;
      await act('edit page', `${p.id} as ${editor}`, async () => {
        if (!pageId) return undefined;
        // GET then PUT /wiki/api/v2/pages/{id} — a new version authored by the editor
        const cur = await as(editor).get<{
          title: string;
          version: { number: number };
          body: { atlas_doc_format: { value: string } };
        }>(`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`);
        const body = JSON.parse(cur.body.atlas_doc_format.value) as AdfNode;
        body.content = [...(body.content ?? []), paragraph(p.editNotes?.[editor] ?? '')];
        const version = cur.version.number + 1;
        state.pageEdits[`${p.id}:${editor}`] = version;
        try {
          return await as(editor).write('PUT', `/wiki/api/v2/pages/${pageId}`, {
            id: pageId,
            status: 'current',
            title: cur.title,
            body: { representation: 'atlas_doc_format', value: JSON.stringify(body) },
            version: { number: version, message: 'Northwind seed edit' },
          });
        } catch (err) {
          throw confluenceHint(err, editor, 'edit pages');
        }
      });
    }
    await ensurePageComments(p.id, pageId, p.comments ?? [], ctx);
  }
}

async function ensurePageComments(
  specId: string,
  pageId: string | undefined,
  list: Comment[],
  ctx: Context,
) {
  const existing = pageId ? await footerComments(as(spec.people[0]?.key ?? 'priya'), pageId) : [];
  for (const [n, c] of list.entries()) {
    const slot = `${specId}#${n + 1}`;
    const match = existing.find(
      (x) =>
        x.version.authorId === id(c.author, ctx) &&
        plainText(JSON.parse(x.body?.atlas_doc_format?.value ?? '{}')).trim() === c.text,
    );
    if (match) {
      state.comments[slot] = match.id;
      continue;
    }
    // POST /wiki/api/v2/footer-comments — as the comment's author
    const res = await act('page comment', `${specId} by ${c.author}`, async () => {
      try {
        return await as(c.author).write<{ id: string }>('POST', '/wiki/api/v2/footer-comments', {
          pageId,
          body: {
            representation: 'atlas_doc_format',
            value: JSON.stringify(doc(paragraph(c.text))),
          },
        });
      } catch (err) {
        throw confluenceHint(err, c.author, 'add comments');
      }
    });
    if (res) state.comments[slot] = res.id;
  }
}

// ---------------------------------------------------------------- main
async function main() {
  const start = new Date().toISOString();
  console.log(`Northwind seed${dryRun ? ' (DRY RUN: no writes)' : ''} → ${env.site}`);
  const ctx = await preflight();
  printRows('Preflight');
  if (rows.some(([, , ok]) => ok === false)) {
    console.error('\nPreflight failed: fix the FAIL rows above, then re-run.');
    process.exitCode = 1;
    return;
  }
  state.referenceDate ??= offsetToDate(0, new Date());
  for (const [key, info] of ctx.projects) state.spaces[key] = info.id;
  state.spaces[ctx.space.key] = ctx.space.id;

  const reader = as(spec.people[0]?.key ?? 'priya');
  const existing = new Map(
    (await seededIssues(reader, spec, ['issuelinks'])).flatMap((i) => {
      const sid = specIdOf(i.fields.labels, spec);
      return sid ? [[sid, i] as const] : [];
    }),
  );
  // Search can lag a fresh create: an issue in the state file but not yet found is read by key,
  // so a paused run never creates it twice.
  for (const [sid, ref] of Object.entries(state.issues)) {
    if (existing.has(sid)) continue;
    const fields =
      'summary,labels,project,issuetype,creator,reporter,assignee,status,duedate,parent,issuelinks';
    // GET /rest/api/3/issue/{key}
    existing.set(
      sid,
      await reader.get<SeededIssue>(`/rest/api/3/issue/${ref.key}?fields=${fields}`),
    );
  }
  console.log(
    `\nAlready seeded: ${existing.size} Jira work items. Seed date (due-date reference): ${state.referenceDate}`,
  );

  for (const e of spec.epics) await upsertIssue(e, 'epic', ctx, existing);
  for (const i of spec.items) await upsertIssue(i, 'task', ctx, existing);
  for (const e of spec.epics) await ensureLinks(e, existing);
  for (const w of [...spec.epics, ...spec.items]) await ensureComments(w, ctx);
  await upsertPages(ctx);

  const counts = actions.reduce<Record<string, number>>(
    (m, a) => ({ ...m, [a.kind]: (m[a.kind] ?? 0) + 1 }),
    {},
  );
  console.log(
    `\n${dryRun ? 'Would write' : 'Wrote'}: ${
      Object.entries(counts)
        .map(([k, v]) => `${v} ${k}`)
        .join(', ') || 'nothing (already up to date)'
    }`,
  );
  const calls = [...clients.values()].reduce((n, c) => n + c.calls.read, 0);
  console.log(`REST reads: ${calls}. Manual steps (goal, teams): seed/MANUAL_STEPS.md`);
  if (!dryRun) {
    if (actions.length)
      state.runs.push({ start, end: new Date().toISOString(), writes: actions.length });
    saveState(state, profile.statePath);
  }
}

main().catch((err: unknown) => {
  if (err instanceof Paused) {
    saveState(state, profile.statePath);
    console.log(`\nPaused after ${actions.length} writes: run the same command again to continue.`);
    process.exitCode = 3;
    return;
  }
  console.error(`\nSeed stopped: ${err instanceof Error ? err.message : String(err)}`);
  if (!dryRun) saveState(state, profile.statePath);
  process.exitCode = 1;
});
