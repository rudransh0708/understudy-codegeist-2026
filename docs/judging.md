# Judging map

Codegeist 2026 has five criteria at 20% each, plus three bonus prizes. Judges install the app
from a sharing link on **their own site** (no Northwind data, maybe little data) and watch a
≤ 5 min video. This table maps each criterion to the evidence we show. It is the checklist
for release (Step 5 Part F): every row needs its evidence before `v1.0.0`.

**Success test.** A judge with no context installs Understudy on their own site and within 60
seconds understands what it does, sees it work on their data (or the clearly labelled sample),
hits no errors, no jargon and no empty screens, and reaches every feature without
instructions.

Status: ✅ done · 🟡 in progress · ⬜ to do.

## Technological implementation

"A genuine, working, non-trivial implementation when tested, not a shallow wrapper or a single
hardcoded demo path."

| Evidence                                                                                            | Where                                                                                                  | Status |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------ |
| Engine: recency-weighted knowledge, K = 1/Σs², fragility, R6 vs R7, personalized PageRank           | `src/engine/`, README "How it works"                                                                   | ✅     |
| Eval vs the ground truth in CI (FIND, PICK, briefs, writes)                                         | [evaluation.md](evaluation.md), `npm run eval`                                                         | ✅     |
| Eval vs simple baselines (assignee, most active, number of assignees)                               | [evaluation.md](evaluation.md) "Baselines": same candidate pool as Understudy; ties reported           | ✅     |
| Judge-site matrix: empty, tiny, no Teams, Jira-only, large, partial permissions, graph/AI/Rovo off  | `tests/judge-sites.test.ts`, [golden-matrix.md](golden-matrix.md); large case simulated at 300 ms/call | ✅     |
| A second, non-Northwind synthetic org in the eval                                                   | [evaluation.md](evaluation.md) "Harbor Logistics": ground truth committed blind (`e36b3ba`)            | ✅     |
| Golden matrix: degraded scan, rate limits, consent decline/expiry, duplicate plan, Jira write retry | [golden-matrix.md](golden-matrix.md), checked by `tests/golden-matrix.test.ts`                         | ✅     |
| Rate-limited scans resume instead of failing                                                        | `tests/scan-job.test.ts` (429 storm), [step4-live.md](step4-live.md)                                   | ✅     |
| Live parity and live runs on the demo site                                                          | [parity.md](parity.md), [step3-live.md](step3-live.md), [step4-live.md](step4-live.md)                 | ✅     |
| Tests and coverage numbers                                                                          | 313 tests; engine lines 98.6%, branches 88.5% ([quality-bar.md](quality-bar.md))                       | ✅     |
| Fresh-site test by an outside tester                                                                | Part D                                                                                                 | ⬜     |
| Video beat: "works on any site" (fresh site → sample → live scan)                                   | [video-script.md](video-script.md)                                                                     | ⬜     |

## Design

"A complete, coherent product experience, not just a technical proof of concept."

| Evidence                                                                  | Where                                                                                    | Status |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------ |
| First-run welcome with 3 guided steps; "How it works" to reopen           | Understudy page                                                                          | ✅     |
| Plain language (Fragility, "People who really know this"), maths on hover | every surface                                                                            | ✅     |
| Item panel as a side panel; tab counts; nothing more than 2 clicks away   | Understudy page: item panel in a modal, tab counts                                       | ✅     |
| One look across the Jira page, issue panel, Confluence byline and Rovo    | screenshots                                                                              | ⬜     |
| Every error, empty and loading state says what happened and what to do    | `ErrorNote` on every screen (plain sentence + Details); readiness notes; audit in Part D | 🟡     |
| Sample mode on first open, one click to and from your own scan            | Understudy page; `tests/sample-mode.test.ts`, `tests/visibility.test.ts`                 | ✅     |
| Usability test script, run with 2–3 people                                | [usability-test.md](usability-test.md): script done, sessions in Part D                  | 🟡     |

## Potential impact

"A credible, specific case for solving a real problem for a real audience, and the solution
addresses it based on what's demonstrated."

| Evidence                                                                | Where                                 | Status |
| ----------------------------------------------------------------------- | ------------------------------------- | ------ |
| The problem and audience (software teams: absences, on-call, attrition) | README "The problem", Devpost         | 🟡     |
| Industry statistics with sources (to be researched, never invented)     | README placeholders                   | ⬜     |
| Quotes from 2–3 users                                                   | README, Devpost                       | ⬜     |
| Measured outcome: a completed handover lowers PAY-1 0.77 → 0.56 live    | [step4-live.md](step4-live.md), video | ✅     |

## Innovation

"Creative and novel, and differs from existing concepts."

| Evidence                                                                             | Where                                                                                  | Status |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ------ |
| "One absence stalls work" (R6) vs the classic truck factor (R7)                      | README, video 0:25                                                                     | ✅     |
| "Why not just ask an AI?": computed, explained, consented, cited, acted on, measured | README, Devpost                                                                        | ⬜     |
| Comparison with existing approaches (Jira fields, profiles, page owners, AI chat, …) | README                                                                                 | ⬜     |
| Baselines beaten in the eval                                                         | [evaluation.md](evaluation.md): FIND beats (iii) on both orgs; PICK ties (i) on Harbor | 🟡     |

## Presentation

"The video clearly demonstrates the project working end-to-end; the pitch says what problem,
who it's for, why it matters; easy to follow."

| Evidence                                             | Where                              | Status |
| ---------------------------------------------------- | ---------------------------------- | ------ |
| ≤ 4:00 storyboard, each beat tied to a criterion     | [video-script.md](video-script.md) | ⬜     |
| README for judges: pitch, GIF, "try it in 3 minutes" | README                             | ⬜     |
| Devpost draft                                        | [devpost.md](devpost.md)           | ⬜     |
| 7 screenshots with captions                          | README, Devpost                    | ⬜     |

## Who sees whose scan (D13)

Once anyone has scanned a project, every viewer of that project sees that scan, filtered to
what they can open: hidden items appear only as counts ("includes N items you can't open"),
never as titles, keys, reasons, citations or briefs. Before any scan, the labelled sample is
the default; "View sample" switches back at any time. Tested in `tests/visibility.test.ts` and
judge-site case (f).

## Bonus prizes

| Prize                           | Evidence                                                                                    | Status |
| ------------------------------- | ------------------------------------------------------------------------------------------- | ------ |
| Best Teamwork Graph integration | Curated queries as the user, graph share % on every scan, D3 fallback log                   | ✅     |
| Best Agents                     | Rovo agent, 3 actions (one CREATE with confirm), the `understudy-absence-planning` skill    | ✅     |
| Best MCP                        | `rovo:mcp` with `get_backup_for_item` and `simulate_absence`; Claude Code test (S9, Part D) | 🟡     |
