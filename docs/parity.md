# Fixture vs live parity (Step 2)

**Status: PASS (live run 2, v5.6.0, 7 Dec).** Run 1 failed the top 1; the cause is explained below
and fixed in the engine, not the data. The Teamwork Graph issue is resolved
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

## Live run 2: v5.6.0, PAY, Full rescan, scored 2026-12-07: PASS

v5.6.0 brings the linked-doc rule and K from knowledge edges only (D9). It is eligible for Runs
on Atlassian.

| Check   | Expected                                                                    | Live run 2                                                                                                                                                                                              | Result                                            |
| ------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Top 1   | PAY-1 Billing retries, Priya, K 1.00, "+ linked doc · Retry backoff design" | PAY-1 high F 0.85, K 1.00, I 0.85, Priya; "+ linked doc · Retry backoff design · only Priya · F 0.77"                                                                                                   | **PASS**                                          |
| Top 5   | PAY-1 (+ doc), PAY-3 (+ runbook), PAY-6, PAY-8, PAY-7 Chargebacks (medium)  | PAY-1 (+ doc) 0.85; PAY-3 (+ "Ledger reconciliation runbook · only Ali · F 0.42") 0.47; PAY-6 0.11 (K 1.00, Sam); PAY-7 Chargebacks medium 0.08 (K 1.60, Ali 75% / Priya 25%); PAY-8 0.08 (K 1.00, Sam) | **PASS** (same five; PAY-7 and PAY-8 tie at 0.08) |
| R6      | 1                                                                           | 1: if Priya is out, 'Billing retries' (goal-linked, due in 5 days) has no one else who knows it (1 other group of the same size)                                                                        | **PASS**                                          |
| R7      | 3 (Priya, Ali, Sam; 100%)                                                   | 3 (Priya, Ali, Sam; 100% of weighted work without a knower)                                                                                                                                             | **PASS**                                          |
| Sources | graph share ≈ 77%; page comments unavailable (Step 4)                       | 174 signals, 134 graph, 40 REST (graph share 77%), 122 requests; page comments (8): "Authentication Required"                                                                                           | as expected                                       |

- **Below the top 5:** Ali's standalone tasks (low 0.05); PAY-2 with "+ linked doc · Refund
  webhook contract … (the doc is the riskier part: F 0.02 vs 0.00 for the item)"; the 3DS
  notes; PAY-5 (K 2.90); Payments team onboarding (K 2.88). The doc-is-riskier wording works
  live.
- **Chargebacks** is F 0.08 live against 0.064 in the eval. Its due date (+40 days at the seed)
  has drifted to 36 days, which raises I; it stays medium either way. That drift is why the demo
  checklist runs `npm run seed:refresh-dates` first.
- **Wording fixed after this run:** the 40 REST signals were labelled "fallback", but they are
  fields `JiraWorkItem` doesn't have in the graph. The page now says "134 graph · 40 REST
  (fields not in the graph) · 0 fallbacks", and "Fallback" is kept for real graph failures. D3's
  counts are unchanged. This ships with Step 3's first deploy.

## Linked items in other spaces (found 8 Dec, Step 4 Part B)

The fixture source returns every Northwind item; a live scan lists only the team's own Jira
spaces. So the eval saw "Retry metrics dashboard" (NWPLAT, Mei's, linked from Billing retries)
and a live PAY scan did not. On the simulated site, absence B (Priya and Sam out) named Omar
for Billing retries ("no shared or linked work") instead of Mei, the ground truth.

Fix, in the scan, not the ground truth: discovery now fetches the items the team's work links
to in other spaces (outward links, one hop, at most 100) with one Jira REST search,
`id in (…)`. No curated Teamwork Graph query fetches one work item by id, so it is logged as
the supplement "linked work items in other spaces" and its edges count as REST. These items are
never ranked (not the team's units); PICK walks the link. Their parents are not fetched, so
each stands on its own. Inward links from other spaces are still not walked.

The simulated site now gives Mei for absence B, as the eval does. The next live rescan
should show the new supplement line and a slightly lower graph share.
