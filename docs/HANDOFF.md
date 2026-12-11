# Handoff

Where the work stands, for the next session. Updated 11 Dec 2026 (evening).

## Since the last deploy (production 2.1.0 on understudy-judge-test)

App code (needs a deploy, not yet run: "don't deploy yet"):

- `132ddfb` fix(privacy): hidden work is never counted ("Some items you can't open are left
  out."); plans on hidden work are no longer listed or counted per viewer (a real leak, found by
  the new whole-path test); Rovo/MCP answers carry `leftOut`.
- `be6391f` feat(draft): four citation rules (numbers, people; D19); must-reject fixtures 8/8.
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

## Done in the evening (11 Dec)

- Privacy whole path (`132ddfb`, `tests/privacy-path.test.ts`), adversarial citations
  (`be6391f`: 8 of 8 rejected, 0 of 4 faithful lost; first run 7 of 8, fixed and kept in the
  report), [engineering-report.md](engineering-report.md) linked from the README "Rigour"
  section, and the 40 s technical-proof beat (2:50–3:30) in the storyboard: the other beats
  give 5 s each (consent 10 s); R6/R7 keeps its 20 s for its narration.

## Next, in order

1. Deploy (printed, not run), then the live Orbit run on the judge site (run order: printed in
   chat on 11 Dec; manual steps below). Fill the report's **pending** rows from it.
2. Usability sessions; MCP end check (S9); video; Devpost.

## Manual steps the run will need (you)

Invite the 6 accounts to understudy-judge-test; each creates one API token (hidden-input script,
never printed); create project ORB and space ORB (and RW later); the Atlassian Team "Orbit";
the goal (owner Mei); the view restriction on "Partner push terms" (everyone but Priya).
Northwind is seeded on the same site first (`--profile judge`).
