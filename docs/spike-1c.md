# Step 1C — platform spikes

Each spike answers one question that would force a redesign if we found the answer late. All
spike code lives in `src/spike/` and `static/spike-ui/`. Spike writes go only to KVS keys with
the `spike:` prefix and to the `spike_scan` SQL table. Docs facts were looked up with the
`forge` MCP server and are cited inline. Where a doc and an observation disagree, both are
recorded and the observation wins.

**Status:** Part 1C-i done (2026-12-03). App **v4.0.0** (development) is Runs on Atlassian
eligible. CI green: run #21 (`fcb5241`) and run #22 (`086d5f3`). The heartbeat is moved to
`week` in a minor follow-up deploy. Part 1C-ii (Rovo, MCP, Forge LLM) follows.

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

**Evidence** (PAY project page, 2026-12-03T19:05:43Z, one resolver call):

- Server: **4,976 ms**, 150 tasks, **151 requests**, 253 rows, `completed: true`, 0 skipped,
  0 errors. Browser round trip 7,606 ms (≈2.6 s of cold start and bridge overhead).
- Found: 2 teams, 6 users, 52 work items, 8 pages, 1 goal. The estimator predicted 156
  requests; 151 were made (it overcounts paging on the per-user lists).
- Sum of per-query time 28,811 ms over 4,976 ms wall: effective parallelism ≈ 5.8 of 8.
  Mean 191 ms per request; throughput ≈ **30 requests/s**.

| Query                              | Calls | Requests | Rows | Total ms | Max ms |
| ---------------------------------- | ----- | -------- | ---- | -------- | ------ |
| atlassianTeamsBySpace              | 2     | 2        | 2    | 918      | 499    |
| atlassianTeamMembers               | 2     | 2        | 6    | 560      | 280    |
| spacesByAtlassianTeam              | 2     | 2        | 4    | 937      | 478    |
| jiraSpaceWorkItems                 | 2     | 3        | 52   | 1,634    | 961    |
| atlassianUserAssignedJiraWorkItems | 6     | 6        | 52   | 2,159    | 566    |
| atlassianTeamsBySpace_confluence   | 1     | 1        | 2    | 129      | 129    |
| atlassianUserReportedJiraWorkItems | 6     | 6        | 52   | 1,770    | 418    |
| jiraWorkItemGoals                  | 52    | 52       | 2    | 5,205    | 278    |
| jiraWorkItemComments_P3650D        | 52    | 52       | 50   | 10,634   | 417    |
| confluencePageCreator              | 8     | 8        | 8    | 1,669    | 254    |
| confluencePageContributors         | 8     | 8        | 14   | 1,445    | 276    |
| confluencePageOwners               | 8     | 8        | 8    | 1,496    | 259    |
| atlassianGoalUpdates               | 1     | 1        | 1    | 255      | 255    |

- **Per-item queries dominate:** goals + comments are 104 of 151 requests (69%) and 15.8 s of
  the 28.8 s of query time.
- **Docs vs observation (2), egress limit.** The limits page counts "network requests per
  invocation, excluding those made using requestJira or requestConfluence" and says "a
  function without a timeout declared is limited to 100 requests"
  ([invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/)).
  `requestTeamworkGraph` is not in the exclusion, so by the text this call (no
  `timeoutSeconds`) was capped at 100. **Observed: 151 graph requests in one invocation, no
  throttling or error.** So either graph calls are not counted as egress, or the cap is not
  enforced the way the text reads. The docs do not say which. We trust the observation, but
  do not rely on it: product batches stay at ≤ 90 requests per invocation, which satisfies
  both readings.

**Extrapolation to 10×** (~60 people, ~520 items, ~1,533 requests):

- Time: 1,533 ÷ 30 req/s ≈ **51 s** at concurrency 8, about 2× the 25 s resolver limit. With
  a 2× margin a call may use ~12.5 s (≈ 375 requests by time).
