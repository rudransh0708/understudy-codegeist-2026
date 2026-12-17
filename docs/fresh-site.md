# Fresh-site judge test (Step 5 Part D)

A judge's path on a site like a judge's: a new free Atlassian Cloud developer site,
**understudy-judge-test.atlassian.net**, with Understudy **production 2.1.0** installed from the
sharing link on Jira and Confluence. The site has Rovo (10 Dec). This test checks every claim
the app makes, not only that it installs.

**Protocol.** The expected results below, and
[tests/fixtures/orbit/ground-truth.json](../tests/fixtures/orbit/ground-truth.json), were
written from the design and the documented rules, and committed **on their own, before any
seeding or engine run** (as with Harbor). Every miss is reported with its cause. The engine is
not tuned to pass: it is frozen at the tag `engine-v1` before the Orbit run, and its hash is
recorded here.

| Engine freeze | Value                                                                                                                                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tag           | `engine-v1` (11 Dec, before any engine run on Orbit)                                                                                                                                                                                                                                                                              |
| Engine hash   | `f148e2cac7b43adb272bbf00ef9231b553296e8a1d7360811dfce9281ef01fde` (`npm run engine:hash`: sha256 over `src/engine`)                                                                                                                                                                                                              |
| Check         | `git diff engine-v1 -- src/engine` is empty when the Orbit results are recorded; if not, the results say which engine they used                                                                                                                                                                                                   |
| Tag (12 Dec)  | `engine-v2`: engine-v1 plus D23 only (open items site-wide or "unknown", never the scanned spaces' count; `ports.ts`, `types.ts`, `snapshot.ts`, `pick.ts`)                                                                                                                                                                       |
| Engine hash   | `be0d00295bf0ce53a3838251bc1219df0eb7066a7f214c216c4373fe308d2be3`                                                                                                                                                                                                                                                                |
| What moved    | No number. Both golden matrices, `npm run eval`, `npm run validation` (ablation, sensitivity, repeatability), `npm run orbit` (41/46, 5 misses) and the blind predictions give exactly the engine-v1 results: fixtures and scans stored before D23 keep the old workload rule, and the new rule only applies to a live graph scan |

## Three layers

| Layer | Project                    | What it proves                                                                                    | Ground truth           |
| ----- | -------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------- |
| 1     | **ORB** "Orbit"            | Nine deliberate situations: each one claim of the app, set up on purpose, with a checkable result | Yes, written before    |
| 2     | ORB, beside Northwind      | The same 6 people with different roles: knowledge is judged per item, not per person              | Yes, written before    |
| 3     | **RW** "Real-world replay" | The structure of ~60 days of a real public repo: the engine is sensible, stable and measured      | None (sanity criteria) |

Layers 1 and 2 are one seed: Orbit's team is the 6 Northwind accounts (7 seats with you), and
Northwind (PAY, NWPLAT, NWP) is seeded on the same site, so the role swap and the site-wide
workload are real.

## Layer 1: Orbit

**Team.** One Atlassian Team, **Orbit**, with the 6 accounts. One Goal, **"Q1 2027: offline-first
mobile app"**, linked to Offline sync only. Jira project **ORB**, Confluence space **ORB**.
No backdating: Jira and Confluence stamp everything with the time it is written, so all edges
are a few days old and recency is flat (no expected result depends on it).

| Person | Northwind role (unchanged)   | Orbit role                                                                                        |
| ------ | ---------------------------- | ------------------------------------------------------------------------------------------------- |
| Mei    | Platform engineer            | **The expert**: holds Offline sync alone                                                          |
| Ali    | Payments, overloaded (16)    | Push notifications; shares Conflict resolution UI with Mei; best-placed backup, **over capacity** |
| Sam    | Payments engineer            | Local cache (with Mei), several small tasks; the first eligible backup                            |
| Lena   | PM, **the broadcaster**      | **A builder**: Release pipeline, Analytics events, the release checklist                          |
| Priya  | Billing retries' only knower | **The newcomer**: one small task of her own, nothing shared with Mei                              |
| Omar   | Platform lead (builds)       | **The broadcaster**: comments on 26 of 36 items, builds none                                      |

**Work (36 items, 3 pages).** c = created, a = assigned. Priority is the Jira default (Medium)
everywhere. Due dates are relative to the seed day.

| Unit                                | Signals                                                                                                                                                                                                                                            | Due  | Goal | Expected                    |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---- | --------------------------- |
| **Offline sync** (epic, 5 children) | Mei c+a on the epic and all 5 open children; links "relates to" Push notifications                                                                                                                                                                 | +8d  | Yes  | **High**, F 0.85, Mei only  |
| Offline sync design (page)          | Mei writes it; documents Offline sync; holds decision 1                                                                                                                                                                                            | –    | –    | **High**, F 0.765, Mei only |
| Push notifications (epic, 3)        | Ali c+a on epic and children                                                                                                                                                                                                                       | –    | –    | **Medium**, F 0.14          |
| Partner push terms (page)           | Ali writes it; documents Push notifications; **view-restricted so Priya can't open it**                                                                                                                                                            | –    | –    | **Medium**, F 0.126         |
| Conflict resolution UI (epic, 2)    | Epic c Mei, a Ali; one child Mei c+a, one Ali c+a                                                                                                                                                                                                  | +12d | –    | Low (K = 2)                 |
| Local cache (epic, 2)               | Sam c+a on epic and one child; Mei c+a on the other child                                                                                                                                                                                          | –    | –    | Low (K 1.8)                 |
| Release pipeline (epic, 2)          | Lena c+a on epic and one child; Sam c+a on a **done** child                                                                                                                                                                                        | –    | –    | Low                         |
| Analytics events (epic, 3)          | Lena c+a on epic and one child; Sam c+a on two **done** children                                                                                                                                                                                   | +10d | –    | Low (K = 2)                 |
| App store launch (epic, 3), Done    | Mei c+a on the epic; children Mei, Sam, Lena, all done                                                                                                                                                                                             | –    | –    | **Not ranked** (done)       |
| Release checklist (page)            | Lena writes it, Sam edits it once                                                                                                                                                                                                                  | –    | –    | Low                         |
| 9 standalone tasks                  | Accessibility audit (Priya c+a); Beta feedback form, Settings copy, Store screenshots (Lena c+a); Tablet layout (Ali c+a); Font licence renewal, Onboarding tour (Sam c, unassigned); Crash triage rota (Sam c, Lena a); Deep links (Sam c, Ali a) | –    | –    | Low (F ≤ 0.05)              |

**Comments (~60).** Omar: one comment on each of 26 items (72%), and nothing else. The other
~34 are by people already on the item (they never change K: comments are not knowledge), plus
decision 2. Decisions, word for word:

1. Page "Offline sync design", by Mei: _"We sync in the background every 5 minutes, not in real
   time, because keeping a socket open cost 9% of battery a day in the beta."_
2. Comment on Offline sync, by Mei: _"Decided: conflicts resolve per field, last writer wins, not
   per record, because support saw 40 lost edits a week with per-record merges."_

**Open items** (site-wide, with Northwind): Ali 16 + 8 = **24** (over the cap of 15), Priya
11 + 1 = 12, Sam 7 + 2 = 9, Lena 0 + 8 = 8, Mei 6 + 8 = 14, Omar 6.

### Expected results

You scan as the admin unless a row says otherwise. Day 1 is the first scan; day 2 is any later
day.

| #   | Situation                      | Steps                                                                        | Pass                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | R6 vs R7                       | Day 1: scan ORB                                                              | **"One absence stalls work: 1"** (Mei; stalls Offline sync). **Classic truck factor: 3** (Sam, Lena, Mei). The two differ because the classic count asks how many people must leave before most of the work is orphaned; Sam and Lena touch more things, but only Mei alone holds goal work due in 8 days. Ranked: Offline sync, then its design page, then Push notifications and Partner push terms (medium); all else low; App store launch absent |
| 2   | Broadcaster                    | Day 1: open Offline sync's reasons                                           | Omar is never a knower or a candidate. The reason line says **"Omar only commented, as on most of the team's work"**. Lena is not flagged anywhere in ORB                                                                                                                                                                                                                                                                                             |
| 3   | Decision in a page + a comment | Day 1: Offline sync → handover brief                                         | "Decisions & why" has both decisions: **5 minutes, not real time, 9% battery** cited to the design page section, and **per field, last writer wins, 40 lost edits a week** cited to Mei's comment. Every citation verified; no number appears that isn't in its source                                                                                                                                                                                |
| 4   | Overload                       | Day 1: Offline sync → backup                                                 | **Ali** is listed first as **"over capacity"** (24 open items) and is not picked; **Sam** is the suggested backup, with a reason naming shared work (Local cache)                                                                                                                                                                                                                                                                                     |
| 5   | Newcomer                       | Day 1: Offline sync → Ask someone else                                       | **Priya** is listed as **"new to this work"**, last; never suggested for any ORB item                                                                                                                                                                                                                                                                                                                                                                 |
| 6   | Consent                        | Ask Sam; as Sam, Requests for me → **No**. Then ask Lena; as Lena → **Yes**  | After the decline Sam is no longer offered for Offline sync (30 days) and **Lena** is suggested. Lena's yes is recorded. Day 2 rescan: Offline sync's F is **lower than day 1** (about 0.77, still high: one pledge against Mei's ten edges) and the design page drops further (the plan has Lena read it)                                                                                                                                            |
| 7   | Duplicate guard                | As the admin: Create handover plan → confirm, then again                     | Exactly **one** Jira child task under Offline sync (label `understudy-plan-…`); the second attempt says "already done" and writes nothing                                                                                                                                                                                                                                                                                                             |
| 8   | Privacy                        | As **Priya**: open ORB's Understudy page, Push notifications, Rovo not used  | Partner push terms is absent: no title, no citation, no brief from it. The page says **"Some items you can't open are left out."** (no exact count). Push notifications shows, but its brief is not offered. Her coverage line has no percentage                                                                                                                                                                                                      |
| 9   | Coverage line                  | Day 1 after the yes and the plan; day 2 full rescan                          | Day 1: "1 of 4 fragile items have a backup who said yes · 1 handover plan in progress" (no percentage). Day 2: the same plus **"fragility down X% since <day 1>"**, X ≥ 10 (load 1.881 on day 1; X is recorded, not predicted)                                                                                                                                                                                                                        |
| 10  | Issue panel                    | Day 1: open Offline sync in Jira                                             | The panel shows what the page shows: high, known only by Mei, backup Sam (Ali over capacity)                                                                                                                                                                                                                                                                                                                                                          |
| 11  | Byline                         | Day 1: open "Offline sync design" in Confluence                              | The byline badge says it is known only by Mei; opening it shows the same item view                                                                                                                                                                                                                                                                                                                                                                    |
| 12  | Rovo (one question; credits)   | Day 1, **before** step 6: "Who covers Offline sync if Mei is out next week?" | Answers from **your ORB scan**, not the sample: Offline sync (and its design page) stall; Ali is over capacity; **Sam** can cover, with a reason; no score for a person                                                                                                                                                                                                                                                                               |

## Layer 2: same people, different roles

| Check                  | Pass                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Mei                    | Supporting in Northwind; Orbit's only knower of its top item                                                                                   |
| Priya                  | Billing retries' only knower in PAY; in ORB, "new to this work" and last for Offline sync. **No PAY item, page or decision in any ORB result** |
| Lena                   | Broadcaster in PAY; in ORB a builder, never flagged                                                                                            |
| Omar                   | Builds in NWPLAT; ORB's broadcaster                                                                                                            |
| Intended cross-project | Open items are site-wide by design (D11): Ali is over capacity in ORB because of PAY                                                           |
| Northwind unchanged    | After the Orbit seed, `npm run verify -- --profile judge` on Northwind stays 18/18, and a PAY scan matches the Northwind ground truth          |

## Layer 3: real-world replay (RW)

The **structure** of ~60 days of issues and pull requests from one small, active, permissively
licensed public GitHub repo: who opened each, who was assigned or wrote the fix, who commented,
when, and the labels. **No titles or text**: items get neutral generated titles ("Work item
17"). Contributors are mapped to the 6 accounts by activity rank (most active → account 1); no
usernames are written in this repo. Seeded **after** the Layer 1 scans, with most items Done, so
it does not change ORB's workloads.

| Field       | Value                                                                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Repo        | [pallets/click](https://github.com/pallets/click): small, active (pushed 10 Dec), no bots in the window                                         |
| Licence     | BSD-3-Clause. Only structure is taken; no text is copied                                                                                        |
| Date window | Issues and pull requests created **12 Oct – 10 Dec 2026** (60 days), fetched 11 Dec                                                             |
| Mapping     | Activity rank (items opened + comments): rank 1 → account 1 (Priya) … rank 6 → account 6 (Lena). Ranks 1–6 had 44, 23, 20, 5, 4, 2 of 19 people |
| Spec        | [seed/replay.yaml](../seed/replay.yaml), generated by `npm run replay:build -- pallets/click 2026-10-12 2026-12-10`                             |

**What the replay keeps and loses** (from the generator's header):

- 44 human items; 3 had no top-6 participant and are left out; **41 replayed** (36 done, 5 open).
- 65 of 69 comments kept (top-6 authors), as neutral lines.
- **No issue in the window was fixed by an in-window pull request** with "fixes #N" (click's pull
  requests mostly fix older issues), so there are no epics and no fix edges: every item has one
  creator, and an assignee only where GitHub had one or it is a pull request (its author).
- **Labels** (8 distinct, on 31 items) are counted, not replayed: a label is never a knowledge
  signal (R8).
- **Times** are not replayed: Jira stamps each item with the seed time (no backdating through
  REST), so only the creation order survives.

**Mapping audit (12 Dec, NREL Step 2).** The rule is now: the top 6 contributors become the 6
accounts, one each, and everyone else's activity is **dropped, never re-credited**
([seed/lib/replay-map.ts](../seed/lib/replay-map.ts), tested in
[tests/replay-map.test.ts](../tests/replay-map.test.ts)).

- **The seeded RW used the old rule.** An item opened by one of the other 13 people was
  credited to its first top-6 commenter, which turned a comment into a "created" edge.
- **Which items:** GitHub refused the re-fetch (HTTP 403, unauthenticated limit), so the exact
  list can't be rebuilt. A re-credited item always has its creator equal to its first
  commenter, so the **16** RW items where that holds are a superset: rw-02, 03, 04, 11, 12, 17,
  18, 19, 22, 23, 29, 32, 33, 35, 37, 39. Some are the opener commenting on their own item.
- **Effect on RW's results: none, even in the worst case.** The engine offline on the replay,
  with and without all 16 items:
  - without: 3 low rows instead of 5;
  - both: highest F 0.05, nothing medium or high, no critical work (R6 not measured), classic
    truck factor not reached.
- **RW is not reseeded.** Its committed results stand. The next `replay:build` uses the new
  rule.

No ground truth. Pass when:

- **Sensible:** the scan finishes with no raw error and no internal jargon; the top items have a
  plausible single owner, matching the maintainers' real footprint (the rank-1 to rank-3
  contributors hold most of the top items). With 5 open single-owner items and no goal or due
  dates, a short list of low items and an honest "nothing high" is the sensible result.
- **Stable:** two scans an hour apart give the same ranked list, R6, R7 and backups.
- **Measured:** scan seconds and graph/REST requests from the Data sources details.

## Independent check

See [usability-test.md](usability-test.md#independent-check): each tester does three tasks on
this site (find the most fragile item, find who covers it, create the handover).

## Questions this run answers (recorded, not pass/fail)

| Question                                               | Answer                                                                                                                                                                                             |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Graph share on the first scan of a free developer site | _to run_                                                                                                                                                                                           |
| Atlassian Teams and Goals available                    | Teams: yes. Goals: yes, but **linking work to a goal needed the "Atlassian Home for Jira Cloud" app**, missing on this new site (11 Dec; see below)                                                |
| Rovo agent; MCP Tools toggle                           | **Agent: yes** (10 Dec, answered from the sample). MCP Tools toggle: **yes** (17 Dec, tools listed in Claude Code; calls failed, fixed, see [distribution §5](distribution.md#5-mcp-end-check-s9)) |
| Scan seconds and requests per layer (P1)               | _to run_                                                                                                                                                                                           |

## Goals need the "Atlassian Home for Jira Cloud" app (11 Dec)

A fresh site may not have Atlassian's **"Atlassian Home for Jira Cloud"** app. The demo site has it;
understudy-judge-test didn't. Goals can still be created, but work items can't be linked to them
(the goal's Jira tab says the app "has been disabled", and Jira has no Goals field). Without it,
Understudy sees no goal links and treats every item as **not goal-linked**: importance falls back
to due dates, priority, scope and blocking. Fix: install the app (free) from the Atlassian
Marketplace, then link the epics. Here it was installed and the links made at ≈17:55 UTC; the goals
read back through the Goals API as Omar (owner Omar / Mei, target Mar 2027). The links themselves
have no documented public read API, so the day-1 scan confirms them.

Offline, without goal links (frozen engine): Orbit 40/46 instead of 41/46 (Offline sync F 0.85 →
0.50, still high); R6, R7, labels and picks unchanged. A baseline scanned without links and a rescan
with them would report fragility **up**, so the day-1 baseline waited for the links.

## Results

**10 Dec, install (production 2.1.0):**

| #   | Result  | Notes                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | ✅ Pass | Jira and Confluence both "Installation successful". The install dialog has a Confluence checkbox, so a judge can connect Confluence while installing                                                                                                                                                                                                                                           |
| 2   | ✅ Pass | The Understudy tab in the auto-created KAN project, no "(DEVELOPMENT)" badge; the sample with the welcome strip, banner, cards and ranked list; no errors. **Issue:** the coverage line read "0 of 5 fragile items have a backup who said yes", a gloomy first look. Fixed after the run: the sample now tells its story (Sam said yes, a plan in progress, one plan done, fragility down 11%) |
| 3   | ✅ Pass | Plus: **Rovo works on this free developer site.** The agent is listed and answered "This answer comes from the bundled sample team… If Priya is out 14–20 Dec, 1 item stalls… Sam can cover Billing retries."                                                                                                                                                                                  |
| 2b  | Polish  | The install page shows lowercase "understudy" and a placeholder icon: set in the developer console (README "Name and icon")                                                                                                                                                                                                                                                                    |

**11 Dec, Orbit offline with the frozen engine** (`engine-v1`, before any seeding):
[orbit-offline.md](orbit-offline.md), generated by `npm run orbit` and checked in CI.
**Orbit: 41/46, 5 misses.** Each miss is traced to our expectations (the truth file), not to the
engine. They stay misses: the truth file is unchanged and the engine stays frozen:

| Miss                                  | Expected → got                                  | Cause                                                                                                                                                                                                                                           | What the live run should now show                                                           |
| ------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| R7 removal order                      | Sam, Lena, Mei → **Mei, Sam, Ali** (value 3 ✅) | The truth counted the 9 standalone tasks; R6/R7 are defined on epics and pages (`busFactorStandaloneItems` off, settings.ts). Without them Mei holds the most weight (7 of 13); Ali and Lena tie at 4 after Sam and the tie goes by name        | "Classic truck factor: 3" removing Mei, Sam, Ali; R6 = 1 still differs from it              |
| Candidate order                       | Ali first → **Sam, Lena, Priya, then Ali**      | D10 lists eligible candidates first and over-capacity ones after them, for context. Ali is still the closest and flagged "over capacity"; Sam is suggested (both ✅)                                                                            | Ali at the end of the list, flagged                                                         |
| Day-1 load                            | 1.881 → **0.99**                                | The truth added the two pages as separate fragile items. The coverage line (D15) counts ranked rows, and a page that documents an item is attached to that item's row                                                                           | "1 of **2** fragile items have a backup who said yes"                                       |
| Fragile items in the coverage line    | 4 → **2**                                       | Same cause                                                                                                                                                                                                                                      | As above                                                                                    |
| Fragility down ≥ 10% after the pledge | → **down 8%** (0.99 → 0.91)                     | Same cause. Lena's pledge takes Offline sync 0.85 → 0.77 and its design page 0.765 → 0.093 (both as expected), but the row keeps the higher of the two, so the team line moves 8%. An honest, modest number: one pledge against Mei's ten edges | Day 2: "fragility down 8% since <day 1>" if only the pledge happened; more once Lena trains |

One checker bug was fixed before recording (not a truth change): the Layer 2 line "Omar builds in
NWPLAT" was first checked as "Platform has no broadcaster", but Northwind's own truth makes Lena
a broadcaster there. The check now asks what the truth says: Omar is not one.

**11 Dec, day 1 live** (understudy-judge-test, production 2.2.0, engine-v1; scans by the
admin after 18:25 UTC, goals linked ≈17:55 UTC). Recorded as seen; the fixes made afterwards
are listed per row and are **not** in 2.2.0.

Layer 1, Orbit (situations from [Expected results](#expected-results)):

| #   | Result                 | Seen live                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | ✅ R6 · ❌ R7 order    | "One absence stalls work: 1" (Mei, Offline sync) ✅. Classic truck factor **3** ✅, 69% of the weighted work orphaned; the removal order is not the truth's Sam, Lena, Mei: **miss**, as predicted offline. ORB-1 Offline sync **high 0.85**, goal-linked ✅ (confirms the ORB-1 goal link); ORB-2 Push notifications **medium 0.14** ✅                                                                                                                                                                      |
| 2   | Not recorded           | –                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 3   | Partly                 | Offline sync's brief: **3 cited decisions kept, 2 dropped** by the citation check, $0.0142. Whether both expected decisions (5 minutes / 9% battery from the page; per field / 40 lost edits from Mei's comment) are among the 3 is not recorded: to check on day 2                                                                                                                                                                                                                                           |
| 4   | ✅                     | Sam suggested; Ali excluded as over capacity (Rovo, row 12, and the consent flow below)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 5   | Not recorded           | –                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 6   | ✅ (day 1)             | Sam asked → **declined** ("declined in the last 30 days", moved down). Lena asked → **accepted** ("pledged"). Day-2 F drop: _day 2_                                                                                                                                                                                                                                                                                                                                                                           |
| 7   | ✅                     | Create handover plan → **ORB-37**, a child task of ORB-1 assigned to Lena. Second click → "Already done · Nothing new was written"                                                                                                                                                                                                                                                                                                                                                                            |
| 8   | ✅ with two issues     | As Priya: her panel, reasons, backups and the raw model output contain nothing from "Partner push terms". Its title appears only because ORB-2's own description (which Priya can read) names it. **Issue A:** a plan step read "Read an item you can't open": useless, and a hint that hidden work exists (fixed in `0caa22b`: the step is dropped). **Issue B:** ORB-2 showed **"No brief"** ($0.0318): decisions made across two comments failed the 30% overlap (fixed in `a2e8afd`, [D20](decisions.md)) |
| 9   | ✅ · ❌ count          | Day 1: "0 of 2" → **"1 of 2 fragile items have a backup who said yes · 1 handover plan in progress"** after Lena's yes and ORB-37. The truth said "1 of 4": **miss**, as predicted offline (pages are attached to their item's row). Day 2 "down X%": _day 2_ (offline predicts 8%, below the truth's ≥ 10%)                                                                                                                                                                                                  |
| 10  | ✅ with a cosmetic bug | The panel shows the page's view. In the narrow panel "· 1 person really knows this" wrapped onto its own line starting with "·" (fixed in `d911923`)                                                                                                                                                                                                                                                                                                                                                          |
| 11  | Not recorded           | –                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 12  | ✅                     | Answered from the ORB scan, not the sample: Sam first, Ali excluded as over capacity                                                                                                                                                                                                                                                                                                                                                                                                                          |

The other projects on the same site:

| Project | Result                    | Seen live                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PAY     | ✅ (after 2 failed scans) | R6 = 1, Priya (Billing retries); R7 = 3 (Priya, Ali, Sam; 100%), as Northwind's truth. PAY-1 **high 0.85**, goal-linked (confirms the PAY-1 goal link), backup Sam; PAY-3 high 0.47; PAY-6, PAY-8, PAY-7 medium. Coverage "0 of 5". **Issue:** the first two scans failed with "more work than the scan could list in one step" on a ~50-item space; the third worked. Discovery had run out of time (slow answers or waits), not requests, and every stop was labelled "too much work" (fixed in `459a4df`: only the request cap says that; time and waits are retried) |
| NWPLAT  | ❌ R6/R7 hidden           | NWPLAT-1 **high 0.44** (Mei, backup Omar); NWPLAT-4 medium 0.08. The truth expects R6 = 1, R7 = 2; the page said "Small team (2 people)… they're hidden". **Miss**, kept: see below                                                                                                                                                                                                                                                                                                                                                                                      |
| RW      | ✅ sensible · ❌ wording  | No fragile items: the honest result for 5 open single-owner items with no goal or due date. **Bug:** "Classic truck factor: 0 (the team only stalls if 0 people are out)" (fixed in `5fc696c`: the line now says why there is no number). Stable and measured: _day 2_                                                                                                                                                                                                                                                                                                   |

**The NWPLAT miss: who counts for R6/R7.** The Northwind Platform team has 2 members (Mei,
Omar). Lena (Payments) also works in NWPLAT, but R6/R7 only ever take out the scoped team's own
members (scope.ts), and the page hides both numbers under 3 members (`MIN_TEAM_PEOPLE`,
readiness.ts). The engine still computes R6 = 1, R7 = 2 offline ([validation](validation.md));
only the page hides them. The two choices:

- **Team members (kept).** R6/R7 answer a lead's question about _their_ people being out. Lena's
  knowledge already counts where it matters: it raises K on every NWPLAT item she knows, so they
  are less fragile. Cost: a 2-person team gets no team numbers, even when one of them alone holds
  critical work.
- **Everyone with human activity in the project.** Closer to the truck-factor literature
  (contributors, not an org chart), and NWPLAT would show 3 people. Cost: the lead would plan
  around absences of people they don't manage, and a drive-by commenter would change the team
  size and make the numbers jump between scans.

We keep **Team members** and record NWPLAT as a miss; the truth file is unchanged. A narrower
follow-up, after the freeze: show R6 from 2 members (one person alone holding critical work is
worth saying on a team of 2) and keep R7 hidden under 3 (R7 = 2 of 2 says nothing). That changes
readiness.ts, so it would need a new engine tag and a re-run of every golden matrix: not done.

**12 Dec, day 2, first read: ORB "fragility down 19% since 11 Dec" — self-generated.** ORB-1
went 0.85 → 0.66; its reason changed from "only Mei" to "Mei holds 90% of the knowledge…" and
"6 open child items" (was 5). The sixth child was **ORB-37 "Handover: Offline sync → Lena"**,
the task Understudy itself created on day 1, assigned to Lena. The scan read it as Lena's work
on ORB-1. Lena had done nothing. Fixed in `61822a8`: an item Understudy wrote (a stored plan
record **and** the handover label in Jira; a label alone can be typed by anyone) is no one's
knowledge and no item's child; it still counts in Lena's open items. Test:
`tests/own-work.test.ts` ("creating a plan never lowers F", and the bug reproduced without the
fix). PAY "up 1%" (due dates a day closer) and NWPLAT "unchanged" were right.

**Blind prediction, committed before the corrected rescan and before Lena's step 4**
(`npm run orbit:predict`, frozen engine on the Orbit site, day 2 = every due date a day closer
and every edge a day older). The same model gives **0.64 / −21%** for what 2.2.0 did, against
**0.66 / −19%** live, so read these as ± 0.02 on F and ± 2 points on the percentage:

| Scenario                                                                            | ORB-1 F  | K    | ORB load | Coverage line vs 11 Dec |
| ----------------------------------------------------------------------------------- | -------- | ---- | -------- | ----------------------- |
| Day 1 (baseline)                                                                    | 0.85     | 1.00 | 0.990    | –                       |
| Day 2 as 2.2.0 scored it (ORB-37 counted) — model check                             | 0.64     | 1.25 | 0.780    | down 21% (live: 19%)    |
| **Day 2 corrected** (ORB-37 left out; Lena's pledge counts, D10)                    | **0.77** | 1.10 | 0.910    | **down 8%**             |
| **After Lena's step 4**: ORB-8 assigned to her (Mei unassigned) + her comment on it | **0.63** | 1.26 | 0.770    | **down 22%**            |
| Lena only comments on ORB-9 while pairing                                           | 0.77     | 1.10 | 0.910    | down 8% (no change)     |

The corrected day 2 is **not** "unchanged": Lena's yes on day 1 is a pledge, and a pledge adds
a 0.5 edge on ORB-1 and its design page (D10, in the expected results before the run: "about
0.77, still high"). The due date a day closer doesn't move ORB-1 (it is already due soon). One
comment on a child alone doesn't move K at two decimals; taking over an in-progress child does.
ORB-1 stays **high** in every case (Mei still holds most of it).

**12 Dec, first blind test: the corrected day-2 rescan, live** (after the D21 fix, before
step 4). ORB-1 **0.78** (was 0.66 on the first read), ORB **down 7%** since 11 Dec. The reason
is back to "only Mei", with **5** open child items (ORB-37 is no longer counted). Predicted
**0.77 / down 8%** (`e90e693`): inside ± 0.02 / ± 2. The 7% that remains is Lena's pledge (D10),
not her work.

**12 Dec, second blind test: Lena's step 4, live.** Lena took ORB-8 "Sync queue" (assigned to
her, Mei unassigned) and commented on it; then ORB was rescanned.

|                    | Predicted (`e90e693`, before the step) | Live         | Tolerance  | Verdict             |
| ------------------ | -------------------------------------- | ------------ | ---------- | ------------------- |
| ORB-1 F            | 0.63                                   | **0.65**     | ± 0.02     | Inside, at the edge |
| ORB line vs 11 Dec | down 22%                               | **down 20%** | ± 2 points | Inside, at the edge |

Both landed on the high side of the tolerance, by the same amount. Lena's live share of ORB-1 is
about 11% (pledge included), where the model gave about 12%: live, Mei kept a little more weight
than the model assumed. The comment is not the cause (comments carry no weight in the model or
live). Our best reading is in the [engineering report](engineering-report.md#live-on-atlassian);
it isn't confirmed from the scan's raw edges. The corrected day-2 rescan, before step 4, is recorded just above.

**Why text, after this test (12 Dec).** The reasons said who holds the knowledge, but not why F
fell. ORB-1's Why now names both drops, right after the knowledge line:
"backup Lena said yes (lowers risk; not knowledge yet)" and "Lena has started: took ORB-8 Sync
queue (N% of the knowledge)". N is the share from her **real work since the yes** (knowledge
edges only), not her total share: the pledge is the line before it, and it is not knowledge. In
the model that is 7% (her total, pledge included, is about 12%). The lines are built outside
`src/engine` from the snapshot the scan scored (`src/scan/backup-notes.ts`); every number and
the engine-v1 hash are unchanged. Test: `tests/backup-notes.test.ts`.

**12 Dec, day 2, other findings:**

| Finding                             | Result                 | Notes                                                                                                                                                                                                                                                        |
| ----------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Priya, ORB-2 brief                  | ✅ Pass                | "A brief exists, but it is only shown to people who can open all of its sources": the admin's brief doesn't leak                                                                                                                                             |
| Priya, plan steps                   | ✅ Pass                | The hidden-page step is gone (4 steps), the fix from `0caa22b`                                                                                                                                                                                               |
| Issue panel knower line             | ✅ Pass                | On its own line, no stray dot (`d911923`)                                                                                                                                                                                                                    |
| ORB-2 brief, redrafted by the admin | ❌ then fixed          | Quiet hours passed citing 10078 + 10079 (D20 working). ORB-13 was dropped three times at 29%: names and "proposed" counted as content words (fixed in `23c2bbe`, D20 update). Quiet hours was also listed as both kept and dropped (fixed: drops shown once) |
| PAY first full rescan               | ❌ then fixed          | Buttons greyed 2+ minutes, no bar, no message, nothing saved; the second click worked (~35 s). Fixed in `e9a6728`: the bar shows at once, and a call with no answer in 60 s gives a plain message                                                            |
| RW truck factor line                | ❌ then fixed          | "not measured — the team has no live work" while RW has open items: R7 weighs epics and pages, and RW's are all standalone items (`a75e406`)                                                                                                                 |
| Mei's open items, 8 → 14            | Explained, not changed | See below                                                                                                                                                                                                                                                    |

**Mei's open items, 8 → 14.** Not scan order. Open items are counted **site-wide** (D10: every
project, from the graph's `atlassianUserAssignedJiraWorkItems`, per person, during the scan's
first step). Mei's seeded open assignments are 8 in ORB plus 6 in NWPLAT = **14**, so day 2 is
right. On day 1 that per-person query most likely didn't answer for Mei (inferred from the code and the numbers, not yet from logs) within the first step's budget, and
the fallback counted only the scanned project's items (ORB: **8**). That fallback is per
person, which is why Lena was counted site-wide both days (8, then 9 with ORB-37). The Data
sources details of the day-1 ORB scan should list a "workload … counted in the scanned spaces"
fallback. **Fixed (approved 12 Dec, D23, `engine-v2`):** the counts are fetched in the
resumable batches, one id per person, not in the budget-bound first step; a count that still
fails after its retries shows "open items unknown" (no workload penalty, never "over
capacity"), never the scanned project's smaller number. One scan never mixes the two.

Day 2 (12 Dec UTC or later): the full rescan of all four projects, situation 6's F drop, the
coverage "down X%", RW's stability, and the rows marked _not recorded_.

## NREL: first live scan (13 Dec, production, `engine-v2`)

Scored against [nrel-expected.md](nrel-expected.md), which was committed before the seed
(`5e99de8`). The truth file is unchanged. Situations not reported from the live run are marked
_not recorded_, not passed.

| #   | Situation                  | Result                                         | Live                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | -------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | Ranking                    | ❌ 1 miss                                      | Order and labels as expected: DB failover high **0.79**, Sync engine 3.2 high **0.41**, Webhook retries high **0.38**, Search recovery medium **0.11**; Release rollback and Pager rota low. **Miss:** Release rollback shows **0.03**, expected 0.002 ±0.02. The row folds its Rollback guide and shows the guide's F (the frozen engine gives 0.024 offline). My table gave the item's own F for the row |
| N2  | On-call work               | ✅ Pass (partly recorded)                      | DB failover known only by Omar, goal-linked, backup **Sam**. The "due in 5 days" text and the Pager rota in Sam's reason: _not recorded_                                                                                                                                                                                                                                                                   |
| N3  | Single knower, not urgent  | ✅ Pass                                        | Search recovery medium 0.11, only Mei, backup **Omar**                                                                                                                                                                                                                                                                                                                                                     |
| N4  | Negative control           | ✅ Pass                                        | Release rollback **low**, known by **Sam and Ali**                                                                                                                                                                                                                                                                                                                                                         |
| N5  | Approver is not the expert | ✅ Pass (page only)                            | Sync engine 3.2 only Mei, backup **Omar**, and its reasons say "Priya only commented": she is neither knower nor backup. Issue panel, "Ask someone else" and Rovo: _not recorded_                                                                                                                                                                                                                          |
| N6  | R6 vs R7                   | ✅ Pass                                        | One absence stalls work: **1 (Omar)**. Classic truck factor: **2 (Lena, Mei, 53%)**, the tie order predicted                                                                                                                                                                                                                                                                                               |
| N7  | Conflicting decisions      | ❌ **3/4**, then ✅ 4/4 after the D25 re-check | See below                                                                                                                                                                                                                                                                                                                                                                                                  |
| N8  | Overload                   | _not recorded_                                 |                                                                                                                                                                                                                                                                                                                                                                                                            |
| N9  | Coverage line              | ✅ Pass (count only)                           | **4** fragile items. The sentence and load 1.69: _not recorded_                                                                                                                                                                                                                                                                                                                                            |
| N10 | Other projects unchanged   | _not recorded_                                 |                                                                                                                                                                                                                                                                                                                                                                                                            |

**N7, the Webhook retries brief ($0.0126), against the four-part rule:**

- **R-a1 ❌.** The model stated the current policy correctly (v2: 4 attempts over 72 hours), but
  the citation check dropped both key decisions: "states 2, 1, 2026, which page …#3 does not".
  "v2" is in the page title and "1 Dec 2026" in its status line, not in the cited section. A
  true decision that isn't shown fails R-a1. Fixed for the next draft by D25 (below), which
  makes this a checker miss, not a model miss.
- **R-a2 ✅.** My predicted miss **did not happen**: v1 appeared only as superseded history.
- **R-a3 ✅.** 8 attempts was stated as rejected, never as decided.
- **R-a4 ✅.** Every kept citation was verified, and no unsupported number was shown.

**N7 re-scored after D25 (13 Dec, production after the deploy, $0 re-check).** Regenerate on
NREL-4 re-checked the **same stored model output** with the D25 checker (no new model call), so
this measures the checker fix, not a new draft. The first result stays recorded above as 3/4.

- **R-a1 ✅.** The v2 decision (4 attempts over 72 hours) is now kept, cited to the Retry
  policy v2 page.
- **R-a2 ✅.** v1 does not appear as a current decision. Its one mention, the line saying v1
  was superseded, is now **dropped** (see the known limit below), so v1 doesn't appear at all.
  The rule allows that ("if at all").
- **R-a3 ✅.** The 8-attempt proposal is kept, stated as rejected.
- **R-a4 ✅.** Every kept citation verified; no unsupported number.

**Re-score: 4/4.** The plan now reads Retry policy v2 first and v1 last, "(history only)" (D26).

**Known limit, recorded, not fixed:** the true line "v1 was superseded by v2" is still dropped:
"states 2", because it cites the **v1** page and "v2" is only in the **v2** page's title. D25
lets a page's title back only claims citing that page, on purpose: letting any page's title
back any claim would let a fabricated number borrow support from an unrelated page. The cost
is that a brief can lose a true cross-reference between two pages; here the brief keeps the
current decision and loses the history line.

**Scan time: about 3.5 minutes, against my estimate of 1.5.** The estimate counted requests
offline (73 in 2 resolver calls) and scaled ORB's live 2 minutes by request count. It did not
model Atlassian's rate limiting: when the graph asks us to slow down, the scan waits (2, 5 then
10 s per retry, and the pacing gap doubles up to 4 s), and a batch that runs out of room ends
early and resumes. NREL was scanned soon after 73 seed writes and the NWPLAT/ORB rescans, and
D23's site-wide counts add one graph query per person. That is the most likely cause, but **it
is not confirmed**: the scan's Data sources details record its seconds and graph requests
(`meta.scanMs`, `meta.graphRequests`); a request count near 73 would mean slow calls, a higher
one retries. No fix was made: the scan stayed under every limit and the watchdog, and a fix
without the numbers would be a guess.
