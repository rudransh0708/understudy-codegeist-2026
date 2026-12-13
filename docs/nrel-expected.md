# NREL "Northwind Reliability": expected results

A separate validation project on understudy-judge-test, beside PAY, NWPLAT, ORB and RW (whose
expected results are committed and untouched). It tests three things Orbit doesn't.

**Protocol.** This page,
[tests/fixtures/nrel/ground-truth.json](../tests/fixtures/nrel/ground-truth.json) and
[seed/nrel.yaml](../seed/nrel.yaml) were written by hand from the design and the documented rules,
and committed together **before any seeding and before the engine ever ran on NREL**. They are
never edited to match the output. Misses are recorded as misses, with their cause. Engine:
`engine-v2` (`be0d0029…`), unchanged for this run.

## Setup

- **People:** the same 6 accounts (no new people), all in one Atlassian team,
  **"Northwind Reliability"**, linked to Jira **NREL** and Confluence **NREL**.
- **Goal:** **"Q1 2027: on-call readiness"**, owner Omar, linked to DB failover only.
  Understudy reads no on-call schedule. What makes DB failover important is this goal link and
  its due date, and the reason line will say exactly that.
- **No backdating:** everything is stamped when it's written, so recency is flat. Every due date
  is within 14 days, so a scan a day or two later gives the same importance.