- Egress text: ≤ 100 requests per call → ≥ 16 calls.
- **A single resolver call does not fit at 10×.** Chunked at ≤ 90 requests per call: ~17 calls of
  ~3 s plus ~0.5 s round trip each, ≈ 60 s with progress, each call far inside both limits.

**Result. PARTIAL.** Northwind scope: PASS (5.0 s = 20% of the limit, a 5× margin). 10×: FAIL
for a single call; it needs chunking.

**Decision.** Chunked, user-driven scan (D1 revised). Batch limit = min(90 requests,
time budget 12.5 s). Per-item queries are the cost driver, so batching and incremental rescans
are Step 2 features, not later optimisations.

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

**Evidence** (pushed 2026-12-03T19:06:16.709Z by a user's resolver call; consumer started
19:06:18.735Z):

```json
{
  "asAppRest": { "ms": 353, "ok": true, "status": 200 },
  "asUserGraph": {
    "error": "PROXY_ERR: Forge platform failed to process runtime HTTP request - 401 - AUTH_TYPE_UNAVAILABLE",
    "ms": 183,
    "ok": false,
    "rows": 0
  },
  "principalIsPusher": false,
  "principalPresent": false,
  "queueDelayMs": 2026
}
```

- **Docs vs observation (3).** The docs list `principal` among the consumer context fields.
  Observed: no principal in a consumer, even when the event was pushed from a user's resolver
  call.
- Queue delay ≈ 2 s.

**Result. FAIL for asUser** (the question asked); asApp REST works.

**Decision.** Teamwork Graph calls never run in consumers. Consumers handle REST (asApp) and
storage work only (D1 revised).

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

**Evidence** (deployed ~19:04Z, checked 19:20Z on 2026-12-03):

```json
{
  "count": 3,
  "firedAt": ["2026-12-03T19:10:16.560Z", "2026-12-03T19:15:15.446Z", "2026-12-03T19:20:15.509Z"],
  "last": {
    "asAppRest": { "ms": 339, "ok": true, "status": 200 },
    "asUserGraph": {
      "error": "PROXY_ERR: Forge platform failed to process runtime HTTP request - 401 - AUTH_TYPE_UNAVAILABLE",
      "ms": 19,
      "ok": false,
      "rows": 0
    }
  }
}
```

- First fire ~6 min after the deploy (docs: "about 5 minutes"). Then every 5 min ± 1 s.
- asApp REST works. asUser graph fails with the same `401 AUTH_TYPE_UNAVAILABLE` as the async
  consumer (S2), as the docs say ("run without a user context"). This is a second independent
  confirmation of D1.

**Result. PASS.**

**Decision.** D1 holds: the scheduled job refreshes REST and storage data only, and graph-based
scores show "stale since <date>". The interval is now `week` (the D1 cadence), deployed as a
minor version: changing the interval changes no permission. Per the docs, any scheduled-trigger
change recreates the triggers and resets their start times.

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

**Evidence** (2026-12-03):

- The test payload is the generated Northwind expected values (2,158 bytes at 1×), not a full
  engine scan. Sizes: 1× 2,158 · 10× 20,941 · 40× 83,551 bytes.
- Migration `v001_create_spike_scan`: ok, 980 ms.

| Size | KVS write / read ms | SQL write / read ms |
| ---- | ------------------- | ------------------- |
| 1×   | 35 / 44             | 35 / 19             |
| 10×  | 36 / 35             | 22 / 15             |
| 40×  | 52 / 40             | 29 / 22             |

- SQL `dbExecutionTime` 5–8 ms. KVS prefix query (`beginsWith('spike:')`): ok, 43 ms, 6 keys.
  SQL aggregate (`COUNT`, `SUM` with `WHERE`): ok, 29 ms (`n=3`, total 106,650).
  "Check stored scans" read back 3 records (2,158 / 20,941 / 83,551 chars).
