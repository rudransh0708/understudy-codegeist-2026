# Handoff

Where the work stands, for the next session. Updated 17 Dec 2026.

## v1.0 (13 Dec): needs one deploy, then the owner's steps

Code since the last production deploy (all outside `src/engine`; `engine-v2`, `be0d0029…`):

- `601fe23` D24: "No one with experience is free…" when every suggestion is new to the work
  (app, Rovo/MCP `newcomerOnly`, agent prompt).
- `052e17f` D25: a page's title and dates back any of its sections (NREL-4's dropped decisions).
  Check version bumped: stored briefs are re-checked ($0) on Regenerate.
- `1c6ae2f` D26: plan steps read current docs first, superseded last "(history only)".

Docs: NREL live scored (2 misses), README judge tour, Devpost text (verified claims only),
rules checklist, engineering report, usability kit, video script.

Open, in order:

1. ~~Deploy, Regenerate NREL-4~~ done 13 Dec: N7 re-scored 4/4; the "v1 superseded" line is
   still dropped (known limit, D25).
2. ~~Judge login~~ done: email in README and devpost.md; the password goes only in the Devpost
   testing instructions, never in the repo. The account can't open "Partner push terms".
3. ~~MCP S9~~ closed 17 Dec: Run 1 (17 Dec) listed both tools, but every call failed with "No signed-in user in
   the action context": MCP calls carry the caller in `context.principal`, not in the payload.
   Fixed in `invokerOf` and deployed. Run 2 (17 Dec): all calls pass, nothing from the hidden
   page (distribution.md §5). The ORB-1 and ORB-2 panels on the judge site
   match Run 2, with no newcomer line. Three small findings are listed there, not fixed.
   The MCP bonus stays unselected.
4. Usability sessions (docs/usability-test.md), then fold the results into the docs.
5. NREL rows not recorded (N2 due text, N5 panel/Rovo, N8, N9 sentence, N10) and the scan's
   request count (to explain 3.5 min).
6. Re-read the rules page in a browser (judging.md checklist), record the video, submit.

## Day-2 fixes (12 Dec) — need a deploy, then the corrected ORB rescan

- `61822a8` fix(find): our own handover tasks are never knowledge (D21; ORB's "down 19%"
  was ORB-37). Prediction committed before the rescan (`e90e693`): ORB-1 0.77, down 8%; after
  Lena's step 4: 0.63, down 22%.
- `23c2bbe` fix(draft): overlap ignores names, issue keys and attribution verbs; drops shown once.
- `a75e406` fix(find): RW's truck factor line (standalone items only).
- `e9a6728` fix(ui): scan watchdog (immediate bar, 60 s deadline, plain message).
- Mei's workload 8 → 14 (fallback per person on day 1): fixed after approval (D23, `engine-v2`):
  counts in the resumable batches, "open items unknown" if one still fails.

## Live test fixes after day 1 (production 2.2.0) — need a deploy

- `a2e8afd` fix(draft): a decision may cite up to 3 consecutive comments (D20): ORB-2's "No brief".
- `0caa22b` fix(privacy): plan steps about work the viewer can't open are dropped, not shown as
  "Read an item you can't open".
- `459a4df` fix(scan): a slow discovery is retried, not called "too much work" (PAY failed twice).
- `5fc696c` fix(find): no "Classic truck factor: 0" (RW); outside src/engine, hash unchanged.
- `d911923` fix(ui): the knower count on its own line in the narrow issue panel.
- Docs: `0ad7c62` the Understudy tab for projects made after the install; day-1 live results and
  the NWPLAT small-team miss in [fresh-site.md](fresh-site.md#results).
- Next: deploy, redraft ORB-2's brief (D20 live), day-2 rescan of PAY, NWPLAT, ORB, RW
  (12 Dec UTC or later), fill the _day 2_ and _not recorded_ rows.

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
2. Usability sessions; ~~MCP end check (S9)~~ closed 17 Dec; video; Devpost.

## Manual steps the run will need (you)

Invite the 6 accounts to understudy-judge-test; each creates one API token (hidden-input script,
never printed); create project ORB and space ORB (and RW later); the Atlassian Team "Orbit";
the goal (owner Mei); the view restriction on "Partner push terms" (everyone but Priya).
Northwind is seeded on the same site first (`--profile judge`).
