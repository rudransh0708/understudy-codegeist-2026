# Handoff

Where the work stands, for the next session. Updated 11 Dec 2026 (afternoon).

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

## Done on 11 Dec (after the handoff was first written)

- `83759c5` the ablation on Orbit too: without the workload cap Ali is picked; without
  broadcaster detection Omar is (a builder in NWPLAT, comments only in Orbit). One case each.
- `f992e7b` validation: ablation, sensitivity (100% stable), repeatability, 7 counterfactuals
  ([validation.md](validation.md)); `ea9c01f` R6/R7 definitions word for word (D18).
- `cc5049e` + tag **`engine-v1`** (engine hash in fresh-site.md), then the frozen engine on Orbit
  offline: **41/46, 5 misses** ([orbit-offline.md](orbit-offline.md)); each miss is traced to our
  expectations in fresh-site.md, the truth file unchanged.

## Next, in order

1. Privacy whole path (page, panel, byline, stored briefs, Rovo, MCP); hidden counts →
   "Some items you can't open are left out." (app code, not the engine).
2. Adversarial citations: source exists, ≥ 30% overlap, every number in the source, a named
   decider is the author or in the text; must-reject fixtures and the rejection rate.
3. docs/engineering-report.md (every number linked; "pending" until measured), linked at the top
   of the README "Rigour" section; the ~40 s "technical proof" beat in the storyboard.
4. The run order with manual steps and timings, then the deploy commands (printed, not run).

## Manual steps the run will need (you)

Invite the 6 accounts to understudy-judge-test; each creates one API token (hidden-input script,
never printed); create project ORB and space ORB (and RW later); the Atlassian Team "Orbit";
the goal (owner Mei); the view restriction on "Partner push terms" (everyone but Priya).
Northwind is seeded on the same site first (`--profile judge`).
