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

### Still to run, once the graph is back

- A good full rescan of PAY: PAY-1's F lower than 0.85 with Sam's pledge, Priya still the only
  knower, and "was 0.85" shown.
- S7: `get_backup_for_item`'s `liveCheck` with `graph: ok`.
- The real PAY-1 brief's raw output, as the CI recording.
