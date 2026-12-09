# Step 4 live checks

The Step 4 surfaces on the demo site, run in the browser: the lead's account, plus Sam's own
login for consent. Expected values come from the ground truth ([evaluation.md](evaluation.md)).
Versions v6.0.0 → v6.4.0 on development; every one checked was eligible for Runs on Atlassian
([data-handling.md](data-handling.md#runs-on-atlassian-eligibility)).

## Part A: the one major upgrade (v6.0.0, 8 Dec)

| Check                 | Expected                                                             | Live                                              | Result   |
| --------------------- | -------------------------------------------------------------------- | ------------------------------------------------- | -------- |
| Scopes                | `read:page:confluence`, `read:comment:confluence`, `write:jira-work` | v6.0.0 deployed with these three, no other scope  | **PASS** |
| Eligibility           | Eligible                                                             | v6.0.0 eligible                                   | **PASS** |
| Graph and seed        | Graph probes pass; Northwind intact                                  | Graph 3/3, Northwind 18/18                        | **PASS** |
| Page comments in FIND | Lena a broadcaster, as the ground truth says                         | Page comments read; Lena flagged as a broadcaster | **PASS** |

## Parts B–F: surfaces, briefs, the Jira handover, Rovo (9 Dec)

| Check                 | Expected                                                 | Live                                                                                                                                                               | Result   |
| --------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| Absence simulator     | Priya out → PAY-1 stalls, its design doc folded under it | One card, the doc folded in; headline "1 item stalls with 1 linked doc" (kept as worded)                                                                           | **PASS** |
| Issue panel           | The item view on the Jira issue, readable when narrow    | PAY-1 panel stacked in the narrow layout, with the fragility label                                                                                                 | **PASS** |
| Confluence byline     | Badge on the design page                                 | Badge shown on the design page                                                                                                                                     | **PASS** |
| Brief cites the page  | A decision cited to a page section                       | PAY-1 brief, 3,279 tokens, $0.0169; the retry cap cited to `5505025#3`; recorded as the live page fixture for CI                                                   | **PASS** |
| Page comments         | Real comment text in the brief                           | Fetched live with `atlas_doc_format` (blank ones listed as not included)                                                                                           | **PASS** |
| The one write in Jira | One confirmed Jira item, never a duplicate               | PAY-41 created as the user; a second plan the next day: "Plan saved · Jira task PAY-41 (the open handover from an earlier plan, linked)"; 12-08 and 12-09 → PAY-41 | **PASS** |
| Older plans           | A plan without a Jira item can get one, once             | Plans list: "Not in Jira yet · Create in Jira", behind a confirm                                                                                                   | **PASS** |
| Consent → trained     | Sam marks the plan done as himself                       | Sam "trained"                                                                                                                                                      | **PASS** |
| Rovo (S7)             | Actions read the graph as the user                       | `liveCheck` graph ok                                                                                                                                               | **PASS** |

Fixed during these checks (a–e): live page comment bodies; a confirm before "Create in Jira";
no duplicate across days (the handover label `understudy-handover-<item>-<backupHash>`); the
narrow issue panel; the doc folded into its item's simulator card.

## Part G: "Ask someone else" (v6.3.0, 9 Dec)

| Check                | Expected                                                 | Live                                                                                                                                                                                                      | Result   |
| -------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Picker scope         | Team and linked teams; never a knower                    | PAY-1: Ali, Lena, Mei, Omar, Sam; Priya (the knower) excluded                                                                                                                                             | **PASS** |
| New to this work     | Labelled, with an orientation-first plan from real items | Lena: "new to this work · no linked or shared work in the graph yet · same team · 0 open items"; 5 steps: brief + design doc → Priya's comments → shadow Priya on PAY-10 → PAY-9 with review → own PAY-12 | **PASS** |
| Over capacity        | Warning plus a second confirm                            | Ali: "over capacity: 16 open items", warning button, then "Ask someone over capacity? … Ask anyway?"                                                                                                      | **PASS** |
| Rovo, a named person | Proximity, workload, new to this work, honestly          | "Could Mei cover PAY-1?" → Proximity low, new to this work, consent not asked; noted the degraded 12-09 scan was not used                                                                                 | **PASS** |

## Final rescan after "Mark plan done" (v6.4.0, 9 Dec ~10:35Z)

The first attempt at 09:57Z was degraded (Northwind 16/18); the graph then came back. On
v6.3.0 a good rescan showed PAY-1 at "high 0.77 · was 0.77": training lowered the item's own
F (0.77 → 0.56), but the folded design doc stayed Priya-only and held the row up. Four fixes
followed in v6.4.0 (D10, D11): consent edges also cover the docs the plan has the backup read,
"was X" only when the value changed, one source of open items, one "new to this work" rule.

| Check                       | Expected                                                      | Live (v6.4.0, scored 2026-12-09)                                                                                            | Result   |
| --------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------- |
| PAY-1 after Sam's training  | The row's F drops; Priya no longer the only knower of the doc | "high 0.56 · was 0.77", K 1.34; "+ linked doc · Retry backoff design · Sam, Priya · F 0.02"; panel "F 0.77 → 0.56 · K 1.34" | **PASS** |
| PAY-3 after Sam's pledge    | The runbook's F drops                                         | F 0.05                                                                                                                      | **PASS** |
| R6 / R7                     | R6 = 1; R7 = 3                                                | R6 = 1; R7 = 3, now "Priya, Sam, Ali" (Sam gained knowledge)                                                                | **PASS** |
| One count of open items     | Same number in the panel and Rovo                             | Mei 6 in both; Sam 8                                                                                                        | **PASS** |
| One "new to this work" rule | Suggested people labelled like hand-picked ones               | Omar and Mei: "not asked · new to this work" in the suggestions                                                             | **PASS** |
| Eligibility                 | Eligible                                                      | v6.4.0 eligible                                                                                                             | **PASS** |

## Open for Step 5

- **A rescan can fail under rate limiting (high priority).** The first full rescan after the
  v6.4.0 deploy stopped at "48 of 49 items · batch 3 · 102 requests" with "Something went
  wrong · 3 batches in a row fetched nothing"; the same rescan a minute later succeeded.
  Likely cause: rate-limit waits use up each batch's time budget, so batches end with nothing
  fetched and the empty-batch guard aborts. Fix in Step 5: a batch that only waited does not
  count as empty; keep resuming while making progress or while asked to wait, up to a total
  time cap; show "Atlassian is rate-limiting us, resuming in N s…" and keep the last good scan
  visible, never a raw error; with a test. **Fixed in Step 5 Part A** (D1 note): a batch that
  only waited is not empty; the scan pauses for the server's Retry-After (shown as a
  countdown) and resumes, for up to 10 minutes of continuous waiting; a 429 in Jira REST ends
  the batch the same way, and one before the scan starts is retried. Tested with a 429 storm
  at the end of a scan (`tests/scan-job.test.ts`).
