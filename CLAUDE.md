# CLAUDE.md — Understudy

## North star (overrides everything below)

> **Understudy finds the work only one person understands, picks a backup for each item from the
> Teamwork Graph, and drafts the handover before anyone is out.**

Pitch: "If someone's out tomorrow, who else knows their stuff?" · Category: Apps for Software
Teams · Bonus: Best Teamwork Graph integration · Built on Atlassian's curated Teamwork Graph
queries.

- Every feature, screen, doc and test must serve one of three verbs:
  - **FIND** fragile work.
  - **PICK** an understudy from the graph.
  - **DRAFT** a cited handover before the absence.
- Anything that serves none of them is cut or deferred.
- Every end-of-session summary ends with a **North star check**: which verb each change served.
- **Graph first.** Wherever the README or submission says "from the Teamwork Graph", the graph
  is the primary data path. REST is only a documented fallback. Every fallback use is logged and
  counted, so we can state honestly what share of signals came from the graph
  ([D3](docs/decisions.md)).

**Current step:** Step 5 (17–21 Dec, submit 21 Dec) — first, high priority: a rescan under
rate limiting must resume, not fail (9 Dec: "3 batches in a row fetched nothing"; a batch that
only waited isn't empty; resume while progressing or asked to wait, up to a total cap; "Atlassian
is rate-limiting us, resuming in N s…", last good scan kept; a test). Then the resilience trend,
golden matrices, evaluation table, hardening, the MCP end check (S9), video and Devpost.

Steps 1–4 are done (tags `step-1-done` … `step-4-done`). Step 4 passed live on v6.4.0
([step4-live.md](docs/step4-live.md)): surfaces, the Jira handover, Rovo skill + MCP tools,
"Ask someone else", and Sam's completed plan lowering PAY-1 0.77 → 0.56. CI replays two live
PAY-1 briefs (v5.7.0, and Step 4 with the page cited) alongside two synthetic recordings.
Every step from here on must meet
[docs/quality-bar.md](docs/quality-bar.md).

## Project

**Understudy** is an Atlassian Forge app for Codegeist 2026 (category: Apps for Software Teams;
bonus: Best Teamwork Graph integration).

> "If someone's out tomorrow, who else knows their stuff?"

Understudy finds live work (Jira epics/work items, Confluence pages, goals) that only one person
really understands. It picks a backup ("understudy") using the Teamwork Graph, gets the backup's
consent, and drafts a cited handover, including the decisions made and why. Only after a lead
approves does it create Jira tasks. Surfaces: Jira project page, Jira issue panel, Confluence byline
badge, Rovo agent, and a `rovo:mcp` server.

Demo site: https://one-atlas-ozgd.atlassian.net (Rovo, Confluence, Goals and Teams enabled).

- The site came with sample data created by `provision-fy26-5-bot`. **Never use or modify it.**
  All test and seed data goes into new, separate spaces.
- The engine must **exclude bot/system accounts** from scoring.

## Core principles (apply to all code and copy)

1. **Score work, never people.** No screen ranks or scores individuals.
2. **AI drafts, humans approve.** Exactly one write action, always confirmed.
3. **Every number shows its reasons.**

## Rules

1. **Never invent Forge APIs, module keys, manifest fields or scopes.** Look everything up through
   the `forge` MCP server (Forge docs). If it isn't connected, stop and say so. When the docs and
   memory disagree, the docs win. Put a comment with the docs URL above any non-obvious API call.
2. **Language:** TypeScript (strict). **Tests:** vitest. **Lint/format:** eslint + prettier.
   Runtime: `nodejs24.x` (the Forge-recommended runtime per the manifest docs).
3. **Git:** Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `test:`, `spike:`). Commit
   after every finished, working sub-task. Never commit broken builds to `main`. Push after every
   commit (`git push origin main`). At the end of each part, create and push an annotated tag
   (e.g. `step-1a-done`).
4. **Secrets:** never commit API tokens, test-account emails, credentials or `.env`. `.gitignore`
   covers `.env*` (except `.env.example`), `node_modules`, `dist`, `build`, `.forge*` and OS files.
   Check every diff for secrets before committing.
