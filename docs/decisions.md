# Decisions

Short records of decisions that shape the design. Newest last.

## D1 — The Teamwork Graph scan runs as the user; the scheduled job only refreshes REST data

**Date:** 2026-12-02 · **Status:** accepted, **revised 2026-12-03** (Step 1C evidence, see
"Revision" at the end of this entry)

**Context.** The Teamwork Graph API can only be called on behalf of the current user: "Calls
always run as the current user; Forge apps can't call the Teamwork Graph API as the app"
([requestTeamworkGraph](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestTeamworkGraph/)).
`asUser()` needs a user in context, so it is not available in `scheduledTrigger` or `webtrigger`
functions (Forge backend guide, "asApp versus asUser"). A nightly scheduled scan therefore cannot
read the graph.

**Decision.**

- The full graph scan runs **as the user** and is started by a user action: opening the
  Resilience page, pressing **Rescan**, or a Rovo agent / MCP action. Results are cached.
- The weekly `scheduledTrigger` refreshes only what the Jira and Confluence REST APIs can read
  **as the app**. Graph-derived scores are then labelled **"stale since <date>"** until the next
  user-triggered scan.

**Options considered.**

| Option                                                       | Outcome                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scheduled scan calling the graph `asUser()`                  | Not possible: no user in context.                                                                                                                                                                                                                                                                                                                                                                           |
| Offline user impersonation                                   | Rejected. The documented flow exchanges an app system token on a **Forge Remote** (off-platform backend) ([docs](https://developer.atlassian.com/platform/forge/remote/calling-product-apis/)). That adds infrastructure and conflicts with the Teamwork Graph "Runs on Atlassian" recommendation ([limitations](https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations/)). |
| User-triggered scan + cache, scheduled REST refresh (chosen) | Works within Forge limits, and every scan respects the viewer's permissions.                                                                                                                                                                                                                                                                                                                                |

**Consequences.**

- Each scan only sees what the triggering user can see. This is good for privacy. It also means
  a cached result must never be shown to a viewer who could not see the underlying items. Key
  the cache by viewer, or filter cached items by the viewer's access, when the cache is built
  (Step 2).
- Resolver invocations are limited to 25 s
  ([invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/)), so a
  large scan has to be split. Whether an async-event consumer pushed from a user invocation can
  still call `asUser()` is **not confirmed by the docs**; test it in Step 2 before relying on it.
- Caching needs Forge storage (`storage:app` scope), to be added when the cache is built.

**Revision (2026-12-03, Step 1C; evidence in [spike-1c.md](spike-1c.md) S1, S2).**

- **Graph calls run only in user-invoked resolver calls** (or, if Step 2 adopts it, the
  frontend bridge; see below). S2 proved an async consumer pushed from a user's resolver has
  **no principal** and `asUser()` fails with `401 AUTH_TYPE_UNAVAILABLE`. Consumers and
  scheduled functions do REST (`asApp`) and storage work only. S3 confirmed the same for the
  scheduled trigger: asApp REST ok, asUser `401 AUTH_TYPE_UNAVAILABLE`.
- **The scan is chunked and driven by the Custom UI.** S1: Northwind fits one call (5.0 s,
  151 requests), but a 10× team needs ~1,533 requests ≈ 51 s, about 2× the 25 s resolver
  limit.
  - Phase 1, one call: teams → members, linked spaces, work items, people (~10–30 requests).
  - Phase 2, batches: per-item queries (comments, goals) and per-user and per-page queries,
    each a separate `asUser` resolver call. **Batch limit: ≤ 90 requests and ≤ 12.5 s
    (2× margin) per call**, whichever comes first. The UI shows progress and can resume.
  - The 90-request cap follows the documented egress text ("a function without a timeout
    declared is limited to 100 requests"). S1 made 151 graph requests in one call without
    being throttled, so the cap may not apply to graph calls. We stay under it anyway, so
    both readings are safe.
- **Incremental rescan is first-class in Step 2.** Phase 2 is ~70% of the requests. A rescan
  re-fetches per-item data only for items whose Jira `updated` is newer than the cached scan.
  The `updated` filter comes from a JQL REST search, logged and counted as a REST fallback
  under D3.
- **Alternative to measure in Step 2, not adopted:** `requestTeamworkGraph` from
  `@forge/bridge` lets the frontend call the graph as the current user with no resolver
  limit ([docs](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestTeamworkGraph/)).
  It is Preview, and the results would have to be posted back through `invoke` (500 KB
  request limit) to be cached. Step 2 compares it with resolver batches on the same scan.
- Offline user impersonation stays rejected (see the options above).

**Revision 2 (2026-12-04, Step 1C-ii; [spike-1c.md](spike-1c.md) S7).**

- **Rovo actions count as user invocations.** The action runs as the invoking user: asUser
  `/myself` equals `payload.context.accountId`. The function's second argument has no
  `accountId`, despite the docs. asUser REST works in actions.
- Graph reads from actions are **not yet proven**. An app-wide, intermittent graph failure began
  with v5.0.0 (open issue in spike-1c.md). The decision stands: graph first, logged REST
  fallback. We recheck before Step 2.

**Revision 3 (2026-12-08, Step 3; [step3-live.md](step3-live.md) run 2).**

- **Rovo actions can read the Teamwork Graph as the user: proven.** On v5.8.0,
  `get_backup_for_item` ran a curated query as the invoker: `{graph: ok, comments: 3,
requestIds: [], ms: 263}`. S7 now passes in full. Rovo actions and resolvers are both valid
  graph callers; consumers and scheduled triggers still are not.
- **The graph can be briefly unavailable or rate-limited.** Seen live on 8 Dec: "Permission
  checks are temporarily unavailable" and "Rate limit exceeded". Calls are retried (rate
  limits: Retry-After, else 2 s, 5 s, 10 s with jitter; pacing between calls), within the D1
  budget: a wait that doesn't fit ends a phase-2 batch and the rest runs in the next one. A
  scan that still lost graph data is degraded and never replaces the last good scan.

**Note (Step 5, 9 Dec): rate limits end a batch, they don't fail the scan.** A batch that
fetched nothing because the server asked us to wait (graph 429 that didn't fit the batch, or
a Jira REST 429) is not counted as "fetched nothing". The batch reports the wait; the UI
pauses that long (1–60 s, shown as "Atlassian is rate-limiting us, resuming in N s…") and
calls the next batch. After 10 minutes of waiting with no progress, the scan stops in plain
words and the last good scan stays. A 429 before discovery finishes is reported the same
way and retried by the UI.

## D2 — Curated Teamwork Graph queries only

**Date:** 2026-12-02 · **Status:** accepted

Use only curated queries
([docs](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/)). Raw
`cypherQuery` is unavailable to new apps. Persisted Cypher needs a registration endpoint that
developers report returning 502. Anything curated queries can't answer comes from Jira or
Confluence REST, or from the sample snapshot. See
[spike-teamwork-graph.md](spike-teamwork-graph.md) for which queries work.

## D3 — Graph first; every REST fallback is logged and counted

**Date:** 2026-12-03 · **Status:** accepted

The Teamwork Graph (curated queries, as the user) is the primary source for every signal the
README or submission attributes to it. A Jira/Confluence REST call happens only when:

- a curated query is missing for that signal,
- a curated query fails, or
- a curated query is known to be incomplete.

The documented cases are in [spike-teamwork-graph.md](spike-teamwork-graph.md).

**Consequences.**

- Each signal the engine stores carries its source: `teamwork-graph`, `rest` or `fixture`.
- Every REST use is logged with its reason and one of two kinds. A **supplement** is a field or
  query the graph does not have (today: work item parent, priority, links, updated and
  creator; page comments). A **fallback** is a graph call that failed. The page shows both, and
  counts only the second as fallbacks (7 Dec, after live run 2). Signal counts per source are
  unchanged by the split.
- **Consent edges (added 7 Dec, D10)** carry the source `consent`: they are the app's own
  records of a pledged or trained backup, not graph or REST signals. They are counted on their
  own line and left out of the graph share, so the share still means graph against REST.
- Each scan reports the share of signals that came from the graph. The submission quotes that
  number, not a claim.
- Space roles, permissions, followers and watchers are never signals from any source (rule R8 in
  [northwind.md](northwind.md)).

## D5 — Forge SQL for records, KVS for settings and pointers

**Date:** 2026-12-03 · **Status:** accepted · **Evidence:** [spike-1c.md](spike-1c.md) S4

**Context.** S4 wrote and read the same payload (up to 83 KB) in both stores. Latencies were
similar: KVS 35–52 ms writes and 35–44 ms reads; SQL 22–35 ms writes and 15–22 ms reads. SQL
also ran a filtered aggregate. A real cached scan at 10× is estimated at ~250 KB (S1: 253 rows
for Northwind, ~100 bytes per row). That is above the 240 KiB KVS value limit
([KVS limits](https://developer.atlassian.com/platform/forge/limits-kvs-ce/)), so one snapshot
value would not scale.

**Decision.**

| Data                                   | Store | Why                                                                                                  |
| -------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------- |
| Scan results (one row per item/signal) | SQL   | Filter and aggregate per item; no 240 KiB value limit; 6 MiB per row                                 |
| Consent records, pledges               | SQL   | Query by item, person, status                                                                        |
| Handover plans                         | SQL   | Structured, queried by item and backup                                                               |
| `create_handover_plan` idempotency     | SQL   | The key `(issueKey, backupAccountId, date)` is the table's **PRIMARY KEY**; a duplicate insert fails |
| Settings, sample-mode flag             | KVS   | Small, read by key                                                                                   |
| Current-scan pointer, scan progress    | KVS   | Small, read by key, updated per batch                                                                |

- **Idempotency (revised after S8): decided by row existence, never by error text.** A
  duplicate insert fails with `SQL_EXECUTION_ERROR` and "Unknown SQL execution error", and
  there is no duplicate-key code. So: `SELECT` by key → if present, "already done" → else
  `INSERT`. An insert error counts as done only if the row exists afterwards (a concurrent
  insert won). Otherwise it is a failure (`planStatus`, unit-tested). Never `REPLACE`, which
  would overwrite. We use `PRIMARY KEY` rather than a secondary `UNIQUE`
  index because S4 exercised `PRIMARY KEY` and the docs don't mention `UNIQUE` either way
  ([SQL](https://developer.atlassian.com/platform/forge/storage-reference/sql/)).
- Limits we design for
  ([SQL limits](https://developer.atlassian.com/platform/forge/limits-sql/)):
  - Storage: 128 MiB per development install, 1 GiB in production.
  - Per query: 1 MiB request, 4 MiB response.
  - Timeouts: SELECT 5 s, DML 10 s. Throughput: 150 DML RPS.
  - Schema: no foreign keys; one statement per query.
- Migrations run from an async consumer with retries, as the docs recommend: the D7 setup
  consumer. **Once per schema version** (S8: 1,079 ms cold, 246 ms warm when run on every call),
  guarded by a KVS schema-version flag. Code paths call a cheap `ensureSchema()` check (memory,
  then one KVS read) only as a fallback.
- Eligibility caveat: Runs on Atlassian checks may be inaccurate for apps that adopted Forge
  SQL during EAP/Preview until they redeploy. We adopted it at GA; the `forge eligibility` row
  for this deploy confirms.

## D6 — Custom UI + Atlaskit for every product screen

**Date:** 2026-12-03 · **Status:** accepted · **Evidence:** [spike-1c.md](spike-1c.md) S5

**Decision.** All product screens are Custom UI (React + Atlaskit + design tokens, themed with
`view.theme.enable()`). The reason: the Atlaskit Textfield kept all 40 of 40 fast keystrokes,
where UI Kit dropped some in Step 1A. The absence simulator, consent notes and lead approval
all need free-text input.

**Consequences.**

- **One `jira:projectPage` per app** (enforced by `forge lint`, not stated in the docs). The
  Resilience page, absence simulator and settings are routes or subpages (`pages`/`sections`,
  Custom UI only) of that one module, using `view.createHistory()`.
- The `jira:globalPage` "Understudy (Custom UI spike)" is spike-only. Remove it before the
  submission build.
- The manifest keeps `permissions.content.styles: unsafe-inline` for Atlaskit's style tags. It
  is not egress, so eligibility is unaffected.
- A warm `invoke` costs ~0.5 s (median 464 ms; 1.7 s cold), so each view loads its data in one
  call.
- Bundle: 206 kB gzip main chunk. Acceptable; revisit with code-splitting in Step 4.
- **Revision (2026-12-04, S7/S8):** the Custom UI is the main surface. The Rovo agent is the
  chat surface (D8). Lead approval works in both: the Custom UI button, or the Rovo
  `actionVerb: CREATE` action, which Rovo makes the user confirm first.

## D7 — Sample mode: install trigger → queue → storage, no graph calls

**Date:** 2026-12-03 · **Status:** accepted · **Evidence:** [spike-1c.md](spike-1c.md) S2, S6

**Context.** Lifecycle events carry no user principal (S6: `hasPrincipal: false`), so nothing
at install can call the Teamwork Graph. Writing to Forge storage needs no user and no product
API. Forge SQL tables exist only after migrations run, and the docs recommend running
migrations from a consumer ([SQL](https://developer.atlassian.com/platform/forge/storage-reference/sql/)).
`avi:forge:installed:app` is docs-only for now; `avi:forge:upgraded:app` was observed live but
fires only on major upgrades
([life cycle events](https://developer.atlassian.com/platform/forge/events-reference/life-cycle/)).

**Decision.**

1. A trigger on `avi:forge:installed:app` pushes one event to a setup queue. It does no other
   work, so it stays far inside its time limit.
2. The setup consumer runs the SQL migrations (retrying), then writes the bundled Northwind
   fixture to the scan tables, marked `source: fixture` (D3). It sets the KVS flag
   `sampleMode = true`.
3. **Fallback:** the Resilience page runs the same setup on first open if the flag is missing.
   This covers installs that predate the trigger (such as our dev site, which never gets a
   new installed event) and a lost event.
4. The UI shows **"Sample data"** while `sampleMode` is true. The first real user-triggered
   scan replaces the fixture rows and clears the flag. A "Use sample data" toggle stays
   available for demos.

No step uses `asApp`: storage writes need no identity, and sample mode reads no Jira REST.

**Revision (2026-12-04, Step 1C-ii).** The spike's lifecycle trigger now also brings the SQL
schema up to date on install and upgrade, and records `schema.ok`/`ms`. That confirms the setup
path can own migrations. `avi:forge:upgraded:app` fires on major upgrades only, so minor
deploys rely on the lazy schema-version check (D5).

## D8 — Briefs with Forge LLM in the app; Rovo agent for chat

**Date:** 2026-12-04 · **Status:** accepted · **Evidence:** [spike-1c.md](spike-1c.md) S7,
S8, S10

**Context.** S10 ran the handover brief 4 times with `claude-sonnet-5-5` through Forge LLMs:

- Valid JSON on the first try every time, enforced by a forced tool call. There is no
  `response_format` in the API.
- Every citation was a real PAY-1 comment id.
- 3.1–3.5 s per brief; 877–938 tokens in, 415–460 out.
- **$0.0059–0.0065 per brief**: tokens × credits per 1M from `list()` (20 / 20), × $0.10 per
  input credit and $0.50 per output credit
  ([pricing](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/)).
  There is no free allowance, and the app developer pays.

S7/S8 showed the Rovo agent only answers through our actions, and that Rovo asks the user to
confirm a CREATE action before running it.

**Decision.**

- **Handover briefs (DRAFT) are generated in the app with Forge LLM.** The model is told to use
  only the retrieved material and must return a strict schema via a forced tool call. Then we
  validate the citations, retry once with the errors, store the brief, and show "Decisions &
  why" with links.
  - Default model: `claude-sonnet-5-5`. `claude-haiku-5-5` is a quarter of the price, to be
    evaluated in Step 3.
  - Pick models from `list()` with status `active`, never hard-coded alone.
- **The Rovo agent is the chat surface for PICK and DRAFT.** "Who else knows X?" calls
  `get_backup_for_item`. "Create a handover plan" calls the CREATE action, which Rovo confirms
  first. The agent never writes the brief itself, so briefs stay validated and cited.
- **`rovo:mcp`** exposes the read-only tool to external clients. Tested in Step 5 (S9).

**Cost estimate (6-person team, ~10 briefs a week).**

| Assumption                                                 | Per brief | Per month (~43 briefs) |
| ---------------------------------------------------------- | --------- | ---------------------- |
| Measured: one item and its comments (~0.9K in / 0.45K out) | $0.006    | **$0.26**              |
| Step 3 estimate: plus linked pages (~10K in / 0.6K out)    | ~$0.026   | **~$1.10**             |
| Same with `claude-haiku-5-5` (5 / 5 credits per 1M)        | ~$0.007   | ~$0.28                 |

Limits are far away: 100 requests and 500,000 tokens per minute per installation
([LLM limits](https://developer.atlassian.com/platform/forge/limits-llm/)). The cost of Rovo
agent conversations is not covered by the Forge LLM pricing pages, and Step 1 did not
measure it.

**Consequences.**

- Retrieval must add linked Confluence pages. S10's model correctly flagged the linked design
  page as missing. Each page chunk gets its own citation id.
- The prompt requires neutral third person and states missing material as "not included in
  the input".
- Each brief records its model, tokens, credits, cost and validation result, for the
  evaluation table (quality bar item 3).

## D9 — FIND: engine definitions, scan storage and adapters (Step 2)

**Date:** 2026-12-07 · **Status:** accepted 2026-12-07, with the edits below · **Evidence:**
[evaluation.md](evaluation.md), `tests/adapters-contract.test.ts`, `tests/scan-job.test.ts`

Step 2 had to pin down choices that the plan left open. None of them changes D1–D8. Each one is
listed so it can be reviewed.

**Engine** (`src/engine/settings.ts` holds every number):

| Choice                  | Definition                                                                                                                                                                                        | Why                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ranked units            | Epics (children folded in), pages, **and work items with no epic** (`rankStandaloneItems: true`). R6/R7 count epics and pages only (`busFactorStandaloneItems: false`).                           | A lone task with a due date and one knower is fragile work (review, 7 Dec). R6/R7 follow docs/northwind.md; with standalone items, Payments' R7 would drop from 3 to 2. |
| Goals                   | Context for importance, not ranked                                                                                                                                                                | A goal is owned, not "known"; its epics carry the risk                                                                                                                  |
| Broadcaster             | Comments on ≥ 50% of the team's live units and ≥ 80% of their edges there are comments → never a knower; named as such in reasons                                                                 | Lena in Northwind; deterministic and explainable                                                                                                                        |
| Knower                  | `s ≥ 0.2`, at least one non-comment edge, not a broadcaster (R2)                                                                                                                                  | Comment-only people never count as knowers                                                                                                                              |
| Reporter                | Its own edge type (0.2), from the graph's `reporter`                                                                                                                                              | The plan lists it; Jira sets it to the creator, so it adds little weight                                                                                                |
| Importance              | `0.35·goal + 0.30·due + 0.10·priority + 0.15·scope + 0.10·blocking`. Due is 1 within 14 days or overdue, falling to 0 at 42; priority unknown = 0.5; scope = open children / 5 (capped at 1)      | Goal and due date decide whether a release slips (northwind.md)                                                                                                         |
| Pages                   | Inherit 0.9 × the I of the item they document, when that is higher                                                                                                                                | A design doc matters as much as its epic                                                                                                                                |
| Critical (R6)           | Live, and goal-linked or due ≤ 14 days or overdue. Exact search over groups of 1–4 people; every minimal group listed                                                                             | northwind.md's definition                                                                                                                                               |
| Classic (R7)            | Greedy. Unit weight is 1 + goal + dueSoon; stop when more than 50% of the weight is orphaned                                                                                                      | northwind.md's definition                                                                                                                                               |
| People in scope (R6/R7) | Units: the team's own items. Coverage: a knower counts wherever they sit, if they are a human member of a team linked to the team's spaces. Removed in absence maths: the team's own members only | Confirmed in review; unit-tested. Humans in no linked team are excluded, which keeps the provisioning bot's 151 users out                                               |
| Labels                  | high when F ≥ 0.25, medium when F ≥ 0.06                                                                                                                                                          | Matches the ground-truth labels (19/19)                                                                                                                                 |
| Ties                    | F, then I, then K, then title, then id                                                                                                                                                            | Deterministic                                                                                                                                                           |
| Stale                   | 7 days after the scan                                                                                                                                                                             | The D1 REST refresh that marks staleness on change is not built yet                                                                                                     |

**R2 in the ground truth (fixed in review).** The ground truth had counted comment-only touches
as knowers. Its generator now applies R2 too. So Ali is no longer a fraud-rules knower, and
absence B now stalls Fraud rules v2. Knower match must be exactly 1.0.

**Docs attached to their item (added 7 Dec, after live run 1).** A page that documents a live
ranked item of the team is not a row of its own. It is attached to that item's row, or to the
most important one if it documents several. The row's F is the higher of the item's own F and
its docs' F, and the reason names the doc and its knowers. Pages that document nothing keep their
own rows. The eval still scores and labels every page on its own. Cause and evidence:
[parity.md](parity.md).

**K counts knowledge edges only (decided 7 Dec).**

- Only owns, created, assigned, edited and reported edges carry weight. Comments weigh nothing:
  the reason names the people who only commented, as context, but comments never raise K or
  make a knower (R2).
- Why: live run 1 showed comments lifting PAY-1's K to 1.15, which made an "only Priya" item
  look shared.
- The comment weight (0.3), the comment cap (3) and broadcaster dampening (× 0.5) are removed,
  since nothing uses them any more. Broadcaster detection (R1) stays for the knower rule and
  the wording.
- The medium cut-off stays at 0.06, with no tuning to fit. The spec follows the rule instead:
  - Chargebacks is now medium (K 1.6, F 0.064; understudy Sam);
  - Fraud rules v2's reason now says K = 1, and it is medium for its low importance.
- Eval: every check is 1.0 again, including top-1 under live conditions.

**Adapters (D2, D3).**

- `JiraWorkItem` has no parent, priority, links, `updated` or creator field, so Jira REST
  search supplies them. That is logged as one fallback per space, with its count.
- No curated query lists a space's pages, so pages come from `atlassianUserWorkQuery` for each
  team member, filtered to the team's Confluence spaces. Their Jira links are parsed from the
  ADF body.
- No curated query returns Confluence comments, so page comments come from REST, which needs
  scopes we haven't declared (see "Open").
- Every failed graph call keeps its support ids and falls back as follows:
  - comments: Jira REST;
  - goals: none (no REST API); the item counts as not goal-linked and the log says so;
  - team lookup: a REST-only scan, whose team is approximated by the people creating or
    assigned live work, and is labelled "(approximated team)".

**Storage (D5).**

- KVS holds the scan state per viewer and project (pending ids, merged log, progress).
- SQL holds:
  - `scan_discovery`: phase 1;
  - `scan_rows`: one row per item, so an incremental rescan copies the unchanged ones;
  - `scan_reports`: the summary per viewer and project;
  - `scan_items`: one row per ranked item.
- All migrations go through one runner, `src/storage/migrations.ts`, shared with the spike.

**Incremental rescan (D1).** The scan refetches new ids and ids whose Jira `updated` (or page
`lastUpdatedAt`) is at or after the last scan, and reuses the rest. A new comment updates the
work item. A goal link or a page comment does not, so **Full rescan** is how to pick those up.

**Manifest.** The docs allow one `jira:globalPage` per app, and forge lint allows one
`jira:projectPage`. So the product page is the `jira:projectPage` (Custom UI, D6), and the UI Kit
spike moved to the `jira:globalPage`, replacing the S5 Custom UI spike. D6 had already marked
that spike for removal. No scope, egress or new module type was added.

**Not measured yet.** The comparison of `requestTeamworkGraph` from `@forge/bridge` with resolver
batches (D1) needs a working graph, so it waits for the recheck. We stay on resolver batches
until it is measured. Switching needs approval.

**Open.**

- **Confluence scopes are deferred to Step 4.** One major upgrade will add every Confluence REST
  scope at once: `read:page:confluence` for page content in briefs and the REST page fallback,
  and `read:comment:confluence` for page comments. DRAFT needs page content there anyway.
- The R3 overload cap is stored (default 15) and used in Step 3.

## D10 — PICK: understudy score, consent loop and the one write (Step 3)

**Date:** 2026-12-07 · **Status:** accepted 2026-12-08 · **Evidence:** [evaluation.md](evaluation.md)

**Candidates.**

- Humans in the team or a linked team: the R6/R7 pool. Bots and apps never count.
- Never a current knower of the item (**R9**, added to the seed on 7 Dec): its knowers already
  count as cover, and a backup is someone who doesn't know the item yet.
- Never someone who is out (an absence), and never comment-only (**R2**: at least one created,
  assigned, edited or owner edge on live work, in any team).
- At or over the overload cap (**R3**, default 15 open assigned items) is never picked. Such a
  person is listed as "over capacity" only if they would otherwise have made the top 3.
- A decline hides the candidate for that item for **30 days**.

**Score.**

`score(c) = closeness(c) + 0.25 · sameTeam(c) − 0.5 · min(1, open(c) / overloadCap)`

- `closeness(c)` is Personalized PageRank from the item, divided by the best candidate's, so it
  lies in [0, 1]. The graph has people and items:
  - person–item edges carry the Step 2 knowledge weights with recency decay (owner 1.0 …
    reporter 0.2; comments never count), plus consent edges (below);
  - item–item edges are parent–child, issue links and page → documented item, each weight 1.
  - Restart 0.15, 20 iterations, nodes in sorted order: the same snapshot always gives the same
    picks.
- `sameTeam`: the candidate shares a team with a covered knower.
- `open(c)`: open assigned work items, site-wide, from the Teamwork Graph
  (`atlassianUserAssignedJiraWorkItems`, D3). If that fails, it is counted in the scanned
  spaces, as a logged fallback.
- Why these constants: closeness ranges over [0, 1], so the same-team bonus is a quarter of
  that range. At the cap, the workload penalty takes away half of it; an empty plate takes away
  nothing. Northwind's overload case (Ledger reconciliation: Priya is closer to Ali but has 11
  open items against Sam's 7) is picked correctly by closeness alone. The penalty is the
  documented tie-breaker, not tuned to the data.
- **Goal links are left out of the walk.** With them in at weight 1, absence B (Priya and Sam
  out) picked Omar, the goal's owner, at 0.80 over Mei at 0.73. But Mei owns the item linked
  directly to Billing retries, which is the ground truth. A goal makes work important (I); it
  doesn't make the people under one goal know each other's work. That is D9's rule that goals
  are context. With goals left out, Mei leads 0.80 to 0.46.

**Reason.** Plain words built from the same data, e.g. "Sam: works on 2 items linked to
Billing retries (Refund webhooks and Rule simulator) · co-worked with Priya on 4 items · same
team · 7 open items".

**Consent loop** (stored in SQL, D5; asked of the candidate themselves, as themselves).

- States: requested → pledged or declined; pledged → trained (learn-by-doing plan done). An
  unanswered request expires after 14 days.
- A pledge adds a consent edge of weight **0.5** on the item; training adds **1.0**. Both count
  toward K on the next scan, so a backup visibly lowers F. A pledge alone never makes a knower
  (R6 stays honest); training can.
- **The same edge goes on the docs the plan has them read (9 Dec, Step 4).** The plan's
  "Read '<doc>'" steps cover up to two pages documenting the item, the ones folded into its
  row, so the pledge or training edge goes on those pages too. Without it, live on 9 Dec,
  Sam's completed plan lowered PAY-1's own F (0.77 → 0.56) but the row stayed at 0.77,
  because the folded design doc was still Priya-only: the handover looked like it changed
  nothing. The rejected alternative, a separate "I read the doc" confirmation, would add a
  second consent step for what the plan already asks. On the fixture, Sam trained takes the
  row from 0.85 to 0.69.
- Consent edges carry source `consent` (D3 note).

**Learn-by-doing plan.** 3–5 steps built only from the graph: pair on the next open child
with its knower, read the documenting pages, walk through a linked item the backup already
knows, read the knower's latest comments, then take the next child with review. The LLM may
polish the wording; it never adds steps.

**The one write.** `create_handover_plan(issueKey, backupAccountId)`, confirmed by the user,
from the app (a confirm modal) or Rovo (CREATE). Idempotency follows D5: the key
`(issueKey, backupAccountId, date)` is the PRIMARY KEY. The plan stays in the app for Step 3;
`write:jira-work` joins Step 4's single major upgrade (decided 7 Dec).

**What a brief could not see (accepted 8 Dec).** The brief's `notIncluded` list is filled by
the app from what retrieval actually lacked (e.g. a linked Confluence page before Step 4's
scopes), never left to the model: a synthetic recording showed a model can forget to say it.
The eval still reports whether the model also said so on its own, as information, not a gate.

**Where the item panel lives.** In the Jira project page for Step 3; the separate Jira issue
panel module arrives in Step 4 with the other surfaces. The docs deprecate the issue glance
for `jira:issueContext`, so Step 4 uses that.

**The handover in Jira (decided 8 Dec, Step 4).** The one write also creates one Jira item:

- an epic gets a child task (Jira allows no sub-task directly under an epic);
- a story or task gets a sub-task;
- the content is the same either way: "Handover: <item> → <backup>", the plan steps and a
  link to the brief;
- a comment on the item is only the fallback for types that allow neither;
- it is assigned to the backup only if they have pledged.

Same confirm and the same key `(issueKey, backupAccountId, date)`. The plan row records the
created issue key. A second attempt returns "already done" with a link to that issue. If the
Jira write fails, the row says "Jira write failed · Retry", and a retry never creates a second
item.

## D11 — "Ask someone else", and what was deferred (Step 4)

**Ask someone else (accepted 9 Dec).** PICK can't suggest a new hire: they have no graph
history. A lead can now ask anyone a suggestion could have come from: the team's humans
and those of teams sharing its spaces (the R2 pool). Current knowers and anyone out are never
offered. The person is evaluated with PICK's own rules (closeness, team, workload, consent,
the 30-day decline hold):

- no linked item and no work shared with a knower → **"new to this work"**, one rule for
  suggested and hand-picked people alike (after the 9 Dec live check found suggested people
  without the chip), shown in the request, the plan and the Jira item, with a plan that starts with orientation (the brief
  and the linked docs → shadow the knower on a child item → a reviewed child item → own one),
  built from real items;
- over the cap (R3) → allowed only after a second confirm naming the open items, and again
  when the plan is created;
- consent, the one write and its keys are unchanged. Rovo's `get_backup_for_item` takes an
  optional `backup` name and answers with proximity in words, workload and "new to this
  work", never a score.
- open items come from one source, the scan's site-wide workload, for every surface (the
  9 Dec live check found 6 in the panel and 0 in Rovo for the same person).

**Departure mode: deferred (9 Dec).** A planner for someone leaving for good (clusters of
related work split between 1–3 recipients, risk before vs after, batch actions) was scoped as
a Part H stretch, then deferred so Step 4 and the demo stay FIND → PICK → DRAFT. It is listed
under "What's next" in the README.

## D12 — Large projects: listing that fits one call (Step 5, 9 Dec)

**Problem.** A judge's project can have thousands of work items and dozens of people. The
scan's first call (discovery) must finish within one invocation (D1: ≤ 90 requests,
≤ 20 s), yet graph listing pages 25 items per request and the pages step asked the graph
once per person.

**Decision.**

- Discovery pages the graph's work-item listing at most **12 times (300 items)**. Past that,
  the space's items are listed with Jira REST, 100 per request, as a **logged fallback**
  ("large space: more than 300 work items…"), so the source mix stays honest (D3).
- The REST listing is all live work plus done work updated in the last **180 days**: an edge
  that old keeps ~2% of its weight (τ = 45 days), so older done work changes nothing.
- With **more than 15 team members**, pages are listed per Confluence space (250 per
  request) instead of one graph query per person; their bodies (for "documents" links) are
  read later, in the chunked phase 2. Also a logged fallback.
- If discovery still can't fit, the scan stops with a plain "This space has more work than
  the scan could list in one step" instead of a stack trace.

**Measured (simulated at 300 ms per call, graph and REST alike; not a real site):** a
generated project with 2,380 work items, 60 people and 120 pages finishes in 130 resolver
calls. Discovery takes 66 requests and 19.8 s; the 129 batches take at most 39 requests and
11.7 s each; 4,946 requests in all, about 25 minutes of calls. The page shows progress and
"about N minutes left" from the pace so far. Every limit holds, and `tests/judge-sites.test.ts`
checks them on each run. A measured real-site number comes in Step 5 Part D.

**Time budget.** The meter now reserves the time the next request will take at the pace so far
(capped at 2 s, so a retry wait doesn't count) before starting it. A batch used to run up to
one call past its 12.5 s budget.

## D13 — One project scan, filtered for each viewer (Step 5, 9 Dec)

**Problem.** Scans were stored per viewer (D1): the graph runs as the user, so a scan holds
what its author can see. That left every other viewer of the project on the sample until
they scanned themselves. Showing the author's scan to everyone would leak titles, people and
fragility of items some viewers can't open.

**Decision (accepted 9 Dec).** Once anyone has scanned a project, everyone who opens it sees
the newest scan, **filtered to what they can open**:

- A viewer's **own** scan is shown as it is. Otherwise the newest scan by anyone, filtered.
  Otherwise (nobody has scanned yet) the Northwind **sample**, the default only then. "View
  sample" switches at any time, with a banner while it's shown.
- What they can open is asked **as the viewer**, with scopes we already have: Jira search
  `project = <id>` returning ids only (an `id in (…)` clause fails outright on an
  invisible id), and Confluence `GET /wiki/api/v2/pages?id=…` (only viewable pages are
  returned). Rate limits and outages throw: a failed check never unlocks anything and is
  never cached. Answers are cached per viewer and scan for **10 minutes**.
- **Hidden** items and pages: their rows are removed. Since 11 Dec they are **not counted**:
  the page, the issue panel and Rovo / MCP answers say only "Some items you can't open are
  left out." (`LEFT_OUT`), because a count is itself information about work the viewer can't
  open. Plans on hidden work are neither listed nor counted in that viewer's coverage line. A
  page the viewer can open keeps its row even if the epic it documents is
  hidden. Hidden titles and keys are scrubbed from every string the viewer gets: reasons,
  team sentences, a person's linked work, the absence simulator, Rovo answers.
- **Plan steps** about hidden work are dropped, not scrubbed (11 Dec, seen as Priya on ORB-2:
  "Read an item you can't open" was useless and hinted that something hidden exists). A
  hidden doc in a list of things to read is cut from the list; a step still about hidden work
  goes. The same steps reach the panel, the plans list, Rovo and the Jira plan task
  (`scrubSteps`).
- **Visible** rows keep their numbers (F, K, people, R6/R7 are as computed). A row that leans
  on hidden work (a child, a linked item, a documenting page) says "based on work you can't
  open", with no number, title, key or text. The whole path is tested surface by surface in
  `tests/privacy-path.test.ts`.
- **Briefs.** A stored brief is shown only if the viewer can open every source it could have
  read (the unit's items and the plan's docs); otherwise "A brief exists, but it is only shown
  to people who can open all of its sources". A brief drafted from a colleague's scan reads
  only what the viewer can open. Jira comments restricted to a role or group count as a
  signal but their text is never kept, so no brief can quote them.
- People's names are not filtered (they are in the directory), but a hidden item never shows
  through a person's "knows" or "linked work" list.
- Writes (ask, plan) work from a colleague's scan for items the viewer can open; a hidden
  item is refused in plain words.

**Why not the alternatives.** Keeping scans private (D1 as it was) made every second viewer
rescan; showing the scan unfiltered breaks the no-leak rule. Jira's bulk permission check
needs `read:permission:jira`, a new scope (and a second major upgrade), so it was not used.

## D14 — Only core knowledge edges can make a scan degraded (Step 5, 9 Dec)

**Context.** At ~16:10Z on 9 Dec, a live PAY rescan failed within seconds:
"3 Teamwork Graph calls failed: jiraWorkItemGoals failed: The underlying service call failed.
The underlying service townsquare status code is: 429". Atlassian Goals ("townsquare")
rate-limited us, and the graph wrapped that 429 in a GraphQL error on an HTTP 200, so the
retry path for rate limits never ran. Missing goal links then marked the whole scan degraded,
even though every knowledge edge had been read.

**Decision.**

- **Wrapped 429s and 5xx count as busy.** A GraphQL error counts as a rate limit when its
  text or extensions show a downstream 429 ("status code is: 429", `statusCode: 429`,
  `errorType: RATE_LIMITED`). It counts as transient for a 5xx, "temporarily unavailable" or
  "Please retry". Both get the same backoff, retry and resume as an HTTP 429
  (`twg/pacing.ts` `classify`).
- **Core vs secondary inputs.** Core inputs are the knowledge edges: work items, teams and
  members, comments, page authors and editors, and the pages people worked on. Only a core
  call that still fails after its retries makes a scan degraded (D3, D5, Step 3).
  Secondary inputs enrich the scores: goal links (`jiraWorkItemGoals`) and site-wide workload
  (`atlassianUserAssignedJiraWorkItems`). A secondary call retries only while the wait fits
  the current call; then it gives up on that one input instead of pausing the scan. Its
  request ids are logged apart (`secondaryFailedRequestIds`) and never count as failures.
  Due dates and linked docs come from the core listings, so they fail with them, not on
  their own.
- **Goals not refreshed.** An item whose goal lookup fails takes its goal links (names and
  goal-owner edges) from the last good scan. With no earlier scan, it counts as not
  goal-linked. The scan is complete, and says so in one plain line: "Complete, goals not
  refreshed: Atlassian Goals was busy for N items, so they come from your last complete
  scan." Rovo gives the same line. Workload that can't be read is counted in the scanned
  spaces, as before.
- **Fewer goal calls.** Goal links are cached per viewer and item for 24 h (KVS,
  `twg/goal-cache.ts`), so a same-day rescan makes no goal calls. `jiraWorkItemGoals` takes
  one work item id per call, so there is no batch form. Querying from the goal side would need
  a persisted Cypher query, a new path we did not add in the last week.

**Also (same live check).** Scans stored before the fix kept "(R3)" in their text.
Reports are now put in today's words when shown, not only when scored (`forDisplay`): R-codes
and maths are stripped from engine text, and the two bus-factor sentences are rebuilt from
the stored numbers. The numbers never change. `tests/no-maths-in-ui.test.ts` runs this on a
report stored by v6.5.0.

**Why.** A goal link raises an item's importance. It is not evidence of who knows the work.
Treating a busy Goals service like a graph outage hid a correct scan behind "Part of this scan
is missing". The opposite error, a goal-linked item silently looking unlinked, is avoided by
reusing the last good links and by saying so.

## D15 — Team coverage: one line that proves the risk is dropping (Step 5, 10 Dec)

**Context.** FIND → PICK → DRAFT shows each item. Nothing yet said, in one line, whether the
team is getting ready _before_ anyone is out, or whether the risk has actually dropped.

**Decision.**

- **The line.** At the top of Fragile work, read-only: "N of M fragile items have a backup who
  said yes · K handover plans in progress, D done · fragility down X% since <date>". Parts that
  don't apply are hidden: no plans → no plan part; no earlier good scan → no percentage. It
  says "up" or "unchanged" just as plainly as "down".
- **Definitions.**
  - _Fragile items_: the shown scan's ranked items labelled high or medium (attached docs count
    with their row). For a colleague's scan (D13), only items this viewer can open.
  - _A backup who said yes_: a consent record for that item whose state today is pledged or
    trained (decline and expiry rules as D10).
  - _Plans in progress_: the project's plans whose backup hasn't finished or stepped back
    (status "waiting for the backup" or "in progress"); _done_ = the backup marked training done.
  - _Fragility load_: **Σ F over items labelled high or medium** (`fragilityLoad`,
    `src/engine/coverage.ts`). A sum, not a mean: an item dropping to low must lower the load,
    and a new fragile item must raise it. The percentage is
    `(load now − load at baseline) / load at baseline`.
  - _Baseline_: the first good scan's load and date, kept on the stored report and carried
    forward by every good scan (never set by a degraded one). Reports stored before D15 had
    none, so on those sites the baseline is the last good scan before the first D15 scan.
- **Stored data only.** No graph, REST or AI call; no new scope, module or storage key (the
  baseline rides on the existing stored report).
- **Everywhere the same.** The page, `simulate_absence`'s `teamCoverage` (so the Rovo agent and
  the MCP tool say it word for word), and the eval's "Training every expected backup lowers the
  team's fragility load" check all use `fragilityLoad`.
- **Sample and partial viewers.** The sample tells its own story (revised 10 Dec, after the
  fresh-site run found "0 of 5 … said yes" a gloomy first look): first scanned 7 days ago; Sam
  said yes to Billing retries 2 days ago (plan in progress); Sam finished the plan for Ledger
  reconciliation yesterday (trained, plan done). Scored by the engine: Billing retries
  0.85 → 0.77, Ledger reconciliation 0.47 → 0.37, team load 1.57 → 1.40, **"down 11%"**. Neither
  makes Sam a knower (a trained edge alone stays below the knower share while Ali's history is
  larger), so the simulator and Rovo still say Billing retries stalls when Priya is out. Not
  tuned: these are the two smallest true steps of the loop, and 11% is what the engine gives.
  A viewer with hidden items sees no percentage: it would compare the whole team
  with the part they can see.

**Score work, never people.** The line counts items and plans; it names nobody.

**Tests.** `tests/coverage.test.ts`; `tests/handover-service.test.ts` › the prevention loop shows
in one line…; the golden matrix row "Team coverage (D15)".

## D16 — A daily cap on new AI briefs per site (Step 5, 10 Dec)

**Context.** Forge LLM is billed to the developer with no free allowance (~$0.006–0.017 per
brief measured). Judges install from a public link, so cost must have a ceiling.

**Decision.**

- **50 new briefs per site per UTC day** (`BRIEF_CAP`, KVS `llm:briefs:<day>`; app storage is
  per installation, so per site). A new draft is counted before the model call, because a failed
  call is billed too.
- **Never blocked:** a brief already drafted for the same sources (cached by hash), and the
  sample's recorded brief (no AI call). Everything else in the app works as usual.
- **Plain message when reached:** "This site has reached today's limit of 50 new AI briefs, so
  this one wasn't drafted. Briefs already drafted still show, and everything else works. New
  briefs are available again tomorrow (UTC)."
- **Soft cap.** KVS has no atomic increment, so two drafts at the same instant can both pass.
  Worst case a few briefs over 50, which is fine for a cost ceiling.

**Ceiling.** 50 × ~$0.017 ≈ $0.85 per site per day at the most expensive brief measured.

**Test.** `tests/handover-service.test.ts` › caps new AI briefs per site per day (D16)…

## D17 — Personal data reporting (Step 5, 10 Dec)

**Context.** The Distribution form asks whether the app stores personal data; it does (account
ids and display names in scans, consents, plans and briefs, kept longer than 24 hours). Atlassian
then requires the Personal data reporting API every cycle (default 7 days) and erasure or update
on its answer ([user privacy guide](https://developer.atlassian.com/cloud/jira/platform/user-privacy-developer-guide/)).

**Decision.**

- A weekly `scheduledTrigger` (`understudy-personal-data`, as the app, no graph) reports every
  stored account with the age of its data (oldest stored copy, or the last name refresh).
- **closed** → erase every record naming the account. Stored reports go whole (summary, rows,
  their scan data and scan state), since a report with a person cut out would be wrong; the next
  scan rebuilds it. Answers with their history, plans, briefs and the account's own KVS caches
  go too.
- **updated** → read the current display name (`GET /rest/api/3/user`, `read:jira-user`,
  already declared) and rewrite it in place, as a whole word, in every stored copy, including
  sentences. If the name can't be read, nothing changes and the account is reported again next
  week.
- No new scope and no major version (a `scheduledTrigger` is a minor change); "Runs on
  Atlassian" re-checked after deploy.

**Trade-off.** Erasure of a closed account removes whole reports that mention them, so the D15
"since" baseline for that project restarts with the next scan. Account closures are rare;
correctness over continuity.

**Test.** `tests/personal-data.test.ts` (cycle, rename, SQL statements on mocked storage).

## D18 — One definition each for R6 and R7 (Step 5, 11 Dec)

**Decision.** The two bus factors have one definition each, kept in `src/engine/wording.ts`
and repeated word for word in the README, the page's hover text, Rovo's `simulate_absence`
answer (`resilience.oneAbsenceMeans`, `classicMeans`) and the video script.
`tests/definitions.test.ts` fails if any copy drifts.

> One absence stalls work: the smallest number of team members who, out at the same time, would leave at least one critical item (live work linked to a goal, or due within 14 days or overdue) with nobody else who knows it.
>
> Classic truck factor (Avelino et al. 2016): how many team members must leave, the most knowledgeable first, before more than half of the team's live work, weighted so goal-linked and due-soon items count more, has nobody who knows it.
>
> They can differ because the classic truck factor counts all of the team’s work at once, while one absence looks only at critical work: one person who alone knows one critical item makes it 1, even when the team as a whole survives several people leaving.

**Why.** Judges meet the two numbers side by side; different wordings on different surfaces read
as different metrics. The algorithms are unchanged (D9; `src/engine/busfactor.ts`).

## D19 — Four citation rules, with must-reject fixtures (Step 5, 11 Dec)

**Decision.** A brief's decision is kept only if its cited source (a) exists, (b) shares ≥ 30%
of the decision's content terms (unchanged), (c) contains every number the decision states
(issue keys and citation ids are not numbers), and (d) was written by, or names, any teammate
the decision names. For (d), retrieval passes everyone in the scan (`team`, people only); the
model never sees it and the sources hash leaves it out, as it does page authors, so no stored
brief is redrafted.

**Evidence.** `eval/adversarial.ts`: 8 must-reject decisions (an unrelated citation, a question
cited as a decision, contradicting and invented numbers, a decision put in the wrong person's
mouth) and 4 faithful ones. 8 of 8 rejected, 0 of 4 lost. The first run rejected 7 of 8: rule
(d) knew only authors' and assignees' names; adding `team` fixed it. Both live PAY-1
recordings keep every decision. Reported in [validation.md](validation.md#adversarial-citations).

**Limits.** (c) compares digits, not meaning ("five" vs "5" is not caught); (d) matches first
names, so two teammates sharing one would pass for each other.

## D20 — A decision may cite a short run of comments (Step 5, 11 Dec)

**Problem.** Live on understudy-judge-test (production 2.2.0), ORB-2's brief came back "No
brief" ($0.0318 spent). Two decisions were made across two comments each: ORB-13, Omar "Ask
after the first sync, not at launch?" then Ali "Agreed, moved it."; ORB-15, Omar "Default
10 pm to 7 am?" then Ali "Yes, local time." The model cited one comment of each pair; overlap
was 7% and 17% against the 30% rule, and both attempts failed.

**Decision.** A decision cites 1–3 sources: `commentId` (the first, kept for recordings and
the UI) plus an optional `commentIds` array. Rules (b)–(d) of D19 run on the cited sources
together (their text joined, their authors pooled). Several sources must be a **run**: the
same item's comments (or the same page's sections), next to each other in order. Rule (a) is
unchanged for each id: one that isn't in the viewer's input (it doesn't exist, or the viewer
can't open it, D13) drops the decision. The prompt tells the model to cite a proposal and a
short agreement together, never the reply alone.

**Evidence.** `tests/citations-pairs.test.ts`: the ORB-13 and ORB-15 pairs pass when cited
together; the reply alone still fails (0% overlap for "Agreed, moved it."; "Yes, local time."
lacks the hours); a non-adjacent comment on the same item, or one on another item, fails; a
comment missing from the viewer's input fails; a number in neither comment still fails; more
than 3 ids fails. The adversarial fixtures (D19) are unchanged and still 8 of 8 rejected.

**Update, 12 Dec (live, ORB-2 redrafted).** Quiet hours passed citing 10078 + 10079. The ORB-13
decision was dropped three times at 29% against 10074 + 10075: the model added "Omar Farouk
proposed this and Ali Haddad agreed (ORB-13)", and names, "proposed" and the issue key counted
as content words no comment could share (4 of 14). The bar stays at 30%; the measure changed:
person names (everyone in the input), issue keys and attribution verbs (proposed, suggested,
confirmed, said, replied, noted, approved…) are not content terms. That wording now scores 50%.
A fabricated claim with the same attribution still fails, and the adversarial fixtures are still
8 of 8 rejected, 0 of 4 faithful lost. Drops are shown once per brief, and never for a decision
the brief keeps from another attempt (quiet hours had appeared both kept and dropped):
`droppedOverall`.

**Limits.** A run is by position, not by reply threading (Jira comments are flat), so two
neighbouring comments about different things can be cited together; overlap and the number and
people rules still have to pass on their joined text. Not yet re-run live: ORB-2's brief needs
a redeploy, then "Draft brief" again.

## D21 — Understudy's own writes are never knowledge (Step 5, 12 Dec)

**Problem.** Live on day 2, ORB-1 fell 0.85 → 0.66 and Orbit's coverage line said "fragility
down 19%". The cause was ORB-37, the handover task Understudy created under ORB-1 and assigned
to Lena: the scan read it as Lena's work and as a sixth open child. The tool's own write
lowered its own fragility score, which would make the prevention claim look rigged.

**Decision.** An item is Understudy's own when a stored plan record names it **and** Jira still
carries that plan's (item, backup) handover label on it (one JQL search per scan:
`labels = "understudy"` in the project). A comment-kind artifact is ours when a plan record
names it and it carries the "Understudy handover" marker. Own items are left out of knowledge
edges, children, links and page links, everywhere the scan is read (`withoutOwnWork`, stored as
`ownWork` on the report). They stay in the assignee's open-item count: it is real work. The
pledge itself still counts (D10): it is the backup's commitment, recorded by them.

**Evidence.** `tests/own-work.test.ts`: without the fix, the fake site's PAY-1 falls after
"Create handover plan" (the live bug); with it, F, K and knowers are unchanged, and the task
appears nowhere in the stored report. A label without a record, or a record whose issue lost
the label, is not excluded. Done in src/scan and src/app: the engine-v1 hash is unchanged, and
the golden matrices and Orbit offline give the same numbers.

**Limits.** Work the backup really does on the handover task itself (comments on ORB-37) is
not counted either; it counts once it happens on the item's own children or pages.

**Why text (12 Dec, after Lena's step 4).** A drop caused by the backup is now said in the
row's reasons, right after who holds the knowledge: "backup Lena said yes (lowers risk; not
knowledge yet)" for the pledge, and "Lena has started: took ORB-8 Sync queue (N% of the
knowledge)" for knowledge edges since the yes. N counts real work only, never the pledge.
Comments never make a "started" line. Built in `src/scan/backup-notes.ts` from the scored
snapshot, so the numbers and the engine-v1 hash are unchanged (`tests/backup-notes.test.ts`).

## D22 — A brief's cache key carries the prompt and citation-check versions (Step 5, 12 Dec)

**Context.** After the 12 Dec deploy, "Regenerate" on ORB-2 answered "reused: its sources
haven't changed" and served the brief the old check had judged (ORB-13 still dropped at 29%).
Briefs were keyed by their sources alone, so a deploy that changed the prompt or the citation
check never reached a stored brief.

**Decision.** The key is `briefKey(sourcesHash)`: the sources as this viewer can open them
(D13, unchanged), plus `PROMPT_VERSION` (a hash of the system prompt and tool schema, so any
prompt change counts) and `CITATION_CHECK_VERSION` (set by hand; `tests/brief-cache.test.ts`
fails when the checker's code changes without a new version). When no brief has the new key,
an earlier brief from **the same sources and the same prompt** (one stored before D22 counts
as the same prompt) is verified again from its stored model output by today's check, with no
AI call and no use of the daily cap (D16). It is kept only if it passes, and the panel says
"re-checked with today's citation check, no AI call · $0". Otherwise a fresh draft is made.
Another viewer's sources never match yours, so their brief is never re-checked for you.

**Limit.** Only the last attempt's output is stored, so a decision the first attempt made and
the retry dropped is not recovered by the re-check.

## D23 — Open items are site-wide for everyone, or "unknown" (Step 5, 12 Dec; `engine-v2`)

**Context.** Mei's open items read 8 on day 1 and 14 on day 2 (Priya's view of ORB-2). Both
days the count came from the graph's `atlassianUserAssignedJiraWorkItems`, one query per
person in the scan's first step. When a person's query didn't fit that step's budget, PICK
counted only the scanned project's items for that person. One scan could then mix site-wide
and project-only numbers, and the same person's number depended on timing.

**Decision (approved 12 Dec).** Counts are site-wide, across every project the viewer can see
(the backup's real workload, D10). They are fetched in the resumable batches, one id per person
(`workload:<accountId>`): a wait Atlassian asks for ends the batch and the count resumes in the
next one. A count that still fails after its retries is **"open items unknown"**: no workload
penalty, never "over capacity", "unknown" in Rovo and MCP, and a logged fallback. It is never
replaced by the scanned spaces' count. An incremental rescan always counts again (counts change
without any item in the project changing). The engine change is the snapshot flag
`workloadSiteWide`; scans stored before D23, REST-only scans and the fixtures keep the old rule
(scanned spaces for everyone). That is why no golden, eval, validation or Orbit number moved.
Tag `engine-v2`. Tests: `tests/workload-batches.test.ts`.

## D24 — When only newcomers are free, say so; PICK still suggests one (Step 5, 13 Dec)

**Context.** NREL Step 2 found a forced pick: if every eligible candidate is "new to this work"
(no linked item, no shared work), PICK still suggests the closest one, with no warning
([nrel-expected.md](nrel-expected.md), Step 2). The proposed engine change (suggest nobody,
engine-v3) was declined to keep `engine-v2` frozen.

**Decision.** Wording only, outside `src/engine` (`src/app/newcomer.ts`). When at least one
backup is suggested and every suggested one (eligible, not asked by hand) is new to this work,
the app's backup list shows a warning above them, and `get_backup_for_item` returns the same
sentence as `newcomerOnly` (Rovo and MCP; the agent is told to show it as given): "No one with
experience is free. The closest option is a newcomer to train; plan extra time." A newcomer a
lead asked by hand doesn't trigger it, and nor does "No safe backup" (nobody eligible).
`simulate_absence` shows only the best backup per stalled item, without the newcomer flag, so it
doesn't carry the line; that is a known gap. No score, pick or plan changes; the engine hash is
unchanged. Tests: `tests/pick-limits.test.ts`, `tests/handover-service.test.ts`,
`tests/privacy-path.test.ts`.

## D25 — A page's title and dates back any of its sections (Step 5, 13 Dec)

**Context.** NREL-4's live brief ($0.0126) stated the current retry policy correctly, but the
citation check dropped both key decisions: "states 2, 1, 2026, which page …#3 does not". "v2"
is in the page title ("Retry policy v2") and "1 Dec 2026" in its status line (section #1), while
the decision cites section #3.

**Decision.** Rule (c) still requires every number a decision states to be in its cited
sources, with two page-wide exceptions (`pageNumbersOf`): numbers in the cited page's **title**,
and numbers inside **dates** anywhere on that page ("1 Dec 2026", "Dec 1, 2026", "December
2026", "2026-12-01"). Every other number must be in the cited section itself, never just
somewhere on the page. Version `2026-12-13.page-title-dates`, so stored briefs are re-checked
(D22) before they are served.

**Tests** (`tests/citations-page-numbers.test.ts`): both live drops are kept; "v2 = 6 attempts"
fails when 6 is only in another section; a number from nowhere fails; all 8 must-reject
fixtures are still rejected. **Known limit, pinned:** in the seeded layout the decision and its
"why" are one section, so a claim that swaps 4 for 6 (both in that section) passes. The number
rule proves each number is in the source, not what it is attached to.

**Live check (13 Dec, after the deploy).** The $0 re-check of NREL-4's stored brief keeps the
v2 decision and the rejected 8-attempt proposal; N7 re-scores 4/4
([fresh-site.md](fresh-site.md#nrel-first-live-scan-13-dec-production-engine-v2)). **Second
known limit:** a true line citing the v1 page ("v1 was superseded by v2") is still dropped,
since "v2" is only in the _other_ page's title. A title backs only claims that cite its own
page; widening that to any page would let a made-up number borrow support from an unrelated
page, so it stays as is.

## D26 — Plan steps read current docs first; superseded docs last, "(history only)" (13 Dec)

**Context.** NREL's Webhook retries plan listed "Retry policy v1 (superseded)" before "Retry
policy v2": the engine orders docs without knowing one replaced the other.

**Decision.** A display step outside the engine (`src/app/plan-order.ts`, run with the privacy
scrub on every plan the app, Rovo, MCP and the Jira task show): a doc whose title says
superseded, deprecated or obsolete is cut from a reading list and read last, as "Read '…'
(history only)"; a step about that doc itself moves last with the same label. The engine's
plan and hash are unchanged (`engine-v2`). The ranking limit stays: a superseded page still
scores like any doc of live work ([nrel-expected.md](nrel-expected.md)). Tests:
`tests/plan-order.test.ts`, including NREL's own plan from the frozen engine.
