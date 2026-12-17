# Engineering report

One page of evidence. Every number links to the file or test it comes from; a number that has
not been measured yet says **pending**, never an estimate. Engine frozen at tag `engine-v1`
(sha256 `f148e2ca…`), then `engine-v2` (12 Dec, `be0d0029…`: open items site-wide or
"unknown", D23; no number below moved), `npm run engine:hash`, [fresh-site.md](fresh-site.md);
450 tests in CI.
Reproduce: `npm run eval`, `npm run validation`, `npm run orbit`, `npx vitest run`.

## Does it find the right work and the right backup?

| Org                                                               | How the truth was written                          | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Source                                                                                                                |
| ----------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Northwind (2 teams, 6 people)                                     | Designed with the engine (gated in CI)             | Most fragile item first 2/2 teams; precision and recall of high items 1.0; backup top-1 13 of 13; absence scenarios 2/2 exact; 17/17 brief citations verify                                                                                                                                                                                                                                                                                                                                                                                                                     | [evaluation.md](evaluation.md#scores)                                                                                 |
| Harbor Logistics (2 teams, a broadcaster, a bot, 1 over capacity) | Blind, committed before the first run (`e36b3ba`)  | **14 of 16** expectations met; misses reported, truth unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | [evaluation.md](evaluation.md#second-org-harbor-logistics-blind-ground-truth)                                         |
| Orbit (the judge-site team, a broadcaster, 1 over capacity)       | Blind, committed before any engine run (`1f09d8c`) | **41/46, 5 misses.** Each miss traced to our expectations, truth file unchanged: R7 order (we counted standalone tasks, R6/R7 use epics and pages); candidate order (eligible people are listed before the over-capacity one); fragile count 2, not 4, and day-1 load 0.99, not 1.881 (a page counts with the item it documents); the drop after one pledge is 8%, not ≥ 10%                                                                                                                                                                                                    | [orbit-offline.md](orbit-offline.md), [fresh-site.md](fresh-site.md#results)                                          |
| NREL (Northwind Reliability, live on the judge site)              | Blind, committed before the seed (`5e99de8`)       | **8 situations scored, 2 misses, 3 not recorded.** Ranking, on-call single knower (Omar), negative control (Sam + Ali low), approver-isn't-expert (Mei, not Priya), R6 = 1 and R7 = 2 all as written. Misses: Release rollback's row shows 0.03, not 0.002 (the row shows its folded guide's F); the conflicting-decisions brief scored **3/4** (two true decisions dropped by the number check); after D25's $0 re-check of the same output it scores **4/4**, with one true history line still dropped (known limit). The predicted superseded-policy miss did **not** happen | [nrel-expected.md](nrel-expected.md), [fresh-site.md](fresh-site.md#nrel-first-live-scan-13-dec-production-engine-v2) |

**Against simple rules** (same candidate pool, only the ranking differs;
[evaluation.md](evaluation.md#baselines-understudy-vs-simple-rules)): Northwind backup top-1
1.0 vs 0.8 for "most active in the team's spaces"; on Harbor, "most recent person on the item"
**ties** Understudy at 0.8. Finding work: the most fragile item first in 2/2 teams per org vs
0/2 for "fewest assignees first".

## Which parts earn their place? (ablation, [validation.md](validation.md#ablation))

| Component removed          | Where it mattered                                                                | Elsewhere |
| -------------------------- | -------------------------------------------------------------------------------- | --------- |
| Graph proximity (PageRank) | Harbor backup top-1 80% → 40%                                                    | no change |
| Workload / overload cap    | Orbit backup top-1 100% → 0% (1 case; Ali has [24 open items](orbit-offline.md)) | no change |
| Broadcaster detection      | Orbit backup top-1 100% → 0% (1 case; Omar is the broadcaster)                   | no change |
| Goal / due-date importance | Harbor high-item recall 100% → 80%; first item 2/2 → 1/2                         | no change |
| Recency weighting          | **No measurable effect on any of the three orgs**                                | —         |

Orbit's two cases are single cases: they show the component can decide an answer, not a rate.

## Is it stable? ([validation.md](validation.md))

- **Sensitivity:** 26 settings around the defaults (τ, PageRank restart, overload cap) × 3 orgs:
  100% of backups, high-item sets and R6 values unchanged.
- **Repeatability:** 5 runs per org, byte-identical output (sha256), checked in CI.
- **Counterfactuals:** 7 one-input changes move the answer the right way (later due date, goal
  removed, done item, a knower removed or added, more open items, a decline):
  [`tests/validation.test.ts`](../tests/validation.test.ts).

## Can the brief be trusted? ([validation.md](validation.md#adversarial-citations), D19)

A decision is kept only if its source exists, overlaps ≥ 30%, contains every number it states,
and was written by or names any teammate it names. Must-reject fixtures: **8 of 8 rejected**,
0 of 4 faithful decisions lost. The first run was 7 of 8 (a teammate absent from the input
went unchecked); fixed, and the history is kept in the report. Both live PAY-1 briefs keep every
decision. **Live false rejections, fixed in the checker, not the bar:** ORB-13's proposal and
agreement across two comments (D20), names and attribution words counted as content (D20
update), and NREL-4's "v2" and "1 Dec 2026", which live in the page title and status line
(D25). After D25, "v2 = 6 attempts" still fails when 6 is only elsewhere on the page; a known
limit is pinned: a swap between two numbers in the same cited section passes. Live after D25, NREL-4 keeps both decisions; a second known limit: a line citing the v1 page can't use "v2" from the v2 page's title, so the true "v1 was superseded" line is still dropped.

## Does it leak? ([`tests/privacy-path.test.ts`](../tests/privacy-path.test.ts), D13)

Page, issue panel, Confluence byline, plans list, coverage line, stored briefs, Rovo and MCP:
no hidden title, key, reason, citation, brief or count on any surface. Writing this test found
one real leak (plans on hidden work were listed and counted); fixed in `132ddfb`.

## Live, on Atlassian

| Measure                                  | Value                                                                                                                                                                                                                                                                                                                                                                                                                         | Source                                 |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Share of signals from the Teamwork Graph | 77% (134 of 174, 8 Dec)                                                                                                                                                                                                                                                                                                                                                                                                       | [step3-live.md](step3-live.md)         |
| PAY-1 after the backup's completed plan  | F 0.77 → 0.56                                                                                                                                                                                                                                                                                                                                                                                                                 | [step4-live.md](step4-live.md)         |
| One AI brief                             | $0.0158, 3,199 tokens                                                                                                                                                                                                                                                                                                                                                                                                         | [step3-live.md](step3-live.md)         |
| Runs on Atlassian                        | Eligible on development and production                                                                                                                                                                                                                                                                                                                                                                                        | [data-handling.md](data-handling.md)   |
| Scan time on a real site                 | ORB (36 items) about 2 min; NREL (22 items) about 3.5 min, against our 1.5 min estimate. The gap is unexplained until the scan's recorded request count is read; most likely rate-limit waits (fresh-site.md)                                                                                                                                                                                                                 | [fresh-site.md](fresh-site.md)         |
| Orbit on the judge site (live)           | Day 1 (11 Dec): R6 = 1 ✅; R7 = 3 ✅ but removal order ❌; consent, one Jira task, Rovo and privacy ✅; "1 of 2" fragile items ❌ (truth 4), as predicted offline. Day 2 (12 Dec): first read "down 19%" was our own task (fixed, D21); corrected rescan predicted blind 0.77 / down 8%, live **0.78 / down 7%**; Lena's step 4, predicted blind 0.63 / down 22%, live **0.65 / down 20%** (inside ± 0.02 / ± 2, at the edge) | [fresh-site.md](fresh-site.md#results) |
| Team coverage "down X%" on a later day   | ORB **down 20%** since 11 Dec, after a real handover step (12 Dec)                                                                                                                                                                                                                                                                                                                                                            | [fresh-site.md](fresh-site.md)         |
| Usability (people new to the app)        | **pending**                                                                                                                                                                                                                                                                                                                                                                                                                   | [usability-test.md](usability-test.md) |
| Claude via MCP on the production install | **calls pass** (17 Dec, Run 2, [distribution.md](distribution.md) §5); ORB-1 and ORB-2 panels match (S9 closed)                                                                                                                                                                                                                                                                                                               | [judging.md](judging.md)               |

**Why the step-4 prediction landed high (0.65 live vs 0.63).** The model is the frozen engine on
the Orbit fixture with ORB-8's assignee switched from Mei to Lena, dated the same day. Live, ORB-1's
K came out at about 1.24 instead of 1.26: Lena holds about 11% of the knowledge, not 12%, so Mei
kept a little more weight than the model gave her. Our best reading, not yet confirmed from the
scan's raw edges, is that the Teamwork Graph keeps more of Mei on ORB-8 than one assignee edge.
The reassignment can leave her other edges on it (edited, created) at full recency, and the
graph can date Lena's new edge by the item's update rather than the assignment. Lena's comment is
not the cause: comments carry no weight in either. Both numbers were still inside the stated
tolerance.

## Does the "risk dropped" number mean anything? (day 2, D21)

The first day-2 rescan of ORB read **"fragility down 19%"**. We traced the whole drop to our own
write: the handover task Understudy created (ORB-37, assigned to Lena) counted as Lena's
knowledge of ORB-1 and as one more open child. Fixed (D21): items Understudy created (found by
our stored plan record and the label, not the label alone) are never knowledge and never open
children; they still count in the assignee's workload. A test guarantees that creating a plan
never lowers F. The corrected rescan was predicted blind at 0.77 / down 8% and read **0.78 /
down 7%**; the remaining drop is Lena's yes (a 0.5 pledge edge). Only Lena's real work (ORB-8)
moved it further, to 0.65 (predicted 0.63).
