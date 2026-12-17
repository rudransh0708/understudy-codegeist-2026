# Status / roadmap

> This is the build log as of 17 Dec 2026, moved unchanged from the README. Later plans are in the
> README under "What's next".

Deadline: **Tue 22 Dec 2026, 12:00 PT**. Judging runs 5 Jan – 3 Feb 2027. We target Apps for
Software Teams plus the Best Teamwork Graph integration bonus.

- [x] **Step 1A — foundations and spike** (2 Dec)
  - [x] 1.1 Repo foundations: license, layout, tooling, CI, Forge skeleton deployed
  - [x] 1.2 Teamwork Graph spike: all 14 curated queries work
        ([results](spike-teamwork-graph.md))
- [x] **Step 1B (3 Dec)** — seed Northwind, ground truth, reset/verify, indexing lag
  - [x] `seed/northwind.yaml` → ground truth, fixture, live seed ([story](northwind.md))
  - [x] Seed, verify and reset on the demo site (verify: 18/18)
  - [x] Northwind check on the spike page (expected vs found)
  - [x] Northwind check: 17/17 in PAY and NWPLAT; every signal queryable ≤ 30 min after
        the seed ([results](spike-teamwork-graph.md#step-1b-northwind-check-and-indexing-lag))
  - [x] [Data handling](data-handling.md)
- [x] **Step 1C (4 Dec)** — platform spikes, plus sample mode auto-provisioned on install
      (`lifecycle:installed`):
  - Rovo agent + action
  - `rovo:mcp` from Claude
  - Forge LLM cost per call
  - async queue
  - Runs on Atlassian status of each planned module
    ([table](data-handling.md#planned-modules-step-1c-onward-what-the-docs-say))
  - whether a user-triggered async job can still call the graph as the user
  - Part 1C-i (scan time, async + asUser, scheduled trigger, SQL vs KVS, Custom UI, lifecycle):
    done; v4.0.0 and v4.1.0 eligible
    ([spike-1c.md](spike-1c.md), decisions D1 revised, D5–D7)
  - Part 1C-ii (Rovo agent + actions, approval-gated write, `rovo:mcp`, Forge LLM): done;
    v5.0.0–v5.3.0 eligible. S7, S8 and S10 pass (S7's graph part on 8 Dec). S9 is deferred
    to Step 5. Decision D8
  - End check: deploy, then paste `forge eligibility` output; must still be eligible
- [x] **Step 2 (6–9 Dec)** — knowledge engine:
  - [x] recency-weighted knowledge edges
  - [x] effective number of knowers K = 1/Σs²
  - [x] importance, and fragility F = I·min(1, max(0, 2−K))
  - [x] plain-language reasons
  - [x] critical bus factor (R6) and greedy truck factor (R7)
  - [x] eval against the ground truth, in CI ([evaluation](evaluation.md))
  - [x] Teamwork Graph / REST / fixture adapters, one contract test suite
  - [x] user-triggered, cached, chunked scan with progress, resume and incremental rescan
  - [x] "Fragile work" Custom UI page
  - [x] live parity in PAY: top 1, top 5, R6 and R7 match ([parity](parity.md))
  - [x] End check: v5.5.0 and v5.6.0 eligible
- [x] **Step 3 (10–13 Dec)** — understudy and handover:
  - [x] understudy pick (personalized PageRank + same-team + workload), top 3 with reasons
  - [x] consent loop (requested / pledged / trained / declined / expired), answered by the
        candidate
  - [x] learn-by-doing plan
  - [x] grounded handover brief with "Decisions & why" (retrieve → generate with a strict
        schema → citation verification, one retry)
  - [x] one confirmed write with an idempotency key, shared by the app and the Rovo action
  - [x] eval: understudy top-1 13/13, top-3 13/13, brief citations 10/10 on recordings (one live), write
        rules 5/5 ([evaluation](evaluation.md))
  - [x] live check on v5.7.0: PICK, consent from Sam's own account, brief, write and Rovo pass
        ([step3-live.md](step3-live.md)); the graph was down, so the scan was degraded
  - [x] degraded scans: retries with backoff, the last good scan kept, no fake "before → after"
  - [x] live run 2 on v5.8.0, graph back: Sam's pledge lowered PAY-1's F (0.85 → 0.77),
        "was 0.47" on PAY-3 after Sam's consent, S7 graph from the Rovo action passes, and
        degraded rescans keep the last good scan ([step3-live.md](step3-live.md))
  - [x] End check: v5.7.0 and v5.8.0 eligible
- [x] **Step 4 (12–16 Dec, feature freeze 16 Dec)** — surfaces (done 9 Dec, live on v6.4.0,
      [step4-live.md](step4-live.md)):
  - Custom UI (Atlaskit/ADS) Resilience page + absence simulator
  - one major upgrade with every Confluence REST scope (`read:page:confluence` for brief
    content, `read:comment:confluence` for page comments); needs admin consent
  - issue panel and Confluence byline badge
  - Rovo `simulate_absence` action and a reusable `rovo:skill` (`understudy-absence-planning`,
    in `skills/`) other agents can use, depending on `get_backup_for_item` and
    `simulate_absence`
  - `rovo:mcp` read-only tools: `get_backup_for_item`, `simulate_absence`
  - briefs cite the linked Confluence page; the plan becomes one Jira item (child task,
    sub-task or comment), idempotent, with Retry
  - "Ask someone else": a lead can ask anyone in the team or a linked team (never a knower or
    someone out), including a new hire the graph can't suggest; "new to this work" gets an
    orientation-first plan; over capacity needs a second confirm
  - a completed plan now counts on the docs it had the backup read: PAY-1 0.77 → 0.56 live
  - End check: v6.0.0, v6.3.0 and v6.4.0 eligible
- [ ] **Step 5 (17–21 Dec, submit 21 Dec)** — wrap-up. Done so far (9 Dec):
  - Part A, hardening: plain errors with a "Details" toggle on every screen; readiness notes
    and "about N minutes left" while scanning; large projects (D12); everyone sees the
    project's scan, filtered to what they can open (D13); the judge-site matrix a–g and the
    [golden matrix](golden-matrix.md); fair baselines and a second, blind org (Harbor) in
    the [evaluation](evaluation.md). 313 tests.
  - Part B, the first 60 seconds: welcome strip with FIND → PICK → DRAFT and "How it works",
    plain words with the maths on hover, tab counts, the item panel in a modal, an app icon,
    [usability test script](usability-test.md).
  - Part C, sample mode: the Northwind sample on first open (absence A preset, the recorded
    brief, writes shown off with "Scan your own team…"), "View sample" and back, Rovo answers
    from the sample and says so.
  - Part D, distribution (10 Dec, in progress): the team coverage line (D15), scan seconds and
    requests on screen, the same tabs for every viewer, seed profiles for another site, the
    [distribution plan](distribution.md), the [fresh-site test](fresh-site.md) and
    the [NREL validation project](nrel-expected.md) (expected results committed before each
    run). 449 tests.

  Still to do:
  - resilience trend, from the 14 Dec → 18 Dec before/after rescans
  - two golden test matrices on a fresh site
  - evaluation table
  - hardening, video, Devpost submission
  - first: a rescan under rate limiting must resume, not fail ("3 batches in a row fetched
    nothing", 9 Dec, [step4-live.md](step4-live.md#open-for-step-5))
  - MCP end check (S9, deferred from Step 1C): production deploy, distribution "Sharing within
    organization", both read-only tools (`get_backup_for_item`, `simulate_absence`) turned on under Connected apps → Tools (decided 9 Dec; `create_handover_plan` is never an MCP tool), then the
    Claude Code test on PAY-1 with the asUser identity recorded
  - End check: deploy, then paste `forge eligibility` output; must still be eligible

Every step is held to the [quality bar](quality-bar.md).
