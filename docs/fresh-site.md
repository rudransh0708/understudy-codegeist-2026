# Fresh-site judge test (Step 5 Part D)

A judge's path, on a site like a judge's: a new free Atlassian Cloud developer site, Understudy
installed from the **production sharing link**, and a tiny team seeded by hand. Every step uses
only the README's "Try it in 3 minutes" wording.

**The expected results below were written and committed before the run** (like Harbor's ground
truth). Misses are reported as misses; nothing is tuned to pass.

## The site

- A new free Cloud developer site (the one Codegeist points entrants to). You are its org admin.
- Expected from research ([distribution.md](distribution.md) §2): **no Rovo**. Teamwork Graph,
  Atlassian Teams and Goals: unknown, recorded below.

## Seed (≈ 10 min by hand)

**People.** You as **Alex** (admin) plus two invited accounts, **Blair** and **Casey** (your own
aliases; emails never written anywhere in the repo). Give both Jira and Confluence access.

**Jira.** Team-managed project **Orbit**, key **ORB** (Kanban). Blair and Casey: role Member.
Each person **creates their own items while logged in as themselves**, in this order, so the keys
come out as listed and the creator is the assignee:

| Key    | Created and assigned by | Title                                      | Comments by (in this order)                                                                                                                                                    | Notes                                                              |
| ------ | ----------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| ORB-1  | Alex                    | **Invoice export** (Epic)                  | Alex: "We export CSV, not XLSX, because finance imports it straight into their ledger tool." · Alex: "Decided to round per line, not per invoice, so totals match the ledger." | Due in 10 days. Description links the page "Invoice export design" |
| ORB-2  | Alex                    | Export: currency rounding (child of ORB-1) | Alex                                                                                                                                                                           |                                                                    |
| ORB-3  | Blair                   | Login rate limit                           | Blair, Alex                                                                                                                                                                    |                                                                    |
| ORB-4  | Blair                   | Session timeout settings                   | Alex                                                                                                                                                                           |                                                                    |
| ORB-5  | Blair                   | Search filters                             | Blair                                                                                                                                                                          |                                                                    |
| ORB-6  | Blair                   | Payment retry alert                        | Alex, Blair                                                                                                                                                                    |                                                                    |
| ORB-7  | Casey                   | Onboarding checklist                       | Casey, Blair                                                                                                                                                                   |                                                                    |
| ORB-8  | Casey                   | December release notes                     | Casey, Alex                                                                                                                                                                    |                                                                    |
| ORB-9  | Casey                   | Footer typo                                | —                                                                                                                                                                              |                                                                    |
| ORB-10 | Casey                   | Archive old reports                        | —                                                                                                                                                                              | Move to Done                                                       |

Comment text: any short sentence about the item, except ORB-1's two decisions above (word for
word: DRAFT checks them).

**Confluence.** Space **Orbit**:

- "Invoice export design", **created by Alex**: one paragraph, "We export CSV, not XLSX, because
  finance imports it into their ledger tool. Rounding is per line."
- "Team handbook", created by Blair, then edited once by Casey.

**Wait 30 minutes** after the last edit before the first scan (the Step 1B indexing bound).

## Expected results (committed before the run)

| #   | Step (README wording)                           | Pass                                                                                                                                                                                                                                                                                                                                                     |
| --- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Install from the sharing link                   | The install screen lists the scopes and AI use; install succeeds with no error                                                                                                                                                                                                                                                                           |
| 2   | Jira → Orbit → **Apps → Understudy**            | The labelled sample with the welcome strip; no error, no empty screen                                                                                                                                                                                                                                                                                    |
| 3   | Welcome: Find → Pick → Draft links              | Billing retries on top; the simulator with Priya out; the recorded brief with citations                                                                                                                                                                                                                                                                  |
| 4   | **Scan your own team (ORB) →**                  | Progress bar, then results in **< 2 min**, no raw error; Data sources details show seconds and graph/REST requests                                                                                                                                                                                                                                       |
| 5   | FIND                                            | **Invoice export** (ORB-1, with ORB-2 and the design page under it) is **first**, "known only by Alex". **Search filters** (only Blair) is fragile and ranked below it. Items with two people on them (ORB-3, 4, 6, 7, 8) rank below both. An honest small-team note; if the site has no Atlassian Team for Orbit, the "using the project's people" note |
| 6   | Absence simulator: Alex out for the next 7 days | Invoice export stalls (rounding and the design page with it); its backup is **Blair** (3 items shared with Alex vs Casey's 1), with a reason naming shared work. Alex is never offered. Nothing else stalls                                                                                                                                              |
| 7   | Invoice export → handover brief                 | "Decisions & why" has **CSV, not XLSX, because of finance's ledger tool**, cited to the ORB-1 comment (or the page section); citations verified. If AI is off: a plain message                                                                                                                                                                           |
| 8   | Ask Blair; as Blair, **Requests for me** → Yes  | "Requests for me" is the first tab for Blair and opens first; the pledge is recorded                                                                                                                                                                                                                                                                     |
| 9   | Coverage line (D15), same day                   | "1 of N fragile items have a backup who said yes", no percentage (no earlier day's scan)                                                                                                                                                                                                                                                                 |
| 10  | **Create handover plan** (as Alex) → confirm    | Exactly one child task under ORB-1, label `understudy-plan-…`; a second click says "already done"; coverage adds "1 handover plan in progress"                                                                                                                                                                                                           |
| 11  | Next day: **Full rescan**                       | Invoice export's fragility lower than step 5 ("was …"); coverage "… fragility down X% since <step 4 date>"                                                                                                                                                                                                                                               |
| 12  | Issue panel on ORB-1                            | The same item view as the page                                                                                                                                                                                                                                                                                                                           |

## Questions this run answers (recorded, not pass/fail)

| Question                                                                | Answer                  |
| ----------------------------------------------------------------------- | ----------------------- |
| Teamwork Graph on a free developer site: graph share on the first scan? | _to run_                |
| Atlassian Teams and Goals available?                                    | _to run_                |
| Rovo (agent, MCP Tools toggle) present?                                 | _to run_ (expected: no) |
| Brief cites the Confluence page with a Jira-only install?               | _to run_                |
| How an admin adds Confluence after a Jira-only install (byline)         | _to run_                |
| Scan seconds and requests (P1); ms per request                          | _to run_                |

## Results

_To run (Part D)._
