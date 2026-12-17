# Judging map (master)

Codegeist 2026 judges five criteria (we assume 20% each; see the rules checklist), plus bonus prizes (one per submission). Judges get **two ways to
try it** (README and Devpost "For judges"): **Option 1**, the judge login on our demo site
(full graph and Rovo); **Option 2**, the sharing link on their own site (likely a free developer
site: Rovo works there too, tested 10 Dec, but little history). Nothing past 5 minutes of video counts. For each criterion: the **claim**, the
**evidence** (test, metric or doc), the **video** timestamp (storyboard below) and the
**screenshot** (S1–S8 below). Every row needs its evidence before `v1.0.0` (Part F).

**North star.** Understudy finds the work only one person understands, picks a backup for each
item from the Teamwork Graph, and drafts the handover before anyone is out, and shows the risk
dropped. FIND → PICK → DRAFT → proof.

**Success test.** A judge with no context installs Understudy on their own site and within 60
seconds understands what it does, sees it work on their data (or the labelled sample), hits no
errors, no jargon and no empty screens, and reaches every feature without instructions.

Status: ✅ done · 🟡 in progress · ⬜ to do. Timestamps and screenshots are planned until the
video is cut (Part E).

## Storyboard (superseded by [video-script.md](video-script.md), 3:00) and screenshots

| Time      | Beat                                                                                                                                                              | Shows                                                    | Criterion          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------ |
| 0:00–0:15 | The problem: "If someone's out tomorrow, who else knows their stuff?"                                                                                             | Jira board where one name is on everything               | Impact             |
| 0:15–0:35 | FIND: Fragile work, "known only by Priya", why in plain words                                                                                                     | S1                                                       | Tech, Design       |
| 0:35–0:55 | One absence stalls work (R6) vs the classic truck factor (R7)                                                                                                     | S2                                                       | Innovation         |
| 0:55–1:20 | PICK: Absence simulator, Priya out 15–31 Dec → Sam, with the reason from the graph                                                                                | S3                                                       | TWG bonus          |
| 1:20–1:40 | Consent: Ask Sam → Sam says yes in "Requests for me"                                                                                                              | S4                                                       | Innovation, Design |
| 1:40–2:10 | DRAFT: the brief's "Decisions & why", each citation verified; the one confirmed Jira task                                                                         | S5                                                       | Tech, Innovation   |
| 2:10–2:30 | Proof: rescan → PAY-1 0.77 → 0.56; Team coverage "fragility down X%"                                                                                              | S6                                                       | Impact             |
| 2:30–2:50 | Where people work: issue panel, Confluence byline, Rovo agent, Claude via MCP                                                                                     | S7                                                       | Agents, MCP bonus  |
| 2:50–3:30 | Technical proof: the engineering report, every number linked; blind orgs (Orbit 41/46, 5 misses, each traced), ablation, 8/8 bad citations rejected, privacy path | [engineering-report.md](engineering-report.md) on screen | Tech               |
| 3:30–3:50 | Works on any site: fresh site → sample → own scan, honest notes                                                                                                   | S8                                                       | Tech, Design       |
| 3:50–4:00 | Close: score work, never people; AI drafts, humans approve                                                                                                        | —                                                        | Presentation       |

**Narration for 0:35–0:55**, word for word ([D18](decisions.md)):

> One absence stalls work: the smallest number of team members who, out at the same time, would leave at least one critical item (live work linked to a goal, or due within 14 days or overdue) with nobody else who knows it.
>
> Classic truck factor (Avelino et al. 2016): how many team members must leave, the most knowledgeable first, before more than half of the team's live work, weighted so goal-linked and due-soon items count more, has nobody who knows it.
>
> They can differ because the classic truck factor counts all of the team’s work at once, while one absence looks only at critical work: one person who alone knows one critical item makes it 1, even when the team as a whole survives several people leaving.

| #   | Screenshot                                             |
| --- | ------------------------------------------------------ |
| S1  | Fragile work: coverage line, ranked items, Why column  |
| S2  | The two bus-factor cards and the contrast banner       |
| S3  | Absence simulator with the stalled item and its backup |
| S4  | "Requests for me" as Sam                               |
| S5  | Item panel: brief with "Decisions & why" and citations |
| S6  | PAY-1 "was 0.77 → 0.56" and the coverage line          |
| S7  | Rovo agent answer and the Claude Code MCP call         |
| S8  | Fresh site: the sample banner, then the Orbit scan     |

