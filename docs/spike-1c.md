# Step 1C — platform spikes

Each spike answers one question that would force a redesign if we found the answer late. All
spike code lives in `src/spike/` and `static/spike-ui/`. Spike writes go only to KVS keys with
the `spike:` prefix and to the `spike_scan` SQL table. Docs facts were looked up with the
`forge` MCP server and are cited inline. Where a doc and an observation disagree, both are
recorded and the observation wins.

**Status:** Part 1C-i is built and waiting for deploy. Evidence marked _pending_ is filled in
from the browser checklist after the deploy.

## Part 1C-i deploy

- One major version: adds the `sql` module, the `storage:app` scope and a `content.styles`
  CSP entry, so it needs `--approve MAJOR_VERSION_RULE` and `forge install --upgrade`.
- `forge lint` (2026-12-03): 0 errors, 1 approval (major version upgrade, scope change).
- **Docs vs observation (1):** the Jira project page docs describe subpages but do not say the
  module is single-entry. `forge lint` rejects a second `jira:projectPage`
  (`Only a single entry of the jira:projectPage module can be defined in the manifest`,
  rule `valid-module-required`). The S5 page is therefore a `jira:globalPage` (also one per
  app, [docs](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page/)).
  Product impact: one project page per app. The product's Resilience page and any extra
  project-level screens must be subpages (`pages`/`sections`, Custom UI only) of that one module.

---

## S1. Scan time and the function limit

**Question.** Can one resolver invocation run every curated query a team scan needs, as the
user, with full paging, inside the platform limits, with a 2× safety margin at 10× the team?

**Why it matters.** FIND. It decides whether the scan is one cached call or a chunked job (D1).

**What was built.** Button "Timed scan (S1)" → resolver `timedScan` → `src/spike/timed-scan.ts`.
Four dependent phases, each run in parallel with at most 8 queries in flight and a shared
20 s budget:

1. `atlassianTeamsBySpace` for PAY and NWPLAT; keep only the two Northwind teams.
2. `atlassianTeamMembers` + `spacesByAtlassianTeam` per team; `jiraSpaceWorkItems` per space.
3. `atlassianTeamsBySpace_confluence` per discovered Confluence space; assigned + reported per
   user; `jiraWorkItemComments_P3650D` + `jiraWorkItemGoals` per work item;
   creator/contributors/owners per page.
4. `atlassianGoalUpdates` per goal (handover context, not a knowledge signal).

Page ids come from the seed record because no curated query lists a space's pages (a D3
fallback the engine will count). Unit tests: `tests/timed-scan.test.ts`.

**Docs facts** ([invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/)):

| Limit                               | Value                                                               |
| ----------------------------------- | ------------------------------------------------------------------- |
| Resolver runtime                    | 25 s                                                                |
| Async consumer / scheduled trigger  | 55 s default, up to 900 s with `timeoutSeconds`                     |
| Egress requests per invocation      | 100 per runtime minute (excludes `requestJira`/`requestConfluence`) |
| Network requests per app per tenant | 100,000 per minute                                                  |
| Invocation rate                     | 1,200/min per user; 7,000/min and 300/s per install                 |
| Memory                              | 512 MB default, up to 1024 MB                                       |
| Front-end `invoke` payload          | request 500 KB, response 5 MB                                       |

The docs do not say whether `requestTeamworkGraph` counts as egress for the 100/minute limit.
The scan measures it.

**Plan size** (`estimateRequests`, ≥1 request per task plus paging):

| Scope                  | Teams | Spaces | Users | Work items | Pages | Goals | Requests |
| ---------------------- | ----- | ------ | ----- | ---------- | ----- | ----- | -------- |
| Northwind              | 2     | 2      | 6     | 52         | 8     | 1     | ~156     |
| 10× (~60 people, ~500) | 20    | 20     | 60    | 520        | 80    | 10    | ~1,533   |

**Evidence.** _pending_: total ms, per-query ms, requests, rows, `completed`, errors.

**Result.** _pending_

**Decision.** _pending_ (feeds D1).

**Fallback if it fails.** Split the scan into user-triggered chunks of one phase (or one batch
of ~25 work items) per resolver call, cached in storage, with progress shown in the UI; or run
it in an async consumer if S2 shows asUser works there.

---

## S2. Async queue and asUser

**Question.** Can an `@forge/events` consumer, started from a user's resolver call, still call
the Teamwork Graph as that user? Does `asApp()` REST work there?

