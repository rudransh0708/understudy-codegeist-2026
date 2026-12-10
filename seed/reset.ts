// npm run reset -- --yes [--dry-run]
// Deletes ONLY content that carries the understudy-seed label inside the Northwind spaces
// (Jira PAY/NWPLAT, Confluence NWP). Refuses to run without --yes. Never touches anything else.
import { loadEnv } from './lib/env';
import { profileOf } from './lib/profile';
import { HttpError } from './lib/http';
import {
  accounts,
  client,
  confluenceSpace,
  jiraPermissions,
  makeClients,
  seededIssues,
  seededPages,
  specIdOf,
} from './lib/site';
import { loadSpec } from './lib/spec';
import { loadState, saveState } from './lib/state';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');

async function main() {
  if (!args.includes('--yes')) {
    console.error('Refusing to reset without --yes. Usage: npm run reset -- --yes [--dry-run]');
    process.exitCode = 2;
    return;
  }
  const spec = loadSpec();
  const profile = profileOf();
  const env = loadEnv(spec, profile.envPath);
  const clients = makeClients(env, dryRun);
  const reader = client(clients, spec.people[0]?.key ?? 'priya');
  const projects = new Set(spec.spaces.jira.map((s) => s.key));

  // The JQL already restricts to our projects and label; re-check each result before deleting.
  const issues = (await seededIssues(reader, spec)).filter(
    (i) => projects.has(i.fields.project.key) && i.fields.labels.includes(spec.seedLabel),
  );
  const space = await confluenceSpace(reader, spec.spaces.confluence[0]?.key ?? 'NWP');
  const pages = (await seededPages(reader, spec, space)).filter((p) =>
    p.labels.includes(spec.seedLabel),
  );

  console.log(`Northwind reset${dryRun ? ' (DRY RUN: nothing deleted)' : ''} → ${env.site}`);
  console.log(
    `\nJira work items with label ${spec.seedLabel} in ${[...projects].join(', ')}: ${issues.length}`,
  );
  for (const i of issues)
    console.log(
      `  ${i.key.padEnd(10)} ${(specIdOf(i.fields.labels, spec) ?? '?').padEnd(24)} ${i.fields.summary}`,
    );
  console.log(`\nConfluence pages with label ${spec.seedLabel} in ${space.key}: ${pages.length}`);
  for (const p of pages)
    console.log(`  ${p.id.padEnd(10)} ${(specIdOf(p.labels, spec) ?? '?').padEnd(24)} ${p.title}`);

  // Deleting Jira work items needs the "Delete work items" (DELETE_ISSUES) permission.
  const acct = await accounts(clients);
  const deleters: string[] = [];
  for (const s of projects) {
    for (const p of spec.people)
      if ((await jiraPermissions(client(clients, p.key), s)).DELETE_ISSUES)
        deleters.push(`${s}:${p.key}`);
  }
  const deleterFor = (projectKey: string) =>
    deleters.find((d) => d.startsWith(`${projectKey}:`))?.split(':')[1];
  const blocked = [...projects].filter(
    (s) => issues.some((i) => i.fields.project.key === s) && !deleterFor(s),
  );
  if (blocked.length)
    console.log(
      `\nNo seed account has "Delete work items" in ${blocked.join(', ')}. Grant it (Space settings → ` +
        'Access/Permissions) to one seed account, or delete those items as an admin.',
    );
  if (dryRun) return;

  const state = loadState(env.site, profile.statePath);
  const deleted = new Set<string>();
  // Children first, then epics, so nothing is left orphaned mid-run.
  const ordered = [
    ...issues.filter((i) => i.fields.parent),
    ...issues.filter((i) => !i.fields.parent),
  ];
  for (const i of ordered) {
    const who = deleterFor(i.fields.project.key);
    if (!who) continue;
    // DELETE /rest/api/3/issue/{issueIdOrKey}
    await client(clients, who).write('DELETE', `/rest/api/3/issue/${i.key}`);
    deleted.add(specIdOf(i.fields.labels, spec) ?? '');
    console.log(`  deleted ${i.key}`);
  }
  for (const p of pages) {
    const creator =
      [...acct].find(([, a]) => a.accountId === p.authorId)?.[0] ?? spec.people[0]?.key ?? 'priya';
    try {
      // DELETE /wiki/api/v2/pages/{id} (moves the page to the space trash)
      await client(clients, creator).write('DELETE', `/wiki/api/v2/pages/${p.id}`);
    } catch (err) {
      if (err instanceof HttpError && err.status === 403) {
        console.log(
          `  could not delete page ${p.id} as ${creator}: needs "Delete: Pages" in ${space.key}`,
        );
        continue;
      }
      throw err;
    }
    deleted.add(specIdOf(p.labels, spec) ?? '');
    console.log(`  deleted page ${p.id}`);
  }
  const keep = <T>(m: Record<string, T>) =>
    Object.fromEntries(Object.entries(m).filter(([k]) => !deleted.has(k)));
  state.issues = keep(state.issues);
  state.pages = keep(state.pages);
  if (!blocked.length) {
    state.comments = {};
    state.links = {};
    state.pageEdits = {};
    state.dueDates = {};
    state.referenceDate = null;
  }
  saveState(state, profile.statePath);
}

main().catch((err: unknown) => {
  console.error(`reset stopped: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
