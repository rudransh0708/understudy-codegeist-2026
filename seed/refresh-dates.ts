// npm run seed:refresh-dates [-- --dry-run]
// Moves every seeded due date so it is again relative to today (e.g. "due in 9 days"), using the
// offsets in seed/northwind.yaml. Run it before recording the demo video.
import { loadEnv } from './lib/env';
import { profileOf } from './lib/profile';
import { client, makeClients, seededIssues, specIdOf } from './lib/site';
import { loadSpec, parseOffset } from './lib/spec';
import { loadState, saveState } from './lib/state';
import { offsetToDate } from '../src/engine/graph';

const dryRun = process.argv.includes('--dry-run');

async function main() {
  const spec = loadSpec();
  const profile = profileOf();
  const env = loadEnv(spec, profile.envPath);
  const clients = makeClients(env, dryRun);
  const state = loadState(env.site, profile.statePath);
  const today = new Date();
  const issues = await seededIssues(client(clients, spec.people[0]?.key ?? 'priya'), spec);
  const byId = new Map(issues.map((i) => [specIdOf(i.fields.labels, spec), i]));
  console.log(
    `Refresh due dates${dryRun ? ' (DRY RUN)' : ''}: reference ${offsetToDate(0, today)}`,
  );
  for (const e of spec.epics) {
    if (e.due === undefined) continue;
    const issue = byId.get(e.id);
    if (!issue) {
      console.log(`  ${e.id}: not seeded, skipped`);
      continue;
    }
    const due = offsetToDate(parseOffset(e.due), today);
    if (issue.fields.duedate !== due) {
      // PUT /rest/api/3/issue/{key} — Edit issue (as the assignee, or the creator if unassigned)
      await client(clients, e.assignee ?? e.creator).write(
        'PUT',
        `/rest/api/3/issue/${issue.key}`,
        {
          fields: { duedate: due },
        },
      );
    }
    console.log(
      `  ${issue.key.padEnd(10)} ${e.due.padStart(5)} → ${due}${issue.fields.duedate === due ? ' (unchanged)' : ''}`,
    );
    state.dueDates[e.id] = due;
  }
  if (!dryRun) {
    state.referenceDate = offsetToDate(0, today);
    saveState(state, profile.statePath);
  }
}

main().catch((err: unknown) => {
  console.error(`refresh-dates stopped: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