- Size check for a real cached scan: S1 returned 253 rows for Northwind. At 10× (~2,500 rows)
  and ~100 bytes per row, one snapshot is ~250 KB, above the 240 KiB KVS value limit. A
  single-value KVS snapshot does not scale; per-item SQL rows do.

**Result. PASS.** Both stores work; latencies are similar and small. SQL adds filtering and
aggregation.

**Decision.** D5.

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
- Keystrokes: typed `abcdefghijklmnopqrstuvwxyz0123456789ABCD` quickly → "Characters: 40 ·
  change events: 40", field text exact. **No dropped keystrokes** (UI Kit dropped some in 1A).
- Bridge round trips (ms): 1,716 (cold, first call on page load), then 451, 400, 790, 464, 460. **Median 464 ms warm.**
- Table: PAY 40, NWPLAT 12, matching the ground truth.
- CSP: no "Content Security Policy" or "Refused to" messages, no errors after a fresh reload.
  Caveat: the browser assistant read the top-frame console, so messages logged only inside
  the iframe may not have been captured.

**Result. PASS.**

**Decision.** D6. UI implication: invokes cost ~0.5 s each, so screens load data in one call
per view, not one call per row.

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

**Evidence** (`avi:forge:upgraded:app`, live, after `forge install --upgrade`):

```json
{
  "eventType": "avi:forge:upgraded:app",
  "at": "2026-12-03T19:05:04.979Z",
  "eventKeys": [
    "app",
    "context",
    "environment",
    "eventType",
    "id",
    "permissions",
    "selfGenerated",
    "upgraderAccountId"
  ],
  "contextKeys": ["installContext", "installation", "principal", "workspaceId"],
  "appKeys": ["id", "name", "ownerAccountId", "version"],
  "permissionKeys": ["scopes"],
  "hasInstaller": false,
  "hasPrincipal": false,
  "hasUpgrader": true
}
```

- Matches the documented payload, plus `context`, `eventType` and `selfGenerated`, which the
  docs do not list (docs vs observation (4); harmless).
- `principal` is a context key but has no account id, so there is **no user principal at
  lifecycle time** (same as S2): no asUser, so no graph calls.
- `avi:forge:installed:app`: **docs-only**. Testing it needs a fresh install (uninstall or a
  second site); not done. Its documented payload is `id`, `installerAccountId?`, `app`,
  `environment?`.

**Result. PARTIAL.** Upgraded event PASS (live); installed event docs-only.

**Decision.** D7.

**Fallback if it fails.** A "Load sample data" button in the app, run by the user.

---

## Summary

Runs on Atlassian: v4.0.0 (all 1C-i modules) and v4.1.0 (weekly heartbeat) **eligible**, 2026-12-03.

| Spike | Verb            | Result                                                                        | Decision                                               |
| ----- | --------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ |
| S1    | FIND            | PARTIAL: Northwind 5.0 s / 151 requests in one call; 10× ≈ 51 s, does not fit | Chunked user-driven scan, ≤ 90 requests per call (D1)  |
| S2    | FIND            | FAIL (asUser: 401 AUTH_TYPE_UNAVAILABLE, no principal); asApp REST ok         | No graph calls in consumers (D1)                       |
| S3    | FIND            | PASS: fired every 5 min; asApp ok; asUser 401 AUTH_TYPE_UNAVAILABLE           | Weekly REST-only refresh (D1); interval now `week`     |
| S4    | FIND/PICK/DRAFT | PASS: KVS and SQL 15–52 ms at up to 83 KB                                     | SQL for records, KVS for settings/pointers (D5)        |
| S5    | all             | PASS: 40/40 keystrokes, median 464 ms invoke, no CSP errors                   | Custom UI for all product screens (D6)                 |
| S6    | FIND            | PARTIAL: upgraded event live; installed docs-only; no principal               | Sample mode via install trigger → queue → storage (D7) |
