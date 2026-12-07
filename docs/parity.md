# Fixture vs live parity (Step 2)

**Status: run 1 done (top-1 FAIL, explained and fixed in the engine); run 2 pending** after the
next deploy, which also brings K from knowledge edges only (D9). The Teamwork Graph issue is resolved
([spike-1c.md](spike-1c.md#open-issue-intermittent-not-permitted-to-query-this-organization)).

## Offline parity

`tests/adapters-contract.test.ts` checks the Teamwork Graph adapter against a site simulated
from the Northwind fixture. The site answers in the response shapes of the docs, with real
paging and injected failures. These are simulated responses, not live recordings. On that site
the top 5, every F, R6 = 1 and R7 = 3 equal the fixture's. The same holds with one curated
query failing (REST comments), with the team lookup failing (REST-only, "(approximated
team)"), and with 70% of graph calls failing at random.

## Live run 1: v5.5.0, PAY, Full rescan, scored 2026-12-07

Graph recheck first: probe 3/3 ok (08:22:45Z), Northwind check 18 PASS / 0 FAIL (08:23:09Z).

| Check       | Fixture (eval)                                     | Live run 1                                                               | Match                                                                    |
| ----------- | -------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Top 1       | PAY-1 Billing retries, Priya (F 0.785)             | **Retry backoff design** (page), Priya (F 0.77); PAY-1 second (F 0.73)   | **FAIL**                                                                 |
| Top 5       | PAY-1, Retry backoff design, PAY-3, runbook, PAY-6 | Retry backoff design, PAY-1, PAY-3, Ledger reconciliation runbook, PAY-6 | same five, first two swapped                                             |
| Knowers     | as ground truth                                    | Priya, Priya, Ali, Ali, Sam                                              | match                                                                    |
| R6          | 1 (Priya, or Ali)                                  | 1: Priya → Billing retries (1 other group)                               | match                                                                    |
| R7          | 3 (Priya, Ali, Sam; 100%)                          | 3 (Priya, Ali, Sam; 100%)                                                | match                                                                    |
| Sources     | fixture                                            | 174 signals: 134 graph, 40 REST (graph share 77%), 122 requests          | the 40 REST are the fields JiraWorkItem lacks (parent, priority, links…) |
| Fallbacks   | n/a                                                | REST enrichment (40); page comments (8): "Authentication Required"       | expected until the Step 4 Confluence scopes                              |
| Eligibility | n/a                                                | v5.5.0 eligible for Runs on Atlassian                                    |                                                                          |

**Why the top 1 differed.** It wasn't the date shift. PAY-1 was due in 9 days at the seed and
in 5 days on 7 Dec, and both are within 14 days, so the due factor is 1 either way. The cause
was the missing page comments (no Confluence comment scope yet). Replaying both conditions on
the fixture (`eval/live.ts`) reproduces the live order. It gives F 0.77 and 0.72, where live
gave 0.77 and 0.73; the small gap is because live comment dates are real:

- Without Lena's page comments, "Retry backoff design" has only Priya, so K = 1.00 and F = I =
  0.77 (I = 0.9 × PAY-1's I).
- The same loss drops Lena below the broadcaster threshold: she now comments on fewer than half
  of the team's live items. So her comments on PAY-1 are no longer halved, and PAY-1's K
  rises from 1.08 to 1.15 (F 0.785 → 0.72).

**Fix (rule, not data).** A page that documents a ranked item is no longer a row of its own. It
is attached to that item's row ("+ linked doc · Retry backoff design · only Priya · F 0.77"), and
the row ranks by the riskier of the two, with the reason saying so. Pages that document nothing
keep their own rows. The eval now also checks the top 1 under live conditions (4 days later, no
page comments): PAY-1 and Search reindex must lead. The eval and the unit test both pass.

## Live run 2 (to do, after the next deploy)

In PAY, **Full rescan**, then record the top 5 (with any attached docs), R6, R7 and the
data-sources line here.

| Check   | Expected                                                                         | Live run 2 |
| ------- | -------------------------------------------------------------------------------- | ---------- |
| Top 1   | PAY-1 Billing retries, Priya, K 1.00, with "+ linked doc · Retry backoff design" |            |
| Top 5   | PAY-1 (+ doc), PAY-3 (+ runbook), PAY-6, PAY-8, PAY-7 Chargebacks (medium)       |            |
| R6 / R7 | 1 / 3 (Priya, Ali, Sam)                                                          |            |
| Sources | graph share ≈ 77%; page comments unavailable (Step 4)                            |            |