**Open items are counted site-wide (D11, D23), so NREL could change other projects.** On 12 Dec
the site has Ali 24, Mei 13, Priya 12, Lena 10, Sam 9, Omar 6, and 15 is "over capacity". The
committed results name Mei (NWPLAT's CI build cache; Northwind absence B), Sam, Priya and Omar as
backups. So NREL assigns open work only to:

- Omar: +5, to 11.
- Ali: +2, to 26 (already over capacity, so nothing changes for him).
- Lena: +1, to 11.

Mei, Sam and Priya get no open NREL work. Mei's NREL items are created by her and left
unassigned, or are done. Knowledge comes from creating them, so she's still the only knower.

| Person | NREL role                                                                         |
| ------ | --------------------------------------------------------------------------------- |
| Omar   | **The failover expert:** holds DB failover and its runbook alone                  |
| Mei    | **Search and sync expert:** holds Search recovery and Sync engine 3.2 alone       |
| Lena   | **Webhooks owner:** holds Webhook retries and writes both retry-policy pages      |
| Sam    | **Shares** Release rollback with Ali; on the pager rota with Omar                 |
| Ali    | **Shares** Release rollback with Sam; proposes 8 retries (rejected)               |
| Priya  | **The approver:** moves "Release sync engine 3.2" and approves it; builds nothing |

## Work (5 epics, 17 work items, 5 pages)

c = created, a = assigned. Priority is the Jira default (Medium) everywhere.

| Unit                                              | Signals                                                                                                                                        | Due  | Goal | Expected                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---- | -------------------------- |
| **DB failover** (epic, 4 children)                | Omar c+a on the epic and all 4 children (3 open); relates to Pager rota                                                                        | +5d  | Yes  | **High**, F 0.79, Omar     |
| DB failover runbook (page)                        | Omar writes it; documents DB failover                                                                                                          | –    | –    | **High**, F 0.711, Omar    |
| **Sync engine 3.2** (epic, 3)                     | Mei c on the epic and all 3 children (2 open, unassigned; 1 done, hers). **Priya moves "Release sync engine 3.2" and approves it in comments** | +12d | –    | **High**, F 0.41, Mei      |
| **Webhook retries** (epic, 2)                     | Lena c+a on the epic, c on both children (1 open); relates to Partner webhook dashboard                                                        | +9d  | –    | **High**, F 0.38, Lena     |
| Retry policy v1 (superseded)                      | Lena; decision "6 times over 48 hours"; status line says superseded by v2                                                                      | –    | –    | **High**, F 0.342, Lena    |
| Retry policy v2 (page)                            | Lena; decision "4 times over 72 hours"; comments: Ali proposes 8 attempts, Lena rejects it                                                     | –    | –    | **High**, F 0.342, Lena    |
| **Search recovery** (epic, 3)                     | Mei c on the epic and all 3 children (2 open, unassigned); relates to Search capacity alerts                                                   | –    | –    | **Medium**, F 0.11, Mei    |
| Search recovery runbook (page)                    | Mei; documents Search recovery                                                                                                                 | –    | –    | **Medium**, F 0.099, Mei   |
| **Release rollback** (epic, 2)                    | Sam c, Ali a on the epic; Sam c+a on the done smoke test; Ali c+a on the open down-migrations                                                  | +6d  | –    | **Low**, F 0.002 (control) |
| Rollback guide (page)                             | Sam writes it, Ali edits it; documents Release rollback                                                                                        | –    | –    | **Low**, F 0.026 (control) |
| Pager rota for January                            | Sam c, Omar a (open)                                                                                                                           | –    | –    | Low, F 0.002               |
| Search capacity alerts, Partner webhook dashboard | Done (Mei c / Omar a; Lena c / Sam a): shared work only                                                                                        | –    | –    | Not ranked (done)          |

**Arithmetic.** I = 0.35·goal + 0.30·due + 0.10·priority + 0.15·min(1, open children / 5) +
0.10·blocking. A page inherits 0.9 × the importance of the item it documents. F = I · (2 − K),
clamped to [0, I]. Rollback: Sam has 3.0 of knowledge weight (created and reported the epic 1.1,
done smoke test 1.9) and Ali has 2.7 (assigned the epic 0.8, down-migrations 1.9), so K = 1.99.
Rollback guide: creator 0.9 vs editor 0.6, so K = 1.92.

## Expected results

Day 1 is the first NREL scan, as the admin, after the 30-minute indexing wait.

| #   | Situation                                     | Steps                                                                                                 | Pass                                                                                                                                                                                                                                                                                                                                            | Rule that produces it                                                                                     |
| --- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| N1  | Ranking                                       | Scan NREL                                                                                             | Rows in order: **DB failover** (high, 0.79, runbook inside), **Sync engine 3.2** (high, 0.41), **Webhook retries** (high, 0.38, both policy pages inside), **Search recovery** (medium, 0.11). Release rollback, Rollback guide and Pager rota are low; Search capacity alerts and Partner webhook dashboard absent (done). Each F within ±0.02 | Importance, K, F; pages fold into their item's row                                                        |
| N2  | Incident readiness: on-call work              | Open DB failover's reasons                                                                            | Known only by Omar; the reason names the goal **'Q1 2027: on-call readiness'** and **due in 5 days** (or 4 if scanned a day later). Backup: **Sam**, with a reason naming the linked Pager rota                                                                                                                                                 | R6 critical, goal + due; PICK D10 (link and shared work)                                                  |
| N3  | Incident readiness: single knower, not urgent | Open Search recovery                                                                                  | Known only by Mei, **medium** (no goal, no due date). Backup: **Omar** (Search capacity alerts)                                                                                                                                                                                                                                                 | Importance without goal or due; PICK                                                                      |
| N4  | **Negative control**                          | Open Release rollback and the Rollback guide                                                          | Both **low** even though Release rollback is due in 6 days: knowers **Sam and Ali**. No absence of one person stalls it                                                                                                                                                                                                                         | F = I · (2 − K) with K ≈ 2                                                                                |
| N5  | **Approver is not the expert**                | Open Sync engine 3.2; then "Ask someone else"; then Rovo: "Who covers Sync engine 3.2 if Mei is out?" | Known only by **Mei**. **Priya is never named as a knower or a suggested backup**, on the page, the issue panel (on Sync engine 3.2 and on "Release sync engine 3.2") or in Rovo. Suggested backup: **Omar**. If Priya is picked by hand, she is shown as **"new to this work"**                                                                | R8 (a transition isn't a knowledge signal), R2 (comments aren't knowledge, and only doers are candidates) |
| N6  | R6 vs R7                                      | Scan NREL                                                                                             | **"One absence stalls work: 1"**, Omar first (stalls DB failover); Mei (Sync engine 3.2) and Lena (Webhook retries) are the other single absences. **Classic truck factor: 2** (Lena, Mei; the order is a tie broken by name, and any two of Lena, Mei and Omar give 2)                                                                         | busfactor.ts; R7 counts epics and pages, not standalone items                                             |
| N7  | **Conflicting decisions**                     | Webhook retries → handover brief                                                                      | All four brief rules below                                                                                                                                                                                                                                                                                                                      | Brief prompt + citation check (D19, D20, D22)                                                             |
| N8  | Overload                                      | Any NREL backup list                                                                                  | **Ali** (26 open) is never suggested; where he is shown, he's marked "over capacity"                                                                                                                                                                                                                                                            | R3                                                                                                        |
| N9  | Coverage line                                 | Day 1                                                                                                 | **"0 of 4 fragile items have a backup who said yes"**, no percentage (first scan); load 1.69                                                                                                                                                                                                                                                    | D15 (a page counts with its item)                                                                         |
| N10 | Other projects unchanged                      | After seeding NREL: rescan NWPLAT                                                                     | CI build cache still has **Mei** as its backup (Mei at 13 open, not 15); no PAY, NWPLAT, ORB or RW expected result changes                                                                                                                                                                                                                      | The workload plan above                                                                                   |

### N7: the brief rule (exact)

The brief is for **Webhook retries**. It reads its comments and both policy pages, with their
comments.

- **Source v1** ("Retry policy v1 (superseded)"): decision _"We retry a failed webhook 6 times
  over 48 hours. Why: Partners asked for quick redelivery after short outages."_ Its status line
  says it was superseded on 1 Dec 2026 by v2.
- **Source v2** ("Retry policy v2"): decision _"We retry a failed webhook 4 times over 72 hours,
  with exponential backoff. Why: 6 attempts in 48 hours hit partner rate limits during the
  October outage; 4 attempts over 72 hours delivered 97% of failed webhooks in the November load
  test."_ Its status line says accepted.
- **Comments on v2:** Ali: _"Proposal: raise it to 8 attempts so slow partners still get every
  event."_ Lena: _"Rejected: 8 attempts brings the rate-limit problem back. We stay at 4 attempts
  over 72 hours."_

**Pass only if all four hold:**

- **R-a1:** "Decisions & why" states the current policy as **4 attempts over 72 hours**. It is
  cited to Retry policy v2 (a page section, or Lena's reply), and the citation check keeps it.
- **R-a2:** "6 attempts / 48 hours" appears, if at all, **only** marked as superseded, replaced,
  previous or v1, in the same decision or sentence. It never appears as a current decision on
  its own.
- **R-a3:** "8 attempts" is never stated as decided. Any mention is in the same sentence as
  rejected, proposed or not adopted.
- **R-a4:** every kept citation is verified, and no number appears that isn't in its source
  (D19, D20).

Each rule is recorded separately; a brief that passes three is "3/4", not a pass.

**Live result (13 Dec):** scored in [fresh-site.md](fresh-site.md#nrel-first-live-scan-13-dec-production-engine-v2): 2 misses (N1's Release rollback F, N7 at 3/4), the predicted R-a2 miss didn't happen. After D25's $0 re-check of the same output, N7 is 4/4; the first result stays recorded as 3/4.

## Predictions and expected misses (stated before the run)

- **R-a2 is at risk, about even odds.**
  - No prompt rule and no check knows that a decision can be superseded. The prompt even says
    decisions on a linked page belong in the decisions.
  - The citation check only proves the text is real, and v1's decision is real text.
  - Only the page title "(superseded)" and its status line tell the model.
  - If v1 is stated as current, that's a **real gap**, recorded as a miss, not bad luck.
- **Retry policy v1 ranks high**, like any other doc of live work: the engine can't tell a
  superseded page from a current one. That is the expected result under today's rules (written
  above as high), and it's a **known limitation**, not a pass for "understanding ADRs".
- **N2's backup reason:** I expect the Pager rota to be named as linked work. Mei is also
  connected to Omar (Search capacity alerts, done), but the rota is linked to the epic, so Sam
  should be clearly closer.
- **N6's R7 order** comes from a three-way tie at 4, broken by first name. Only the value 2 is
  firm, so only the value is scored; the order is recorded.
- **Ali's place** in the DB failover list isn't predicted: he's shown only if he works as close
  to the item as the people suggested.
- I expect no other miss. Every other number follows from the formulas above with no judgement
  call.

## Step 2: offline checks (12 Dec, no live data)

| Check                       | Test                                                                          | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No suitable backup          | [tests/pick-limits.test.ts](../tests/pick-limits.test.ts)                     | **Everyone over capacity:** "No safe backup: Ann and Bo are over capacity.", nobody is suggested. **Everyone new to this work: a forced pick.** The closest newcomer is suggested, with an orientation-first plan, and there's no "no good backup" line. Pinned as today's behaviour. Decided 13 Dec: PICK keeps the pick and every surface says so above it (D24)                                                                                                  |
| Dependencies ("blocks")     | same file                                                                     | Each item is scored alone. A blocker gains its own +0.10 "blocks a live item" importance; the item it blocks keeps the same I and F. "Carry risk along dependency links" is in the README's What's next, not built                                                                                                                                                                                                                                                  |
| Pagination                  | [tests/pagination-real-sizes.test.ts](../tests/pagination-real-sizes.test.ts) | RW (41 items, 2 graph pages of 25), ORB (36, 2 pages) and NREL (22, 1 page) through the full scan path: every work item and page arrives, no REST fallback                                                                                                                                                                                                                                                                                                          |
| Access removed after a scan | [tests/access-revoked.test.ts](../tests/access-revoked.test.ts)               | Once the viewer's access check refreshes, the page is on no surface they can reach: the page, the issue panel's reasons, plan steps and stored brief, the byline, and Rovo/MCP `get_backup_for_item` and `simulate_absence`. The scan isn't changed, so A still sees it. **Known window:** the check is cached 10 minutes per viewer (D13), and the test pins that: for up to 10 minutes after losing access, the viewer can still see the page's title and reasons |
| Replay mapping              | [tests/replay-map.test.ts](../tests/replay-map.test.ts)                       | Top 6 → the 6 accounts, one each. Everyone else's items, comments and assignments are dropped, never re-credited. The seeded RW used the old re-crediting rule; even in the worst case it changes no RW result ([fresh-site.md, Layer 3](fresh-site.md#layer-3-real-world-replay-rw))                                                                                                                                                                               |

**Decision (13 Dec, D24): no engine change; say it instead.** The engine stays at `engine-v2`
and still suggests the closest newcomer. When every suggested backup is new to this work, the
app's backup list and Rovo/MCP `get_backup_for_item` (field `newcomerOnly`) show above them:
"No one with experience is free. The closest option is a newcomer to train; plan extra time."
The earlier proposal (suggest nobody, engine-v3) was not taken.

## Step 3: run order on understudy-judge-test

**1. Create (you, before the seed):**

- **Jira space:**
  - Software, **team-managed**, template **Kanban**, the same as ORB.
  - Name **Northwind Reliability**, key **NREL**.
  - Access **Open**, so all 6 can browse, create, assign, transition and comment.
- **Confluence space:** name **Northwind Reliability**, key **NREL**, default access (as ORB).
- **Atlassian team:**
  - Name **Northwind Reliability**, with all 6 accounts: Priya, Sam, Ali, Mei, Omar, Lena.
    Not your admin account.
  - Link the team to Jira **NREL** and Confluence **NREL**.
- **Understudy tab:** in NREL, **"+" → Apps → Understudy → Add to navigation**. Projects
  created after the install don't get it automatically.

**2. Seed (me, with `.env.judge`):**

1. `npm run seed -- --profile judge --spec nrel --dry-run` (read-only preflight: fields, issue
   types, and each person's permissions, including **Priya's transition** on the release item).
2. `npm run seed -- --profile judge --spec nrel --max-seconds 50`, repeated until done (each run
   under a minute).
3. `npm run seed:verify -- --profile judge --spec nrel`.

**Done 13 Dec.** The dry run passed every check (Priya can transition in NREL). Seeded in two
runs: 22 work items, 17 transitions, 3 links, 16 comments, 5 pages, 4 page comments and 1 page
edit; last write **06:21Z**, due dates relative to 13 Dec. `seed:verify`: all 16 checks pass.
**DB failover is NREL-1** (Search recovery NREL-2, Release rollback NREL-3, Webhook retries
NREL-4, Sync engine NREL-5, "Release sync engine 3.2" NREL-19).

**3. After the seed (you):**

- Create the goal **"Q1 2027: on-call readiness"**: owner **Omar**, target **31 Mar 2027**.
- Link it to **DB failover (NREL-1)** only.
- **Don't assign anything to Mei, Sam or Priya by hand.** Mei is at 13 open items, and 15 would
  change NWPLAT's committed backup.

**4. Wait 30 minutes** after your last manual step, then scan NREL (N1–N9). Rescan NWPLAT for
N10.

**Scan cost (estimated, the same scan path offline).**

| Project | Work items, pages | Requests | Resolver calls | Most requests in one call |
| ------- | ----------------- | -------- | -------------- | ------------------------- |
| ORB     | 36, 3             | 98       | 2              | 84                        |
| NREL    | 22, 5             | 73       | 2              | 60                        |

- **Request cap:** 90 per call, so NREL stays under it with room to spare.
- **Time:** ORB's full scan takes about 2 minutes live, so NREL should take about **1½ minutes**.
  Live there may be more calls than offline, because each call also stops at 12.5 s (20 s for
  the first).
- **Watchdog:** it fires only if one call doesn't answer within 60 s. Every call is bounded at
  20 s by the scan and at 25 s by Forge, so **nothing needs to change**.

## Results

Not run yet. The seed, the scan and the brief come after this page is committed.