**Narration for 2:50–3:30** (the engineering report on screen, scrolled slowly):

> How do we know it works? We wrote the right answers for two teams we'd never run it on, and
> committed them first. On Orbit, the frozen engine met 41 of 46; we traced every miss and left
> the answers as written. Take out the Teamwork Graph walk, and backups get worse; take out
> the workload cap, and we'd pick someone already overloaded. Feed the brief a wrong number or
> the wrong person: all eight rejected. And someone who can't open an item never learns it
> exists, not even as a count. Every number here links to its test.

## Technological implementation

"A genuine, working, non-trivial implementation when tested, not a shallow wrapper or a single
hardcoded demo path."

| Claim                                                                                                                                  | Evidence                                                                                  | Video      | Shot | Status |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------- | ---- | ------ |
| A real engine, not a wrapper: recency-weighted knowledge, K = 1/Σs², fragility, R6 vs R7, personalized PageRank                        | `src/engine/`, README "How it works"                                                      | 0:15, 0:55 | S1   | ✅     |
| Measured against a ground truth in CI (FIND, PICK, briefs, writes)                                                                     | [evaluation.md](evaluation.md), `npm run eval -- --check` in CI                           | —          | —    | ✅     |
| A second org, ground truth committed blind                                                                                             | [evaluation.md](evaluation.md) "Harbor Logistics" (`e36b3ba`)                             | —          | —    | ✅     |
| One-page engineering report: every number linked to its source, "pending" until measured                                               | [engineering-report.md](engineering-report.md)                                            | 2:50       | —    | ✅     |
| Beats simple baselines from the same candidate pool, misses and ties reported                                                          | [evaluation.md](evaluation.md) "Baselines"                                                | —          | —    | ✅     |
| Works on any judge site: empty, tiny, no Teams, Jira-only, large, partial permissions, graph/AI/Rovo off                               | `tests/judge-sites.test.ts`, [golden-matrix.md](golden-matrix.md)                         | 3:30       | S8   | ✅     |
| Real-site run by the judge path                                                                                                        | [fresh-site.md](fresh-site.md) (expected results committed first)                         | 3:30       | S8   | ⬜     |
| Real scan time, measured (seconds, graph/REST requests on screen)                                                                      | P1; replaces the 300 ms/call simulation in judge site e                                   | —          | —    | 🟡     |
| Survives Atlassian outages: 429s and wrapped 429s wait and resume; secondary inputs never degrade a scan; request ids kept for support | D1, D3, D14; `tests/scan-job.test.ts`; [atlassian-report-twg.md](atlassian-report-twg.md) | —          | —    | ✅     |
| Decisions written down and followed                                                                                                    | [decisions.md](decisions.md) D1–D15                                                       | —          | —    | ✅     |
| Tests                                                                                                                                  | 449 tests; engine lines 98.5%, branches 88.2% ([quality-bar.md](quality-bar.md))          | —          | —    | ✅     |
| Live parity and live runs                                                                                                              | [parity.md](parity.md), [step3-live.md](step3-live.md), [step4-live.md](step4-live.md)    | —          | —    | ✅     |

## Design

"A complete, coherent product experience, not just a technical proof of concept."