5. **Stop and ask** whenever a step needs the user: logging in, choosing or creating a site,
   approving an install or consent screen, creating accounts, anything needing credentials.
   **Never run `forge register`, `forge deploy` or `forge install`** — print the exact command and
   wait.
6. **Keep the README true.** Any commit that changes setup, scripts or status updates the README in
   the same commit.
7. Prefer small, readable modules. No dead code. Explain non-obvious logic in a short comment.
8. **Keep Runs on Atlassian eligibility.** Before adding any module, permission, egress or
   external fetch, check whether it keeps the app eligible. Use the `forge` MCP server docs, not
   memory. If it would break eligibility, **stop and ask before writing it**. After each deploy
   the user runs `forge eligibility` and pastes the output; record it in
   [docs/data-handling.md](docs/data-handling.md). Status of the planned modules: the table in
   that file.

## Folder map

```
manifest.yml      Forge manifest (repo root)
src/engine/       graph sources, scoring, bus factor, PageRank
src/actions/      Rovo / MCP action handlers
src/scan/         scheduled scan + async consumers
src/llm/          retrieval, brief generation, citation check
static/ui/        Custom UI (React) — later
seed/             local seed + reset scripts
tests/            vitest tests + fixtures
docs/             spike results, decisions, quality bar, architecture notes
```

## Roadmap

Deadline: Tue 22 Dec 2026, 12:00 PT (20:00 UTC). Judging: 5 Jan – 3 Feb 2027. Target: Apps for
Software Teams + Best Teamwork Graph integration. Full roadmap: README "Status / roadmap".

