# Handoff

Where the work stands, for the next session. Updated 11 Dec 2026.

## Since the last deploy (production 2.1.0 on understudy-judge-test)

App code (needs a deploy, not yet run: "don't deploy yet"):

- `65be857` fix(scan): the D15 baseline is kept in Forge SQL, so live coverage can say "down X%".
- `c0033fa`, `193be2e` the sample's coverage line tells its story: "2 of 5 fragile items have a
  backup who said yes · 1 handover plan in progress, 1 done · fragility down 11% since …". The
  drop is modest because it is the engine's honest number.

Test and docs only (no deploy needed):

- `1f09d8c` Orbit expected results, committed alone before any seed or engine run:
  [fresh-site.md](fresh-site.md), [ground truth](../tests/fixtures/orbit/ground-truth.json),
  the independent usability check.
- `b755eb2` seed `--spec <name>`, [seed/orbit.yaml](../seed/orbit.yaml) (implements that design).
- `3f2f5db` Layer 3: [seed/replay.yaml](../seed/replay.yaml) from pallets/click's structure.

## Next, in order

1. **Validation, engine side** (offline, pure engine; report honestly, never tune):
   - make PPR restart, recency, workload cap, broadcaster detection and goal/due importance
     switchable (needed by ablation and sensitivity);
   - ablation table (PICK and FIND on Northwind + Harbor, Orbit once frozen);
   - 6–8 counterfactual tests; repeatability (5 runs → one hash, in CI);
   - sensitivity: τ {30, 45, 60} × restart {0.10, 0.15, 0.20} × cap {12, 15, 18}.
2. **Freeze:** tag `engine-v1`, record the engine hash in fresh-site.md. Then build Orbit's
   offline fixture and score it against its committed truth (misses reported, not fixed).
3. R6/R7 definitions verbatim in decisions.md, README, UI hover, Rovo, video script.
4. Privacy whole path (page, panel, byline, stored briefs, Rovo, MCP); hidden counts →
   "Some items you can't open are left out."
5. Adversarial citations: source exists, ≥ 30% overlap, every number in the source, a named
   decider is the author or in the text; must-reject fixtures and the rejection rate.
6. docs/engineering-report.md (every number linked; "pending" until measured), linked at the top
   of the README "Rigour" section; the ~40 s "technical proof" beat in the storyboard.
7. The run order with manual steps and timings, then the deploy commands (printed, not run).

## Manual steps the run will need (you)

Invite the 6 accounts to understudy-judge-test; each creates one API token (hidden-input script,
never printed); create project ORB and space ORB (and RW later); the Atlassian Team "Orbit";
the goal (owner Mei); the view restriction on "Partner push terms" (everyone but Priya).
Northwind is seeded on the same site first (`--profile judge`).
