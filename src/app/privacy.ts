// D17: the weekly personal data report (scheduledTrigger `understudy-personal-data`). Runs as the
// app, never as a user, and touches no Teamwork Graph (graph calls are user-only, D1).
// Privacy API: https://developer.atlassian.com/platform/forge/runtime-reference/privacy-api/
// GET /rest/api/3/user (read:jira-user, already declared): https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-users/#api-rest-api-3-user-get
import api, { privacy, route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { SqlPersonalDataStore } from '../storage/personal-data-store';
import { personalDataCycle } from './personal-data';

async function displayName(accountId: string): Promise<string | null> {
  const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
  if (!res.ok) return null;
  const user = (await res.json()) as { displayName?: string };
  return user.displayName || null;
}

export async function handler() {
  const r = await personalDataCycle({
    store: new SqlPersonalDataStore(),
    report: (accounts) => privacy.reportPersonalData(accounts),
    displayName,
    kv: { get: (k) => kvs.get(k), set: (k, v) => kvs.set(k, v as never) },
    now: () => new Date(),
  });
  // Counts only: never account ids or names in logs.
  console.log(
    `[privacy] reported ${r.reported}, closed ${r.closed}, updated ${r.updated}, unresolved ${r.unresolved}`,
  );
}
