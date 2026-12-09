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

## Part 1C-ii deploy

- One major version for S7–S10. It adds `rovo:agent`, two `action`s, `rovo:mcp`, the `llm`
  module, `app.rovo` metadata, and the scopes `read:jira-work` and `read:jira-user`. So it needs
  `--approve MAJOR_VERSION_RULE` and `forge install --upgrade`.
- `forge lint` (2026-12-04): 0 errors, 1 approval (major version, scope change). `app.rovo` is
  accepted. It is required for apps with `rovo:mcp` from 5 January 2027
  ([manifest reference](https://developer.atlassian.com/platform/forge/manifest-reference/#rovo-metadata)),
  which falls inside judging.
- New SQL migration `v002_create_spike_plans`, on the same single runner as v001
  (`src/spike/migrations.ts`).

---

## S7. Rovo agent + read action

**Question.** Can a Forge Rovo agent answer "who else knows PAY-1?" only through our action?
Does `asUser()` work inside the action for both the Teamwork Graph and REST, and which account
does it run as?

**Why it matters.** PICK in chat, where leads already ask questions.

**What was built.**

- `rovo:agent` "Understudy": its prompt says to always call the action and never guess.
- `action` `get_backup_for_item` (GET, input `issueKey`) → `spike/rovo-actions.getBackupForItem` (moved to `actions/rovo.getBackupForItem` in Step 3):
  - REST `GET /rest/api/3/issue/{key}` (assignee, reporter, comments) as the user;
  - one graph call, `jiraWorkItemComments` (`since: P3650D`) with `content`, `createdAt` and an
    `author` fragment, falling back to ids and content if `author` fails validation;
  - REST `GET /rest/api/3/myself`, compared with the action context's `accountId`.
- Returns a stub: people linked to the item, with reasons and no scores.
- Evidence goes to `spike:rovo:get-*`: account id tails only, ms, graph ok/rows/author field,
  payload and context key names. Shown by "Check Rovo action log (S7–S9)".
- Unit tests: `tests/item.test.ts`.

**Docs facts.**

- Action context carries "the user's `accountId`". Inputs are LLM-extracted and may be wrong,
  so never use them for authorization
  ([action](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/)).
- Action runtime is 55 s
  ([invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/)).
- Action data is limited to 5 MB.
- Agent `name` is at most 30 characters
  ([rovo:agent](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/)).

**Evidence, run 1 (2026-12-04, v5.0.0).** Asked from the PAY spike page in Rovo chat with the
Understudy agent, "Who else knows PAY-1?":

> The following people are directly linked to PAY-1 (Billing retries): @Priya Raman: Assignee,
> reporter, and has commented 2 times. @Lena Novak: Has commented 1 time. This is a Step 1C
> spike stub.

- The agent called the action and reported its result. It did not guess.
- Action log `get-20261204103351197`:
  - REST ok, 283 ms. Total 864 ms.
  - **Graph failed** in 199 ms: `User is not permitted to query this organization; The field at path '/graphStore/cypherQueryV2' was declared as a non null type…`.
    This happened for both the author and the no-author query. Commenters therefore came from REST.
- The PAY-2 lookup before the S8 decline test (`get-20261204103543849`) failed the same way.
- **Identity:**
  - asUser `/myself` = the invoking user (…9f221e).
  - The function's `context` has no `accountId`: its keys are `installContext, installation,
principal, workspaceId`.
  - The account id is in **`payload.context.accountId`**, next to `agentId, cloudId, moduleKey,
userAccess`. The payload also carries `orgId`.
  - `sameUser: false` was our bug: we compared against `context.accountId`.

**Docs vs observation (6).**

- **Where the account id is.** The action docs say "the `context` contains the user's
  `accountId`". Observed: it is in `payload.context.accountId`, not in the second argument.
  Trusting the observation, `invokerAccountId` reads `payload.context.accountId`, then
  `context.principal`.
- **The Cypher path in the error.** It does not mean we send raw Cypher (D2):
  - `grep -ri cypher` finds no use in the code.
  - The only graph field the action sent was the curated `jiraWorkItemComments`.
  - The docs describe Teamwork Graph responses as reflecting "the Cypher-backed graph traversal"
    ([requestTeamworkGraph](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestTeamworkGraph/)),
    so `graphStore/cypherQueryV2` is the server's internal path for curated fields.
  - The open question is why the same curated field is "not permitted" inside an action, and
    only intermittently inside resolvers (S10).

**Fix for run 2.** The action now calls, as the user and in this order:

1. The **exact proven** curated document (`jiraWorkItemComments`, ids only), the one that passed
   the Northwind check in resolvers. This separates "graph unavailable in actions" from "wrong
   field selection".
2. `jiraWorkItemComments` with `content` and `author`, then without `author`.
3. `jiraSpaceWorkItems` selecting `JiraWorkItem.assignee` / `.reporter`
   ([JiraWorkItem fields](https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/JiraWorkItem/)),
   paged until the key is found.

Every request is logged with its full error. Each REST fallback is listed with its reason (D3).
REST remains only for key → id resolution and as the logged fallback.

**Evidence, run 2 (11:50:36Z, v5.1.0).**

- All 4 curated requests failed with the same error, `User is not permitted to query this
organization; …/graphStore/cypherQueryV2…`: comments ids-only (the proven query), comments
  with content and author, comments with content, and `jiraSpaceWorkItems` p1.
- The reply was unchanged: Priya is assignee, reporter and 2 comments; Lena has 1 comment. It came
  through the logged REST fallbacks.
- **Identity, now correct:** `invokerAccountId` …9f221e (from `payload.context.accountId`) equals
  asUser `/myself` …9f221e, so `sameUser: true`. The action runs as the invoking user.

**Result. INCONCLUSIVE for the graph.** Since v5.0.0 the graph fails **app-wide**: the Northwind
check in a resolver scores 0/17, with the same error. See "Blocker: Teamwork Graph after v5.0.0"
below. Settled: the agent always calls the action, asUser REST works in actions, and the identity
is the invoker's. **Decision.**

- The Rovo agent is the chat surface for PICK. It only answers through `get_backup_for_item`,
  which runs as the invoker. Read `payload.context.accountId` for identity, never the inputs.
- Whether a Rovo action can read the graph is **not yet proven**: the graph was failing
  app-wide during both runs. It is rechecked with the open issue below. Until then the action's
  logged REST fallback (D3) answers.

**Fallback if it fails.** If asUser graph fails in actions, the action reads the cached scan from
SQL (D5), written by a user-triggered resolver scan, and says how old it is.

---

## S8. Approval-gated write

**Question.** Does Rovo ask the user to confirm before running a write action? Does a repeat
write the plan only once? Does declining write nothing?

**Why it matters.** DRAFT: "AI drafts, humans approve" with exactly one confirmed write.

**What was built.**

- `action` `create_handover_plan`, `actionVerb: CREATE`, inputs `issueKey` and `backupAccountId`.
- It validates both inputs (`planKey`) and builds the key `issueKey|backupAccountId|UTC date`.
  It runs the migrations, then `INSERT`s into `spike_plans`, whose PRIMARY KEY is that key.
- On an insert error it reads the row back. If the row exists, it returns
  `status: "already done"` and records the insert error code.
- Evidence goes to `spike:rovo:plan-*`. "Check spike plans (S8)" lists rows with account ids
  shortened. Unit tests: `tests/handover.test.ts`.

**Docs facts.** The action docs list the verbs GET, CREATE, UPDATE, DELETE and TRIGGER. The only
stated behaviour is that agents triggered by automation rules don't invoke CREATE, UPDATE,
DELETE or TRIGGER actions. **No page found says which verb makes Rovo ask for confirmation.**
We use CREATE (the right meaning) and observe.

**Evidence (2026-12-04, v5.0.0).**

- **(a) Confirmation.** "Create a handover plan for PAY-1 with Lena Novak as backup" → Rovo showed
  a **"Please review"** card: "Create handover plan · Backup account id: <Lena's account id> ·
  Issue key: PAY-1", with **Confirm selected** and **Cancel**.
  - Confirmed → "A handover plan for PAY-1 with @Lena Novak as the backup has been successfully
    created."
  - Log `plan-20261204103442168`: `created`, migration 1,079 ms, total 1,134 ms.
- **(b) Idempotency.** The same message, confirmed again → "… already exists, and nothing new was
  written."
  - Log `plan-20261204103521573`: `already done`, insert error `SQL_EXECUTION_ERROR`, 290 ms.
  - "Check spike plans" shows **exactly one row**: `PAY-1|…fb4b12|2026-12-04`, created 10:34:42.
- **(c) Decline.** "… PAY-2 …" → the same card → **Cancel** → "The creation of a handover plan
  for PAY-2 … was skipped". There is no `plan-` record, so the action never ran.

**Result: PASS.** `actionVerb: CREATE` makes Rovo ask for confirmation before the action runs, and
a decline never invokes it. Recorded as a docs gap: no page states this.

**Retest (11:51:20Z, v5.1.0): PASS.** The same request reported "already exists, and nothing new
was written". Log `plan-20261204115120677`: `status: already done`, schema check 417 ms, invoker
…9f221e from `payload.context.accountId`.

- The duplicate insert's error was `SQL_EXECUTION_ERROR` with the message **"Unknown SQL
  execution error"**, not "Duplicate entry" / 1062.
- So `isDuplicateKeyError` matched on the unlogged error `context`. That was either real
  duplicate-entry text or a stray `1062`, and we can't tell which. Error text is not a reliable
  signal.
- **Fix:** the action now **reads the row first** and inserts only if it is absent.
  - An insert error counts as "already done" only if the row exists afterwards (a concurrent
    insert won).
  - Otherwise it is a failure.
  - No error text is interpreted. `planStatus` is unit-tested.
  - The error code, redacted message and context keys are still logged.

**Follow-ups, done in the same redeploy as S7 run 2:**

- **"Already done" is now only a duplicate key.** `@forge/sql` has no duplicate-key code, so
  `isDuplicateKeyError` requires `SQL_EXECUTION_ERROR` **and** MySQL's "Duplicate entry" / 1062
  text. Any other execution error is surfaced as a failure. The redacted message is logged so
  the match can be confirmed (retest step below).
- **Migrations no longer run on every call.** `ensureSpikeSchema` runs them once per schema
  version: in memory, then a KVS flag `spike:sql:schema`. The lifecycle trigger runs them on
  install and upgrade (the D7 setup path).
- **`requested_by`** now records the invoker from `payload.context.accountId`. It was `unknown`,
  per the S7 identity finding.

**Decision.** The one write in Step 3 is a Rovo action with `actionVerb: CREATE`, plus the same
idempotency key as its PRIMARY KEY (D5). The Custom UI approve button stays as the non-chat path.

**Fallback if Rovo doesn't confirm.** The write moves out of chat. The action only drafts the
plan into `spike_plans` as `draft`, and the lead approves it with a button in our Custom UI
(the single write, D6). The chat replies with a link.

---

## S9. rovo:mcp

**Question.** Can an external MCP client (Claude) call `get_backup_for_item`? Does `asUser()`
work there, and does it keep the app eligible?

**Why it matters.** PICK and DRAFT from wherever people work, and it resolves the "Unclear" row in
the data-handling module table.

**What was built.** `rovo:mcp` `understudy-mcp`, "Understudy MCP", with one tool,
`get_backup_for_item`. Read-only; the write action is not exposed.

**Docs facts** ([rovo:mcp](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/),
[hello world tutorial](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/)):

- Preview. At most one `rovo:mcp` per app, and at most 50 tools.
- Tools work in Rovo Studio custom agents, and in third-party MCP clients (Preview).
- **Endpoint:** `https://mcp.atlassian.com/forge/<appId>`, where `<appId>` is the UUID after
  `ari:cloud:ecosystem::app/`. Ours is
  `https://mcp.atlassian.com/forge/68fd3d25-70ea-4c28-a1f5-6d51ef8290f0`.
- **Admin toggle:** external exposure is off by default. A site or org admin enables it in
  Atlassian Administration → **Apps → Sites → _site_ → Connected apps** → the app → app details →
  **Tools**, by turning on the tools to expose. It is set per installation (per site).
- **Auth:** OAuth 2.1. The client opens a consent screen where the user picks the site, reviews
  the scopes and tools, and approves. Calls run with the invoking user's permissions.
- **Clients:** "any third-party, MCP-compatible AI client". The tutorial's example is Claude Code
  (`claude mcp add --transport http <name> <url>`, then `/mcp` to connect).
- **Known issue (docs):** "For reliable `asUser()` execution from a third-party client, the tool's
  user must have an app consent entry for this app in their Connected apps. Without this consent
  entry, `asUser()` calls can fail when invoked remotely"
  ([read Jira issues tutorial](https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/)).

**Evidence (2026-12-04, v5.0.0, development).**

- `forge eligibility`: v5.0.0 (with `rovo:mcp`, agent, actions and `llm`) **eligible**.
- Claude Code: `claude mcp add --transport http understudy-mcp https://mcp.atlassian.com/forge/68fd3d25-70ea-4c28-a1f5-6d51ef8290f0`,
  then `/mcp` → Authenticate. The browser opened Atlassian's consent page, "Claude Code is
  requesting access to understudy" (client Claude Code, callback on localhost).
- The **"Site (For Jira, Confluence and other tools)"** dropdown showed "Select" and could not be
  opened, including after a refresh and in Chrome, so **Accept stayed disabled**. Cancelled.
- Atlassian Administration → Connected apps → understudy shows the banner "Some details are
  hidden because sharing is disabled … enable sharing in the developer console". The first check
  reported no Tools section. **Corrected on recheck (2026-12-04):** at the bottom of **Details**
  the page has **TOOLS: "Expose tools to MCP-compatible apps: Disabled · [Enable tools]"**, and
  **AI MODELS: "Access to Atlassian-hosted AI models: Enabled (Anthropic Claude)"**. The first
  check missed it. No admin setting was changed.
- No `spike:rovo:get-*` record came from MCP: the tool was never invoked.

**Docs vs observation (5).**

- The docs say the consent dropdown is "limited to sites where the app is installed and exposure
  is enabled", and exposure is the admin **Tools** toggle. The empty dropdown matches that:
  exposure was never enabled.
- The toggle **is** reachable on a development install that is **Not sharing**, which matches the
  docs: they name no distribution, sharing or environment prerequisite, and the hello-world
  tutorial uses a plain `forge deploy` / `forge install` with no sharing step
  ([tutorial](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/)).
  The earlier "sharing gates the toggle" conclusion was wrong. It came from a missed control,
  not from the platform. So docs and observation agree here.

**Sharing, per the docs**
([Distribute your apps](https://developer.atlassian.com/platform/forge/distribute-your-apps/)):

- Three distribution statuses:
  - **Not sharing**: contributors only, via the CLI.
  - **Sharing within organization**: anyone with the installation link who belongs to an
    organization of the app owner.
  - **Sharing**: anyone with the link.
- Enabling sharing generates an install link. It is a way "to test your apps before listing them
  on the Atlassian Marketplace", so it is **not** a Marketplace listing.
- Reversible: "You can stop sharing your app at any time". Only "Generate new link" can't be
  undone.
- The documented steps start with "deploy your app to the production environment".
- Runs on Atlassian criteria are manifest-only (egress, remotes, Connect, providers, dynamic web
  triggers, storage). Distribution status is not one of them
  ([Runs on Atlassian apps](https://developer.atlassian.com/platform/forge/runs-on-atlassian-apps/)).

**Result. DEFERRED to Step 5** (not blocked). The consent screen offered no site because the
**Enable tools** toggle (Connected apps → Details → Tools) was off. Sharing is not required to
reach it. Judging needs a production deploy and a sharing link anyway, so the client test is
done there. `rovo:mcp` itself deploys and stays eligible (v5.0.0, v5.1.0).

**Decision.**

- Keep `rovo:mcp` in the manifest, unless the graph blocker below turns out to be caused by it.
- At Step 5: deploy to **production**, set distribution to **Sharing within organization**, turn on both read-only tools, `get_backup_for_item` and `simulate_absence` (Step 4 Part E; decided 9 Dec), in admin → Connected apps → Tools, then run the Claude Code MCP test. End check: the tool is callable on PAY-1 and the asUser identity is recorded.

**Fallback if it fails or breaks eligibility.** Ship `rovo:mcp` only for Rovo Studio (no
external toggle), or move it to a separate version or environment, after asking.

---

## S10. Forge LLM

**Question.** Can Forge LLMs turn PAY-1 and its comments into a strict JSON brief whose
citations are real comment ids? At what latency, cost and consistency?

**Why it matters.** DRAFT: the "Decisions & why" brief.

**What was built.** "Run LLM test (S10)" → resolver `llmTest` → `src/spike/llm-test.ts`:

1. `list()` (models, status and pricing on our site).
2. REST issue fields, and comments from the Teamwork Graph (REST comments if the graph fails).
3. One `chat()` with `claude-sonnet-5-5` and the brief schema as a **forced tool call**
   (`tools` + `tool_choice`). The request schema has no `response_format`, so a forced tool call
   is the nearest thing to native schema support.
4. `validateBrief`: shape, no extra fields, and every `commentId` among PAY-1's comment ids.
   **One retry** with the errors, only if under 12 s (resolver limit 25 s).
5. It records ms, `usage`, `finish_reason` and cost from the live `pricing`, under `spike:llm:*`.

Unit tests: `tests/brief.test.ts`.

**Docs facts:**

| Topic        | What the docs say                                                                                                                                                                                                                                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manifest     | `modules.llm: - key, model: [claude]`. Adding it (or a new model family) is a **major version upgrade** needing admin approval. "The app retains its Runs on Atlassian eligibility after the module is added" ([SDK reference](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-reference/)). |
| Models       | Claude Haiku 4.5 / 5.5, Sonnet 4.6 / 5 / 5.5 (4.5 deprecated), Opus 4.6–5.5 ([models](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-models/)). Text only. The 5.x models reject `temperature`/`top_p`.                                                                                         |
| Pricing      | **No free allowance**; billed to the app developer. Sonnet 5.5: 20 credits per 1M tokens in and out = **$2 / $10 per 1M**. Haiku 5.5: **$0.50 / $2.50**. Opus 5.5: $4 / $20. Input credit $0.10, output credit $0.50 ([pricing](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/)).  |
| Limits       | Per install: **100 requests/min**, **500,000 tokens/min**, inference up to 5 min only from async events ([LLM limits](https://developer.atlassian.com/platform/forge/limits-llm/)). Context window: Sonnet 1M in / 128K out.                                                                                                 |
| Schema       | No `response_format`. Tools with `tool_choice` (`auto`, `none`, `required`, or a named function).                                                                                                                                                                                                                            |
| Usage        | `usage.input_tokens`, `output_tokens`, `total_tokens` per response.                                                                                                                                                                                                                                                          |
| Moderation   | Same checks as Atlassian first-party AI. High-risk messages are blocked.                                                                                                                                                                                                                                                     |
| Availability | No site, plan or region restriction found in the docs. `list()` on our site is the check.                                                                                                                                                                                                                                    |

**Evidence (2026-12-04, v5.0.0, `claude-sonnet-5-5`, 3 runs).**

- `list()` showed 10 active models (Haiku 4.5/5.5, Sonnet 4.6/5/5.5, Opus 4.6–5.5). Sonnet 5.5
  pricing from `list()` is 20 / 20 credits per 1M tokens, which matches the docs table.

| Run (UTC) | Valid on try 1 | ms    | Tokens in / out | Cost (USD) | Comments from       |
| --------- | -------------- | ----- | --------------- | ---------- | ------------------- |
| 10:36:35  | yes            | 3,531 | 877 / 434       | 0.006094   | REST (graph failed) |
| 10:37:04  | yes            | 3,145 | 877 / 436       | 0.006114   | Teamwork Graph      |
| 10:37:26  | yes            | 3,285 | 877 / 415       | 0.005904   | REST (graph failed) |

- **Variance:**
  - latency 3.1–3.5 s (mean 3.3 s);
  - output 415–436 tokens; input constant;
  - cost $0.0059–0.0061 (mean **$0.0060** per brief).
- All 3 cited the same single decision, comment **84902** ("soft declines only; hard declines
  are never retried"), a real PAY-1 comment, so 3/3 citations were valid.
- All 3 raised the same 3 open questions: the retry cap on the linked "Retry backoff design" page,
  whether the staging number arrives in time for Finance, and classifier scope and dates.
- Wording varied slightly; the substance was stable. No retries were needed.
- The graph comment ids matched REST (`graphIdsMatchRest: true`). Example raw id:
  `ari:cloud:jira:…:issue-comment/66403/84904`, so `ariTail` gives the Jira comment id.
- **How $ is derived.** Tokens ÷ 1M × the model's credits per 1M (from `list()`) gives credits.
  Then $0.10 per input credit and $0.50 per output credit
  ([Forge LLMs pricing](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/),
  "Credit billing rates"). For run 1: 877 × 20 / 1M = 0.01754 input credits → $0.001754;
  434 × 20 / 1M = 0.00868 output credits → $0.00434; total $0.006094. These are computed from the
  documented rates, not read from a bill.
- **Schema.** The forced tool call (`tool_choice` → `submit_brief`) gave valid arguments on the
  first try 3/3. There is no native `response_format`, so validate-and-retry stays as the guard.

**Result: PASS.**

**Retest (11:51:46Z, v5.1.0): PASS.**

- 3,250 ms; 938 tokens in, 460 out.
- 0.01876 input credits + 0.0092 output credits = **$0.006476**, with the pricing source cited.
- Neutral third person. It cited 1 decision (84902) and raised 4 open questions.
- It now says the design page "is not in the input".
- All 3 graph comment requests failed ("not permitted to query this organization"), so the
  comments came from REST. The fallback reason is now logged (see the blocker below).

**Follow-ups:**

1. **Comments source flipped between runs.** The graph comments call failed in runs 1 and 3 and
   the reason wasn't logged; that was a D3 gap. The run output now carries every graph request
   with its error (`input.graph`) and a `fallbackReason`. It is likely the same intermittent
   "not permitted to query this organization" error as S7; the retest will show.
2. Cost derivation and citation are now in the output (`pricing.source`, per-attempt credits).
3. Run 1's summary said "which I haven't seen". The prompt now requires **neutral third person**
   and says to state missing material as "not included in the input".
4. **Briefs only see comments.** The model correctly flagged the linked "Retry backoff design"
   page as missing. Step 3's retrieval must add linked Confluence pages (curated
   `confluencePage*` queries plus page text), with their own citation ids.

**Decision.** _D8, with the close-out._

**Fallback if it fails.** The Rovo agent writes the brief in chat from the action's data; the
app stores it only after the user confirms.

---

## Blocker diagnosis log: Teamwork Graph after v5.0.0

**Observed.**

- **Before:** on v3.2.0 / v4.x (3 Dec), the Northwind check scored 17/17 and the S1 scan made
  151 requests with 0 errors.
- **After the v5.0.0 major upgrade** (new scopes `read:jira-work`, `read:jira-user`; Rovo agent,
  actions, `rovo:mcp`, `app.rovo`, `llm`), every `requestTeamworkGraph` call fails with
  `User is not permitted to query this organization`:
  - from resolvers: the Northwind check at 11:52:21Z scored 0/17, and the S10 retest failed;
  - from Rovo actions: S7 run 2.
- **Timeline:** at 10:36–10:37Z it was intermittent (S10 run 2 read comments from the graph; runs
  1 and 3 didn't). From 11:50Z it fails on every call.
- **What still works:** asUser REST works with the new scopes, so the user's consent to v5 is in
  place. Admin → Connected apps → understudy → Authorization still lists all 10 "Read … via
  Teamwork Graph" permissions.

**What the docs say.**

- A missing or disabled Teamwork Graph scope gives **empty results, not an error**
  ([troubleshooting](https://developer.atlassian.com/platform/forge/call-the-teamwork-graph-api/)).
- Admins can toggle each graph scope per installation in Connected apps, and toggled-off scopes
  are "blocked server-side" ([scopes](https://developer.atlassian.com/platform/teamwork-graph/scopes/#admin-scope-restrictions)).
- Installing apps with Teamwork Graph scopes needs **organization admin** permissions, because
  of the org-wide access ([limitations](https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations/)).
- No page documents this error message, or any interaction with `rovo:mcp`, `app.rovo` or Jira
  platform scopes.

**Read-only checks (2026-12-04).**

- **Same query as the user, no app involved** (same-origin fetch to `/gateway/api/graphql/twg`):
  - **works** with header `X-Query-Context: ari:cloud:jira::site/<cloudId>` and a named
    operation: PAY-1 comments 84904, 84903, 84902;
  - **without** that header, it fails with "Query context must not be null…" plus the same
    `cypherQueryV2` null error the app gets.
  - So the user's access (C) and a platform incident (D) are ruled out. status.atlassian.com
    reports all systems operational.
- **Connected apps → understudy:**
  - v5.1.0, "Up to date", Development.
  - All 10 "Read … via Teamwork Graph" switches **on**, with no pending or review banner.
  - id.atlassian.com → Connected apps has no per-user entry for understudy. One "Atlassian
    third-party account access" entry was connected at 10:35Z, about when failures began;
    possibly the S9 Claude Code OAuth attempt.
- **The client.** `@forge/api` 8.5.1 (unchanged since v4; the lockfile diff only adds
  `@forge/llm`) sets `X-Query-Context` from the runtime's `contextAri`, and **only if it has
  one** (`wrapRequestTeamworkGraph`). It sends no `operationName` unless one is passed.
  `contextAri` comes from the platform per invocation, not from our code.

**Leading hypothesis.** Since v5.0.0 the runtime `contextAri` is missing or is not a Jira site
ARI, so the graph receives no usable query context. That would explain why the app's error
matches the browser's no-context error. v5 added the Rovo modules, and the action context now
carries `workspaceId` and `installation`.

**Test and candidate fix (v5.2.0, code only).** Every graph call now goes through
`twgRequest`, which sends `X-Query-Context: ari:cloud:jira::site/<cloudId>` and the
`operationName` explicitly. The new "Graph query-context probe (blocker)" button records the
runtime `contextAri` and runs the proven PAY-1 query three ways in one invocation: SDK default,
SDK default plus `operationName`, and explicit.

- If only the explicit mode works, the hypothesis holds and the fix stands.
- If all three fail, the cause is the app's grant (A) or the Rovo modules (B), and the next
  steps are an admin toggle off/on, then the `diag/no-rovo-mcp` branch.

**Probe result (v5.2.0, 12:05:37Z): hypothesis refuted.**

- The runtime `contextAri`, the install context and the explicit value are all the same:
  `ari:cloud:jira::site/<cloudId>`.
- All three modes returned HTTP 200 with 0 rows and "User is not permitted to query this
  organization" (316 ms, 140 ms, 120 ms).
- So the query context is correct. The cause is the app's grant (A) or the Rovo modules (B).
- The explicit-context helper stays: it is harmless and makes each request explicit.

**Next:**

- ⑤: an admin toggles "Read work item comments via Teamwork Graph" off and on.
- ⑥ if that fails: deploy `diag/no-rovo-mcp` (without `rovo:mcp` and `app.rovo`; minor version).

**⑤ result (12:07–12:12Z): not fixed; the failure is intermittent.**

- "Read work item comments via Teamwork Graph" was turned off at 12:07Z, and on 60 s later.
- Probe at 12:10:01Z: all 3 modes ok, 3 rows each (780 / 406 / 275 ms).
- Northwind check PAY at 12:10:22Z: **2/17**. Only `confluencePageOwners` and PAY-1's goals
  passed. "Comments on PAY-1" got 0 rows and "not permitted", seconds after the probe read 3 rows
  with the same query.
- Northwind check PAY at 12:12:44Z: **1/17**.
- So since v5.0.0, the app's graph permission check fails on 90%+ of requests, at random per
  request. Grants are on and the query context is correct; the user's own queries always work.
- Remaining suspect: B (`rovo:mcp` / `app.rovo`). Test ⑥ next.
- From v5.3.0, every failed graph call logs its support ids (id-like `extensions` fields and
  gateway trace headers) in the error text and the probe output, for an Atlassian report.

**⑥ result (v5.3.0 = `diag/no-rovo-mcp`, without `rovo:mcp` and `app.rovo`; eligible).**
Still intermittent, so B is ruled out:

- Probes: 12:22:09Z 3/3 ok; 12:22:21Z 2/3; 12:22:30Z 1/3.
- Northwind check PAY at 12:22:52Z: 3/17.
- Failing request: `request_id` 5b73cc09-0c81-43f7-a7a4-76d886fc4d4c, `atl-traceid`
  6f992ceae29641a08ca01694e56a8665 (v5.3.0, 2026-12-04 ~12:22Z).
- Succeeding request, same query, same minute: `request_id` 864c10a9-e044-4016-971d-2738913262e0.
- `main` (with `rovo:mcp`) was redeployed afterwards. The diagnostic branch was deleted.

## Open issue: intermittent "not permitted to query this organization"

**Recurred 2026-12-08 and cleared the same day.** Back by 16:01:19Z (probe 3/3, Northwind
check 18/18). The first recurrence that morning had a new message. On v5.7.0 every graph call failed with
"Permission checks are temporarily unavailable. Please retry after a short delay."
(`cypherQueryV2`). Probes at 11:06:56Z and 11:13:43Z: 0/3. Request ids
f5084a11-76f2-4c07-b939-76b56a948ba0 and eea2e622c7c44a37853a9f167778f4c2. The app now
retries transient failures and keeps the last good scan when a scan is degraded
([step3-live.md](step3-live.md)). S7's graph part passed once the graph was back (run 2).

**Earlier status: resolved 2026-12-07, cause unknown, Atlassian-side.** We changed nothing. On v5.5.0
the recheck passed:

- probe at 08:22:45Z: 3/3 ok;
- Northwind check on the global spike page at 08:23:09Z: 18 PASS, 0 FAIL (PAY and NWPLAT).

The live PAY scan that followed took 77% of its signals from the graph. The rest were the REST
fields the graph doesn't have, and no graph call fell back ([parity](parity.md)). The report
([draft post](atlassian-report-twg.md)) and the notes below are kept for reference. If the
errors come back, the scan already survives them: each failed call falls back and is logged
with its request ids (D3).

The original record follows.

- **Symptom.** Since the v5.0.0 major upgrade (2026-12-04 ~10:35Z), most of the app's
  `requestTeamworkGraph` calls (as the user) fail with `User is not permitted to query this
organization; The field at path '/graphStore/cypherQueryV2' was declared as a non null type…`.
  It happens at random per request, about 70–95% of the time, in resolvers and Rovo actions
  alike. The Northwind check, which scored 17/17 on v3.2.0 / v4.x, now scores 0–3/17.
- **Ruled out:**
  - **Query shape:** the same curated query sometimes succeeds, seconds apart.
  - **Query context:** the runtime `contextAri`, the install context and the explicit header
    are the same Jira site ARI, and all three modes fail alike.
  - **The user's access:** the same query works every time as the user in the browser.
  - **A platform incident:** the status page reports all systems operational.
  - **Admin grants:** all 10 graph permissions are on and nothing is pending; toggling one off
    and on did not help.
  - **`rovo:mcp` / `app.rovo`:** removing both (v5.3.0) did not help.
  - **The client:** `@forge/api` is unchanged (8.5.1).
- **Not yet ruled out:** the `llm` module, the `read:jira-work` / `read:jira-user` scopes, or
  how the v5 major upgrade recorded the installation's org-level grant.
- **Support ids:**
  - Failing request: `request_id` 5b73cc09-0c81-43f7-a7a4-76d886fc4d4c, `atl-traceid`
    6f992ceae29641a08ca01694e56a8665 (v5.3.0, 2026-12-04 ~12:22Z).
  - Succeeding request, same query, same minute: `request_id` 864c10a9-e044-4016-971d-2738913262e0.

## Summary

Runs on Atlassian: **every deployed version eligible**: v4.0.0 and v4.1.0 (2026-12-03), and
v5.0.0, v5.1.0, v5.2.0 and v5.3.0 (2026-12-04). v5.0.0 is the first with the Rovo agent,
actions, `rovo:mcp` and the `llm` module.

| Spike | Verb            | Result                                                                                                                                                                                                               | Decision                                                                               |
| ----- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| S1    | FIND            | PARTIAL: Northwind 5.0 s / 151 requests in one call; 10× ≈ 51 s, does not fit                                                                                                                                        | Chunked user-driven scan, ≤ 90 requests per call (D1)                                  |
| S2    | FIND            | FAIL (asUser: 401 AUTH_TYPE_UNAVAILABLE, no principal); asApp REST ok                                                                                                                                                | No graph calls in consumers (D1)                                                       |
| S3    | FIND            | PASS: fired every 5 min; asApp ok; asUser 401 AUTH_TYPE_UNAVAILABLE                                                                                                                                                  | Weekly REST-only refresh (D1); interval now `week`                                     |
| S4    | FIND/PICK/DRAFT | PASS: KVS and SQL 15–52 ms at up to 83 KB                                                                                                                                                                            | SQL for records, KVS for settings/pointers (D5)                                        |
| S5    | all             | PASS: 40/40 keystrokes, median 464 ms invoke, no CSP errors                                                                                                                                                          | Custom UI for all product screens (D6)                                                 |
| S6    | FIND            | PARTIAL: upgraded event live; installed docs-only; no principal                                                                                                                                                      | Sample mode via install trigger → queue → storage (D7)                                 |
| S7    | PICK            | **PASS.** Identity: the action runs as the invoker; asUser REST ok; the agent always calls the action. Graph access, retested 2026-12-08 on v5.8.0: `graph: ok`, 3 comments, 263 ms ([step3-live.md](step3-live.md)) | Rovo agent = chat PICK surface; actions may read the graph as the user (D1 rev. 3, D8) |
| S8    | DRAFT           | PASS: CREATE verb → "Please review" card; 2 confirms → 1 row; decline → no call                                                                                                                                      | One write = Rovo CREATE action + PK idempotency key (D5)                               |
| S9    | PICK/DRAFT      | DEFERRED to Step 5. The consent screen needs the admin toggle (Connected apps → understudy → Details → Tools); `rovo:mcp` is eligible                                                                                | Step 5: production deploy, "Sharing within organization", Tools on, Claude Code test   |
| S10   | DRAFT           | PASS: 4/4 valid on the first try, citations valid, 3.1–3.5 s, $0.0059–0.0065 per brief                                                                                                                               | Forge LLM writes in-app briefs (D8)                                                    |
