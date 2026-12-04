# Quality bar

The standard every step from Step 1B onward must meet. It is modelled on how the Codegeist 2025
winners (FleetOps, Frank., Secure Notes for Jira) presented their work, from the project owner's
review of those submissions. A step is not done until it meets the items that apply to it, and
the Status column is updated.

| #   | Area              | Requirement                                                                                                                                                                                                                                      | Status                                                                                                     |
| --- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| 1   | Architecture      | Ports and adapters: a `GraphSource` port with Teamwork Graph, REST and fixture adapters. Documented with a diagram.                                                                                                                              | In progress: `GraphSnapshot` port types in `src/engine/graph.ts` (fixture source done); adapters in Step 2 |
| 2   | Tests             | vitest with **≥ 80 % line coverage on `src/engine`**, enforced in CI, with a coverage badge in the README.                                                                                                                                       | In progress: 70 tests in CI (fixture, ground truth, seed CLI, Northwind check); no coverage gate yet       |
| 3   | Evaluation        | A harness with ground-truth metrics: fragility precision/recall, understudy top-1 accuracy, citation-verification pass rate. Results published in `docs/evaluation.md` and quoted in the submission.                                             | In progress: ground truth done (`seed/ground-truth.json` + schema); harness in Step 2/3                    |
| 4   | LLM outputs       | Strict JSON schema with enums. Every claim cites a source. Unsupported claims are removed and counted.                                                                                                                                           | Not started                                                                                                |
| 5   | Demo data         | Sample mode provisioned automatically on install, through an async event triggered by the app's installed lifecycle event (exact module/event key to be confirmed in the Forge docs at that step). A judge sees value within 30 s of installing. | In progress: offset-based fixture ready for sample mode; install event in Step 1C                          |
| 6   | Native UI         | Custom UI with Atlaskit / ADS components (look them up via the `ads-mcp` server). No UI Kit text inputs: the spike saw dropped keystrokes.                                                                                                       | Not started: product UI is Step 4. The spike has no text inputs since Step 1B                              |
| 7   | Trust             | `docs/data-handling.md`: what is read, as whom, what is stored, retention, and "Runs on Atlassian" eligibility. "Score work, never people" visible in the product.                                                                               | In progress: [`data-handling.md`](data-handling.md) written; `forge eligibility` result not yet recorded   |
| 8   | Presentation      | Logo, 7 annotated screenshots, a sub-5-minute video, a Loom setup walkthrough, an honest Limitations section, an origin story, 2–3 user quotes.                                                                                                  | Not started                                                                                                |
| 9   | Runs on Atlassian | Every deployed version must pass `forge eligibility`. The output is pasted after each deploy and recorded in [`data-handling.md`](data-handling.md).                                                                                             | ✅ v3.1.0, v3.2.0, v4.0.0, v4.1.0 and v5.0.0 eligible (development, 2026-12-03)                                    |

## Notes

- Items 1–4 apply to the engine work (Step 2 onward). Item 5 applies from the first
  installable product build.
- Item 3's ground truth comes from the seeded "Northwind" data (Step 1B). The seed should record
  the expected fragile items and the expected understudy per item.
- Quotes in item 8 must come from real people who tried the app, with their permission.