| Claim                                                                                                                      | Evidence                                                                                                         | Video | Shot | Status |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----- | ---- | ------ |
| The first 60 seconds explain themselves: welcome strip, Find → Pick → Draft links                                          | Understudy page; [usability-test.md](usability-test.md)                                                          | 0:15  | S1   | ✅     |
| Sample mode on first open, one click to and from your own scan                                                             | `tests/sample-mode.test.ts`, `tests/visibility.test.ts`                                                          | 3:30  | S8   | ✅     |
| Plain words; no codes or maths on screen, even for old stored scans                                                        | `tests/no-maths-in-ui.test.ts`                                                                                   | all   | S1   | ✅     |
| Every error, empty and loading state says what happened and what to do                                                     | `ErrorNote`, skeleton, readiness notes; golden matrix                                                            | —     | —    | ✅     |
| The same tabs for every viewer; the backup's requests come first when waiting                                              | `static/ui/src/App.tsx` (10 Dec fix)                                                                             | 1:20  | S4   | ✅     |
| One look on every surface: project page, issue panel, byline, Rovo                                                         | screenshots                                                                                                      | 2:30  | S7   | ⬜     |
| A real privacy policy and terms; personal data reported weekly (closed → erased, renamed → updated), as Atlassian requires | [data-handling.md](data-handling.md#privacy-policy), [TERMS.md](../TERMS.md), D17, `tests/personal-data.test.ts` | —     | —    | ✅     |
| Runs on Atlassian on both environments: development 6.8.0, production 2.0.0 (10 Dec)                                       | [data-handling.md](data-handling.md) eligibility table                                                           | —     | —    | ✅     |
| Usability sessions with 2–3 people                                                                                         | [usability-test.md](usability-test.md)                                                                           | —     | —    | 🟡     |

## Potential impact

"A credible, specific case for solving a real problem for a real audience."

| Claim                                                                                                         | Evidence                                                                                     | Video     | Shot  | Status    |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------- | ----- | --------- |
| The problem: work only one person understands stalls when they're out                                         | README "The problem"                                                                         | 0:00      | —     | ✅        |
| Who it's for: software team leads before holidays, on-call changes, leave, attrition                          | README, Devpost                                                                              | 0:00      | —     | 🟡        |
| The prevention loop runs before anyone is out: find, pick with consent, draft, train                          | step4-live.md; golden matrix                                                                 | 0:55–2:10 | S3–S5 | ✅        |
| The sample's first look tells the story: a plan in progress, a plan done, fragility down 11% (engine numbers) | `tests/sample-mode.test.ts`                                                                  | 3:30      | S8    | ✅        |
| One line shows the team getting ready: backups who said yes, plans, fragility since the first scan            | D15; `tests/coverage.test.ts`; eval: Northwind load −27% / −38% when every backup is trained | 2:10      | S6    | 🟡 (live) |
| Measured live: a completed handover lowers PAY-1 0.77 → 0.56                                                  | [step4-live.md](step4-live.md)                                                               | 2:10      | S6    | ✅        |
| Industry statistics, with sources (never invented)                                                            | README                                                                                       | —         | —     | ⬜        |
| Quotes from 2–3 users                                                                                         | _placeholder: usability sessions_                                                            | —         | —     | ⬜        |

## Innovation

"Creative and novel, and differs from existing concepts."

| Claim                                                                                                            | Evidence                                                                               | Video | Shot | Status |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----- | ---- | ------ |
| "One absence stalls work" (R6) next to the classic truck factor (R7): they disagree on Northwind (1 vs 3)        | README, eval "Bus factors"                                                             | 0:35  | S2   | ✅     |
| Backups come from the Teamwork Graph **and say yes themselves**; a yes lowers fragility on the next scan         | D10, `tests/handover-service.test.ts`                                                  | 1:20  | S4   | ✅     |
| Every claim in a brief is cited and machine-checked (exists, ≥ 30% overlap, its numbers, its people), or dropped | D8, eval "DRAFT"                                                                       | 1:40  | S5   | ✅     |
| "Why not just ask an AI?": computed, explained, consented, cited, acted on, measured                             | README, Devpost                                                                        | —     | —    | ⬜     |
| Compared with what teams use today (Jira assignee, profiles, page owners, AI chat)                               | README comparison table                                                                | —     | —    | ⬜     |
| Beats the baselines                                                                                              | [evaluation.md](evaluation.md): FIND beats (iii) on both orgs; PICK ties (i) on Harbor | —     | —    | 🟡     |

## Presentation

"The video clearly demonstrates the project working end-to-end; the pitch says what problem,
who it's for, why it matters; easy to follow."

| Claim                                                                | Evidence                           | Video | Shot  | Status            |
| -------------------------------------------------------------------- | ---------------------------------- | ----- | ----- | ----------------- |
| 3:00 (rules: under 5:00), each beat tied to a criterion              | [video-script.md](video-script.md) | all   | —     | 🟡                |
| README for judges: pitch, "Try it in 3 minutes", what degrades where | README                             | —     | —     | 🟡 (link pending) |
| Devpost text and 8 captioned screenshots                             | Devpost                            | —     | S1–S8 | ⬜                |

## Rules checklist (Codegeist 2026)

Source: the [official rules](https://codegeist2026.devpost.com/rules). Devpost refuses automated
fetches, so these lines come from search excerpts of that page and from several event listings
that agree; **re-read the rules page in a browser before submitting** and tick each line there.

| Requirement                                                                                           | Where we meet it                                                                                | Status |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------ |
| Deadline **22 Dec 2026, 12:00 PT** (20:00 UTC)                                                        | Submit by 21 Dec (CLAUDE.md roadmap)                                                            | ⬜     |
| Demo video **under 5 minutes**, public on YouTube, link on the form; judges needn't watch past 5 min  | [video-script.md](video-script.md): 3:00                                                        | ⬜     |
| Video shows the app working end to end, as built (judged under Presentation)                          | Every beat is a live screen on understudy-judge-test                                            | ⬜     |
| An **installation link** that works in a judge's test environment, with install and test instructions | README / Devpost "For judges", Option 2 (production sharing link)                               | ✅     |
| The app works as shown in the video and the description                                               | Same production version for video and judges; no "Dev" badge (J)                                | 🟡     |
| Built on Forge                                                                                        | manifest.yml                                                                                    | ✅     |
| Category chosen: **Apps for Software Teams**                                                          | Devpost form                                                                                    | ⬜     |
| A submission can **win at most one bonus prize** (plus one grand prize)                               | Lead with **Best Teamwork Graph integration** (D3); Rovo and MCP are shown but not the headline | ⬜     |
| A Marketplace listing is only needed for the separate "Best Marketplace published app" bonus          | Not entered; the sharing link is the install path                                               | ✅     |
| Judging: five criteria (map below)                                                                    | This document                                                                                   | 🟡     |

Unconfirmed until read in a browser: the exact criteria weights (we assumed 20% each), any
repository or licence requirement (the repo is public, MIT), and anything about test accounts.

## Bonus prizes

| Prize                           | Claim                                                                                                                                                                                                                                                                                    | Evidence                                                                                                                                                               | Video | Status |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------ |
| Best Teamwork Graph integration | Graph first, as the user: nine curated queries `spacesByAtlassianTeam`, `atlassianTeamsBySpace`, `atlassianTeamMembers`, `jiraSpaceWorkItems`, `jiraWorkItemComments`, `jiraWorkItemGoals`, `confluencePageContributors`, `atlassianUserAssignedJiraWorkItems`, `atlassianUserWorkQuery` | `src/adapters/twg/queries.ts`; [spike-teamwork-graph.md](spike-teamwork-graph.md)                                                                                      | 0:55  | ✅     |
|                                 | The graph share is stated on every scan (77% on PAY live); every REST use is logged with its reason (D3)                                                                                                                                                                                 | [parity.md](parity.md); Data sources line                                                                                                                              | 0:15  | ✅     |
|                                 | Every call as the viewer (`asUser`), so people only see what they can open (D13)                                                                                                                                                                                                         | D1, D13; `tests/visibility.test.ts`                                                                                                                                    | —     | ✅     |
| Best Rovo agent                 | Agent with 3 actions (one CREATE, confirmed), the `understudy-absence-planning` skill, the coverage answer                                                                                                                                                                               | manifest; step4-live.md                                                                                                                                                | 2:30  | ✅     |
| Best MCP app                    | `rovo:mcp` read-only `get_backup_for_item` and `simulate_absence`, called from Claude Code as the user                                                                                                                                                                                   | [distribution.md](distribution.md) §5 (S9): Run 1 failed (17 Dec, fixed); Run 2 calls pass (17 Dec), panel comparison to do. **Not selected**: we enter Teamwork Graph | 2:30  | ⬜     |

## Who sees whose scan (D13)

Once anyone has scanned a project, every viewer sees that scan filtered to what they can open:
hidden work is never counted, titled, keyed, explained, cited or briefed; the viewer is told "Some
items you can't open are left out." Before any scan, the labelled sample is the default. Tested
surface by surface (page, issue panel, byline, plans, coverage, stored briefs, Rovo / MCP) in
`tests/privacy-path.test.ts`, `tests/visibility.test.ts` and judge-site case (f).
