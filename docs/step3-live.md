# Step 3 live checks

The Step 3 flow on the demo site, run in the browser: the lead's account, plus Sam's own login
in a second Chrome profile for consent. Expected values come from the ground truth
([evaluation.md](evaluation.md)).

## Live run 1: v5.7.0, PAY, 2026-12-08 ~11:05–11:15Z

**The Teamwork Graph was down, Atlassian-side.** Every graph call failed with a new, explicit
message: "Permission checks are temporarily unavailable. Please retry after a short delay."
Probes at 11:06:56Z and 11:13:43Z: 0/3. The PAY full rescan (~11:05Z) ran on REST alone:
"160 signals: 160 REST (fields not in the graph, and fallbacks) · 122 fallbacks (graph share
0%) · 42 requests · 2 failed graph calls logged". The team was approximated ("PAY
(approximated team)"); R6 = 1 and R7 = 2 (Priya, Ali → 56%) instead of 3. So this run checks
PICK, consent, DRAFT and the write, but not the graph-dependent parts.

| Check                    | Expected                                                   | Live run 1                                                                                                                                                                                                                       | Result                                    |
| ------------------------ | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| PICK, PAY-1              | Sam first, with a reason naming the linked items           | Sam: "works on 2 items linked to Billing retries (Refund webhooks and Rule simulator) · co-worked with Priya on 2 items · same team · 7 open items"; Ali "over capacity" (16 open items, R3)                                     | **PASS**                                  |
| Learn-by-doing plan      | 3–5 steps from real items                                  | 1 Pair with Priya on PAY-10 … 2 Walk through how Refund webhooks connects to PAY-1 … 3 Read Priya's comments on PAY-13 … 4 Take PAY-9 … with Priya reviewing                                                                     | **PASS**                                  |
| Consent                  | Asked by the lead, answered by Sam as Sam                  | Lead: "Ask to be backup" → requested. Sam (own login): "Backup requests for you · PAY-1 Billing retries" → Accept → pledged, with "Mark plan done" / "Step back"                                                                 | **PASS**                                  |
| Brief                    | Cited decisions, the missing page stated                   | claude-sonnet-5-5 · 1 call · 3199 tokens · $0.0158; 5 decisions, each linked to its comment (on PAY-1, PAY-9, PAY-10, PAY-11, PAY-12); open questions; risks; "Retry backoff design … is not included"                           | **PASS**                                  |
| The one write            | Confirm, then "already done"                               | Confirm modal → "Plan for Sam, created 2026-12-08 (4 steps, with the brief)"; second press → "A plan for this item, backup and date already exists. Nothing new was written."                                                    | **PASS**                                  |
| Rovo                     | Same pick; plan via CREATE                                 | "Who covers PAY-1 if Priya is out?" → Sam (same reason, 7 open, pledged); Ali 16 open, "not picked because they are over capacity". Create plan → "Please review" card → "already exists for today, and nothing new was written" | **PASS**                                  |
| S7 graph from the action | Live graph read as the invoker                             | `liveCheck`: graph failed, "Permission checks are temporarily unavailable…" (`cypherQueryV2`), request ids f5084a11-76f2-4c07-b939-76b56a948ba0, eea2e622c7c44a37853a9f167778f4c2, 164 ms                                        | **Not shown** (graph down for everything) |
| F drops after the pledge | F lower on the next good scan, Priya still the only knower | Not measurable: the rescan was degraded                                                                                                                                                                                          | **Pending**                               |

- **Brief cost:** $0.0158, more than the ~$0.006 per call measured in S10, because the real
  PAY-1 input (item, 4 children, every comment) is larger than the spike's.

### Fixed after this run

1. **A degraded scan showed fake progress.** PAY-1 read "high 0.50, was 0.85" and the panel
   "F 0.85 → 0.50". The drop came from missing graph data (the goal link and the linked page),
   not from Sam's pledge. Now a scan with failed graph calls, or a graph share 20+ points below
   the last good scan's, is **degraded**. It never replaces the last good scan. The page shows
   "The scan on <date> was degraded and not used · Retry". A first scan that is degraded is
   shown flagged ("Degraded scan: Teamwork Graph unavailable, scores may be understated ·
   Retry"). "Before → after" only compares two good scans.
2. **Graph calls are retried.** A transient failure is retried twice, after 0.5 s and 1.5 s,
   within the batch budget (D1).
3. **Rovo claimed the graph.** The action said "Your last Understudy scan of PAY (Teamwork
   Graph, read as you)" for a 0%-graph scan. It now states the scan's source mix and any
   degraded-scan warning.