**Why it matters.** FIND. A consumer can run up to 900 s, which would remove the 25 s ceiling.

**What was built.** "Push async event (S2)" → `pushAsync` pushes one event to queue
`spike-async` → consumer `spike/async.consumer` (`timeoutSeconds: 120`) runs
`probeGraphAsUser` (one page of `jiraSpaceWorkItems` for PAY) and `probeRestAsApp`
(`GET /rest/api/3/serverInfo`, no scope needed) and writes `spike:async:result`.
"Check async result (S2)" reads it.

**Docs facts** ([async events](https://developer.atlassian.com/platform/forge/runtime-reference/async-events-api/)):
up to 50 events and 200 KB per push; `delayInSeconds` up to 15 min; consumer default 55 s, up
to 900 s; the consumer context carries `principal`, `installContext`, `installation`,
`workspaceId`. The docs do not say whether `asUser()` works in a consumer.

**Evidence.** _pending_: `principalPresent`, `principalIsPusher`, `asUserGraph`, `asAppRest`,
`queueDelayMs`.

**Result.** _pending_ · **Decision.** _pending_ (D1 revision).

**Fallback if it fails.** Keep graph calls in resolvers (chunked as in S1); use the consumer
only for REST and storage work.

---

## S3. Scheduled trigger

**Question.** Does a `scheduledTrigger` fire on the shortest interval, and is it really without
a user (so asUser fails, as D1 assumes), while `asApp()` REST works?

**Why it matters.** FIND. It decides what the background refresh can do.

**What was built.** `spike-heartbeat`, interval `fiveMinute` → `spike/heartbeat.handler`
appends to `spike:heartbeat` (count, last 10 times, asUser graph probe, asApp REST probe).
"Check heartbeat (S3)" reads it.

**Docs facts** ([scheduled trigger](https://developer.atlassian.com/platform/forge/manifest-reference/modules/scheduled-trigger/),
[limits](https://developer.atlassian.com/platform/forge/limits-scheduled-trigger/)): intervals
`fiveMinute`, `hour`, `day`, `week`; first run ~5 min after deploy; max 5 triggers, only 1 on
`fiveMinute`; "run without a user context"; errors are not retried; duplicates are possible.
Offline user impersonation exists (scopes as a map with `allowImpersonation: true`,
[permissions](https://developer.atlassian.com/platform/forge/manifest-reference/permissions/)).
Not used: it changes scopes and consent, so it is an option for D1, not a spike.

**Evidence.** _pending_. **Result.** _pending_. **Decision.** _pending_. After it fires, the
interval goes to `week` (small follow-up deploy).

**Fallback if it fails.** No scheduled refresh; scores show "last scanned <date>" and the user
rescans.

---

## S4. Storage: Forge SQL vs KVS

**Question.** Where should cached scans, consent records, pledges, plans, settings and the
`create_handover_plan` idempotency keys live?

**Why it matters.** FIND (cached scans), PICK (consent), DRAFT (plans, idempotency).

**What was built.** "Storage test: KVS vs SQL (S4)" → `storageTest` runs migration
`v001_create_spike_scan`, then writes and reads one cached Northwind scan at 1×, 10× and 40×
size in KVS (`spike:scan:northwind-x*`) and in SQL (`spike_scan`), times each, and tries a KVS
prefix query and an SQL aggregate.

**Docs facts:**

|                | KVS ([limits](https://developer.atlassian.com/platform/forge/limits-kvs-ce/)) | Forge SQL ([limits](https://developer.atlassian.com/platform/forge/limits-sql/)) |
| -------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Value / row    | 240 KiB per value, key ≤ 500 chars                                            | 6 MiB per row; request 1 MiB, response 4 MiB per query                           |
| Total          | —                                                                             | 128 MiB dev / 256 MiB staging / 1 GiB prod per install; 200 tables               |
| Throughput     | 1000 RPS; 4000 10 KB-units of reads and writes per minute                     | 150 DML RPS; 25 DDL/min; total query time 62.5 s per minute                      |
| Query          | key prefix only (`beginsWith`), cursor paging                                 | SQL (MySQL), one statement per query, no foreign keys                            |
| Timeouts       | —                                                                             | SELECT 5 s, DML 10 s, DDL 20 s                                                   |
| Transactions   | 25 ops / 4 MB                                                                 | single statements                                                                |
| Data residency | yes                                                                           | yes                                                                              |

Caveat: the Runs on Atlassian docs say eligibility checks may be inaccurate for apps that
adopted Forge SQL during EAP/Preview until they redeploy
([docs](https://developer.atlassian.com/platform/forge/runs-on-atlassian-apps/)). We adopt
it at GA, and `forge eligibility` after this deploy confirms.

Fixture sizes: 1× ≈ _pending_ bytes (the raw fixture file is 57,975 bytes).

**Evidence.** _pending_. **Result.** _pending_. **Decision.** _pending_ (D5).

**Fallback if it fails.** KVS only, sharding cached scans across keys under 240 KiB.

---

## S5. Custom UI with Atlaskit

**Question.** Does a Custom UI page with Atlaskit keep every keystroke (UI Kit dropped some in
Step 1A), and what are its bundle size, CSP issues and bridge round trip?

**Why it matters.** All three verbs: every product screen is built on this.

**What was built.** `static/spike-ui` (Vite 8 + React 18 + `@atlaskit/dynamic-table`,
`textfield`, `button`, `heading`, `section-message`, `tokens`, `css-reset`), built to
`static/spike-ui/build`, served by `jira:globalPage` "Understudy (Custom UI spike)". Theme via
`view.theme.enable()` ([design tokens](https://developer.atlassian.com/platform/forge/design-tokens-and-theming/)).
The table is fed by resolver `cuiTable` through `invoke`. A Textfield shows a live character
count. A button measures 5 `invoke('cuiPing')` round trips.

- CSP: `permissions.content.styles: unsafe-inline`, because Atlaskit (Emotion) injects style
  tags ([permissions](https://developer.atlassian.com/platform/forge/manifest-reference/permissions/)).
  Not egress, so no eligibility effect.
- `ads-mcp` timed out twice (300 s, no response). Component props were taken from the
  installed packages' type declarations instead.

**Evidence.**

- Bundle (`npm run build:ui`, 2026-12-03): `build/` 1.2 MB on disk; main chunk 736 kB
  (206 kB gzip). Theme CSS chunks load on demand.
- Keystroke test, CSP errors, round trips: _pending_.

**Result.** _pending_. **Decision.** _pending_ (D6).

**Fallback if it fails.** UI Kit with no free-text inputs (selects only), as in the spike.

---

## S6. Lifecycle events and sample mode

**Question.** Which lifecycle events exist and what do they carry? How should sample mode load
the Northwind fixture at install?

**Why it matters.** FIND: judges and new installs see a working demo without seeding a site.

**What was built.** `trigger` `spike-lifecycle` on `avi:forge:installed:app` and
`avi:forge:upgraded:app` → `spike/lifecycle.handler` writes `spike:lifecycle:<timestamp>`
with key names only (`describeLifecycle`, tested so no value is stored). "Check lifecycle
events (S6)" reads them.

**Docs facts** ([life cycle events](https://developer.atlassian.com/platform/forge/events-reference/life-cycle/)):

- `avi:forge:installed:app`: `id`, `installerAccountId?`, `app {id, version, name?, ownerAccountId?}`, `environment? {id}`.
- `avi:forge:upgraded:app`: the same plus `upgraderAccountId?` and `permissions?`. Sent **only for
  major version upgrades**.
- `preUninstall` module: 55 s, runs before uninstall.
- `asApp()` may get 401/403 during install while permissions propagate; retry with
  `InvocationError({ retryAfter, retryReason: FUNCTION_RETRY_REQUEST })` (up to 4 retries).
- Trigger events can take up to 3 minutes to arrive
  ([trigger](https://developer.atlassian.com/platform/forge/manifest-reference/modules/trigger/)).

**Test method (no uninstall, no second app copy).** This deploy is a major version, so
`forge install --upgrade` fires `avi:forge:upgraded:app`. The installed event is the same
module, and its payload is documented. Testing it live would need an uninstall/reinstall or a
second site, so we ask before doing that.

**Evidence.** _pending_. **Result.** _pending_. **Decision.** _pending_ (D7).

**Fallback if it fails.** A "Load sample data" button in the app, run by the user.

---

## Summary

| Spike | Verb            | Result    | Decision  |
| ----- | --------------- | --------- | --------- |
| S1    | FIND            | _pending_ | _pending_ |
| S2    | FIND            | _pending_ | _pending_ |
| S3    | FIND            | _pending_ | _pending_ |
| S4    | FIND/PICK/DRAFT | _pending_ | _pending_ |
| S5    | all             | _pending_ | _pending_ |
| S6    | FIND            | _pending_ | _pending_ |