| Step | Dates                     | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1B   | 3–4 Dec                   | Seed Northwind, ground truth, reset/verify, indexing lag                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 1C   | 5 Dec                     | Platform spikes (each planned module's eligibility per the data-handling table; Rovo agent + action, `rovo:mcp` from Claude, Forge LLM cost per call, async queue, whether a user-triggered async job can still call the graph as the user); sample mode via `lifecycle:installed`. **End:** deploy, then paste `forge eligibility` output; must still be eligible.                                                                                                                                        |
| 2    | 6–9 Dec                   | Knowledge engine: recency-weighted edges, K = 1/Σs², importance, F = I·min(1, max(0, 2−K)), reasons, greedy truck factor, cached user-triggered scan with progress. **End:** deploy, then paste `forge eligibility` output; must still be eligible.                                                                                                                                                                                                                                                        |
| 3    | 10–13 Dec                 | Understudy pick (personalized PageRank + same-team + workload), consent loop, learn-by-doing plan, grounded brief with "Decisions & why", one approval-gated write with an idempotency key. **End:** deploy, then paste `forge eligibility` output; must still be eligible.                                                                                                                                                                                                                                |
| 4    | 12–16 Dec (freeze 16 Dec) | Custom UI Resilience page + absence simulator, one major upgrade adding all Confluence REST scopes (page read for brief content + comments), issue panel, Confluence badge, Rovo agent + skill, `rovo:mcp` read-only tools. **End:** deploy, then paste `forge eligibility` output; must still be eligible.                                                                                                                                                                                                |
| 5    | 17–21 Dec (submit 21 Dec) | Resilience trend (14 Dec → 18 Dec before/after rescans), two golden test matrices on a fresh site, evaluation table, hardening, video, Devpost. MCP end check (S9): production deploy, "Sharing" (judges are outside our org; Part D research), both read-only tools (`get_backup_for_item`, `simulate_absence`) on under Connected apps → Tools (decided 9 Dec), Claude Code test on PAY-1 with asUser identity recorded. **End:** deploy, then paste `forge eligibility` output; must still be eligible. |

## Key findings and decisions (Step 5)

- Part D (10 Dec): judges install from the **production "Sharing" link, Jira only**; installers
  must be org admins (TWG scopes). Free developer sites **do have Rovo** (tested 10 Dec on understudy-judge-test: the agent answered; the 23 Nov forum claim was wrong or outdated);
  Forge demo sites have Rovo but bot data and a 90-day life. Plans and checklists:
  [docs/distribution.md](docs/distribution.md); judge test: [docs/fresh-site.md](docs/fresh-site.md)
  (expected results committed before the run). Seed scripts take `--profile <name>`
  (`.env.<name>`, `seed/.state.<name>.json`) and `--spec <name>` (`seed/<name>.yaml`, own state
  file; `--spec orbit` is the fresh-site Orbit team, the same 6 accounts in new roles).
- D15 team coverage: "N of M fragile items have a backup who said yes · K plans in progress ·
  fragility down X% since <first good scan>"; load = Σ F over high+medium; baseline on the
  stored report; same sentence in `simulate_absence.teamCoverage` and the eval. A percentage
  needs a good scan on an earlier day.
- Site plan (10 Dec): **Plan C** (the demo site moves to production) only after the Orbit run
  passes, the site's expiry is confirmed after 3 Feb, and an explicit yes right before any
  `forge uninstall`; Plan B (keep dev) is the fallback. Runbook: distribution.md §3b. Never run
  `forge site deactivate`.
- D16: at most 50 new AI briefs per site per UTC day (KVS `llm:briefs:<day>`); cached and sample
  briefs unaffected. Privacy wording is fixed in data-handling.md ("What Understudy records"):
  no analytics; operational logs only; storage soft-deleted 28 days after uninstall.
- D17 (10 Dec): the app stores personal data (Distribution form: Yes). Weekly `scheduledTrigger`
  reports stored accounts (`privacy.reportPersonalData`); closed → erase every record naming
  them; updated → rewrite the name in place. Privacy policy = top of data-handling.md; terms =
  TERMS.md; support = GitHub Issues (public repo). Eligible: dev 6.8.0, production 2.0.0.
- P1: the Data sources details show scan seconds and graph/REST requests (`meta.scanMs`,
  `meta.graphRequests`).

- D12 large projects: spaces over 12 pages are listed by REST (180 days); over 15 people,
  pages are listed per space and bodies read in batches. 2,380 items: 130 calls, every limit
  held (runtime simulated at 300 ms/call; a real-site number comes in Part D).
- D13: once anyone scans a project, every viewer sees that scan filtered by their own Jira
  (JQL per project) and Confluence (pages by id) access, cached 10 min per viewer. Hidden
  work is never counted ("Some items you can't open are left out."; plans on it not listed);
  briefs show only if every source is visible. No new scope.
- The sample is the default only before any scan; "View sample" switches both ways. Sample
  briefs replay the CI recordings (no AI call); sample writes are shown disabled.
- D14: a GraphQL error wrapping a downstream 429/5xx ("townsquare status code is: 429") is
  busy, not permanent. Only core knowledge edges can degrade a scan; goals and workload are
  secondary (goals reused from the last good scan, "Complete, goals not refreshed…", 24 h
  per-viewer goal cache). Stored reports are shown through `forDisplay` (no R-codes/maths).
- Baselines choose from PICK's own pool (`candidatePool`); Harbor's ground truth was
  committed before its first run. Report misses and ties, never tune to win.

## Key findings and decisions (Step 4)

- Consent edges (pledged 0.5 / trained 1.0) also go on the ≤ 2 docs the plan has the backup
  read (`planDocs`), so a folded doc no longer pins the row's F after training (D10, 9 Dec).
- v6.0.0 is the one major upgrade (`read:page:confluence`, `read:comment:confluence`,
  `write:jira-work`); live 8 Dec: eligible, graph 3/3, Northwind 18/18. Page comments make Lena
  a broadcaster, as the ground truth says (recorded in data-handling).
- Absence simulator: a pure engine function on the last good scan; a unit stalls when all its
  knowers are out; the backup is PICK with the absent out. Eval absences A and B exact.
- Briefs read linked pages as the viewer, split into sections `<pageId>#<n>`, verified like
  comments (≥ 30%). Page comments are fetched with `body-format=atlas_doc_format`.
- The plan's one Jira item: child task (epic) / sub-task (story, task) / comment, as the user;
  label `understudy-plan-<hash>` searched before writing; outcome on the plan row; Retry by id.
- Rovo: `simulate_absence` (GET), skill `understudy-absence-planning` (skills/), MCP exposes
  both read-only tools. Skill descriptions ≤ 255 chars (forge lint), names ≤ 55.
- "Ask someone else" (D11): manual backups from the R2 pool, never knowers or people out;
  "new to this work" (no linked item, no work shared with a knower; one rule everywhere) →
  orientation-first plan; open items always from the scan's site-wide workload; over
  capacity needs `acceptOverCapacity` on ask and on createPlan. Departure mode is deferred
  ("What's next" in the README); the pitch stays FIND → PICK → DRAFT.

## Key findings and decisions (Step 3)

- PICK (D10, accepted): personalized PageRank + 0.25·same team − 0.5·workload; candidates are
  never current knowers (R9), never over the cap (R3: listed flagged, the same in app and
  Rovo). Consent is answered only by the candidate, as themselves; pledges add a 0.5 edge
  (source `consent`, outside the graph share).
- The one write is an in-app handover plan, PK `(issueKey, backupAccountId, date)` (D5);
  Jira tasks need `write:jira-work` in Step 4's major upgrade. One code path for the app
  button and the Rovo CREATE action.
- Briefs: forced tool call, citations verified (exists, ≥ 30% overlap, every number in the
  source, any named teammate wrote or is in it; 11 Dec; up to 3 consecutive comments on one
  item cited together, D20), one retry;
  `notIncluded` is filled by the app, never the model. CI replays recordings only.
- The graph can be down or rate-limited (8 Dec): retries and pacing in `twg/pacing.ts`,
  within D1. A degraded scan never replaces the last good one; "was → now" only compares
  good scans; every surface states the scan's real source mix.
- Run `npm run typecheck:ui` as well as `typecheck`: CI checks both.

## Key findings and decisions (Step 1C)

- Graph calls only in user invocations (resolvers, Rovo actions). Never in consumers or
  scheduled triggers (401 `AUTH_TYPE_UNAVAILABLE`). The scan is chunked at ≤ 90 requests and
  ≤ 12.5 s per call (D1).
- In Rovo actions, the invoker is `payload.context.accountId`, not `context.accountId`.
  `actionVerb: CREATE` makes Rovo confirm before running.
- SQL for records; idempotency by row existence; migrations once per schema version (D5).
  Custom UI + Atlaskit (D6). Sample mode via install trigger → queue (D7). Briefs via Forge LLM
  (~$0.006 each), Rovo agent for chat (D8).
- All graph calls go through `src/adapters/twg/request.ts`: explicit site query context, and
  request ids logged on failure.

## Seed data rules

- Every Northwind signal comes from our 6 seed accounts. Never use the provisioning bot's 21
  teams or 151 users.
- The engine excludes bot/app accounts (`accountType != "atlassian"`).

## Key findings and decisions (Step 1A)

- The Teamwork Graph is **asUser only**. The graph scan is user-triggered and cached. The
  scheduled job refreshes REST data only and marks scores "stale since <date>". See
  [docs/decisions.md](docs/decisions.md) (D1, D2).
- All 14 curated queries work. Scopes, fallbacks and engine implications are in
  [docs/spike-teamwork-graph.md](docs/spike-teamwork-graph.md).
- A missing `read:graph:*` scope silently returns fewer rows. `tests/curated.test.ts` checks that
  every scope the catalog needs is declared in `manifest.yml`.
- Don't use UI Kit text inputs: they dropped keystrokes in the spike. Product UI is Custom UI +
  ADS (`ads-mcp`).
- The demo site has 21 bot-provisioned teams and 151 users. Keep bot-created content out of the
  seed and out of scoring.

## Deploying (the user runs these, never the agent)

```sh
forge deploy -e development                                   # code-only change
forge deploy -e development --approve MAJOR_VERSION_RULE      # after a scope/egress change
forge install --upgrade --site one-atlas-ozgd.atlassian.net --product jira -e development
```

## Scripts

`npm run build` (type-check `src/` as Forge bundles it) · `typecheck` (src + tests) · `lint` ·
`format` · `test` · `deploy` (`forge deploy`) · `tunnel` (`forge tunnel`) · `seed` / `reset`
(Step 1B).