4. **Open questions showed "[comment 84921]".** Comment markers in the summary, open questions
   and risks are now links, like decisions.

## Live run 2: v5.8.0, PAY, 2026-12-08 ~16:00–16:20Z: ALL PASS

v5.8.0 is eligible: "The version of your app [5.8.0] that was just deployed to [development]
is eligible for the Runs on Atlassian program." The graph was back: probe at 16:01:19Z 3/3,
Northwind check 18/18.

| Check                              | Expected                                                                 | Live run 2                                                                                                                                                                                                                                                                                                                                               | Result   |
| ---------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| F drops after Sam's pledge (PAY-1) | Lower than 0.85 (parity run 2, a good scan), Priya still the only knower | Good rescan ~16:04Z: high **0.77**, K 1.10, knowers Priya only; the reason keeps the goal and the linked 'Retry backoff design' (F 0.77). R6 = 1, R7 = 3                                                                                                                                                                                                 | **PASS** |
| "Was → now" in the UI (PAY-3)      | Shown between two good scans after a consent                             | Lead asked Sam on PAY-3 → Sam accepted in his own profile → good rescan ~16:12Z: "high 0.42 · was 0.47", K 1.00 → 1.12, Ali still the only knower; the runbook is now the riskier part ("F 0.42 vs 0.42 for the item")                                                                                                                                   | **PASS** |
| S7: graph from the Rovo action     | `liveCheck.graph = ok`                                                   | "Who covers PAY-1 if Priya is out?" → Sam (pledged, 7 open), then Omar and Mei (6 open, not asked). `liveCheck`: `{graph: ok, comments: 3, requestIds: [], ms: 263}`                                                                                                                                                                                     | **PASS** |
| Rovo's source line                 | The scan's real mix                                                      | "Your Understudy scan of PAY scored 2026-12-08 (174 signals: 134 graph · 40 REST (fields not in the graph) · 0 fallbacks (graph share 77%) · 1 from backups' consent, 77% from the Teamwork Graph, read as you)"                                                                                                                                         | **PASS** |
| Degraded scans                     | Banner, last good scan kept                                              | Two rescans hit "confluencePageContributors failed: Rate limit exceeded for this request. Please reduce your request rate and try again." (2 calls, then 4). The first showed the degraded banner; the second "The scan on 2026-12-08 was degraded and not used … Showing your last good scan … compared like with like". A retry ~2 min later was clean | **PASS** |

- **Rovo actions read the Teamwork Graph as the user.** S7 passes in full; D1 revision 3.
- PAY-1's F with the pledge (0.77) is compared with parity run 2 (0.85), both good scans.

### Fixed after run 2

1. **Rate limits.** A rate-limited graph call waits Retry-After if sent, else 2 s, 5 s, 10 s
   with ±20% jitter. Each rate limit widens the gap between calls (0.5 s doubling to 4 s);
   successes narrow it. Calls are sequential (the "concurrency 8" was the Step 1C spike
   harness, not the product scan), so the gap is how the scan slows down. Page-contributor
   queries are at least 250 ms apart. A wait that doesn't fit the D1 budget ends a phase-2
   batch, and the rest runs in the next one. In discovery, which can't be resumed half-way,
   only that query fails and the scan is flagged degraded with Retry. Tested with a 429
   burst on every page query during a full scan: it finishes, not degraded, over more
   batches.
2. **Ali in Rovo.** With three eligible picks, Ali (16 open, over capacity) was cut from
   Rovo's list because flagged people were cut by score, which already carries the workload
   penalty. Now one rule serves the app and Rovo: up to 3 picks, then everyone flagged who
   works as close to the item as the picks.

### After run 2

- **The live PAY-1 brief is the CI recording**
  ([billing-retries.live.json](../tests/fixtures/briefs/billing-retries.live.json)): the
  model's output verbatim. Its Jira comment ids are mapped to the fixture's by the seed's
  creation order (84902–84904 on PAY-1, 84920–84926 on its children), which every citation
  agrees with. Replayed in CI, 5 of 5 decisions verify and none is dropped.
- **"[comment 84903, comment 84904]" stayed plain text.** Not because the brief predates the
  fix: links are drawn when the panel renders. The parser read one id per bracket. It now
  reads lists ("[comment A, comment B]", "[comments A and B]") and links each id.
