# Devpost submission

Kept in sync with the README and [judging.md](judging.md). Every claim below is either measured in this repo (linked) or
quoted from a public source listed under "Sources"; anything we couldn't confirm was dropped.

## For judges

**Option 1: the judge login (recommended, 3 minutes)**
Log in at **https://understudy-judge-test.atlassian.net** with the judge account:

- Email: `rudranshpalta+judge@gmail.com` · Password: in the Devpost testing instructions
- The judge account can't open the restricted page "Partner push terms", so step 4 of the tour
  shows the privacy view.
- The site was built for judging (11–13 Dec): six people in five Atlassian Teams, the projects
  **PAY** and **NWPLAT** (Northwind), **ORB** (Orbit), **NREL** (Northwind Reliability) and
  **RW** (a replay of real open-source history), goals linked to work items, the Teamwork Graph and Rovo.
  Every expected result was committed to git **before** the data was seeded.
- Please read rather than write: don't comment on, reassign or answer requests on work items.
  Comments and assignments become signals in the next scan, and the numbers below would move.

**The 3-minute tour** (each step is a screen that exists today):

1. **FIND, PAY → Understudy.** "One absence stalls work: 1". Billing retries (PAY-1) is high,
   goal-linked and known only by Priya; the Why column says why.
2. **PICK, ORB → Understudy → Offline sync (ORB-1).** The consent loop, answered by the people
   themselves: Sam was asked and **declined** (moved down), Lena was asked and **said yes**. The
   item's fragility went **0.85 → 0.78** after Lena's yes and **0.78 → 0.65** after she took a
   real piece of the work (ORB-8). Both drops were **predicted in git before they happened**
   (0.77 and 0.63, each within ±0.02). The Why text names both causes.
3. **DRAFT, ORB-1 → Brief.** "Decisions & why", each with its citation; dropped claims are
   listed with the reason. The handover plan is one Jira child task (ORB-37), and pressing it
   again says "Already done · Nothing new was written".
4. **Trust, ORB-2.** The judge account can't open the Confluence page "Partner push terms". Its
   title, its decisions and even how many items are hidden never appear; the page says only
   "Some items you can't open are left out." (the same check we ran as Priya).
5. **Blind validation, NREL → Understudy.** A project whose results were written down before it
   existed: the on-call runbook only Omar knows is first; the rollback work Sam and Ali share is
   correctly low (the negative control); the approver who only commented is never named a
   knower. Scored with its misses in [docs/fresh-site.md](docs/fresh-site.md).

**Option 2: install it on your own site**
[Install Understudy](https://developer.atlassian.com/console/install/68fd3d25-70ea-4c28-a1f5-6d51ef8290f0?signature=AYABeI7MgWL42XK%2F19eL3q%2BoPTMAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBzyRZMDXjBWtrjavEJd8w%2FAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDBBBaIpm9r4I0aTEBQIBEIA7R5I2OKCzS6Z4YGhsjwRPgBNvLSmHidW0DMfYQFNbwqQmtYtfgC6bjBOAGL4ctzC5NU9X2ax%2FmX5zhMoAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH27JBoi863WBGDrL1467fWAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMxnMiFDcqY%2BAxEolfAgEQgDvlC%2BNCbhu%2BZF86X8D9H2LwTSC9CnLtReQ6nEle8RYEchND6Th6%2BgFcPLpAIaMu7I0nmEvIuBLVfff8tAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAel0eMV7tViWnULfMVwjsvkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyeR65Dgn3g%2FA%2FbzO0CARCAO%2Bx8Zpfaw4NAMav7vCPRUPzubx%2B64b%2F3wF8qhzD4fVfSfJN3CDPLz%2BVDoH6ZWs%2FvcGhovhwT0gqfFLnAAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKy2wsorozSQTGpvWR%2BjaU3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIt%2FSFp0oYfvMbaDDe3K7sXhCrgrKMrmenH7biUjd2ztWpSXO%2BsOpNBvk7KpD4MJ%2Bni5Sp0pwGG4kPOLeJoFWYUThk%3D&product=jira&product=confluence). You need to be an organization admin (anyone who created their site is).
Understudy opens on a labelled sample team first, so nothing is empty. Then press "Scan your
own team" to see it on your data. The Understudy Rovo agent works there too: we tested on a
brand-new free developer site (10 Dec), where the agent was listed and answered from the
sample. A new site has little work history, though, which is why we also provide Option 1.

**Using goals on your own site:** a new site may not have Atlassian's free **"Atlassian Home for
Jira Cloud"** app. Without it, goals can't be linked to work items, and Understudy treats every item
as not goal-linked (importance then comes from due dates, priority, scope and blocking). Install it
from the Atlassian Marketplace to use goals.

**Projects created after you install:** Jira adds the Understudy tab only to projects that
existed at install time. In a newer project, open the project's sidebar, choose **+** →
**Apps** → **Understudy** → **Add to navigation** (seen 11 Dec on a fresh site).

**Option 3 (optional): our original demo site.** https://one-atlas-ozgd.atlassian.net, where
Understudy was built (development install, Northwind Payments and Platform). It stays up through
judging but isn't needed; Option 1 has everything it has.

**Why several options?** Understudy reads your team's real work history through the Teamwork
Graph. A brand-new site has almost none, so Option 1 shows what it does for a real team, and
Option 2 shows it works on any site.

## Inspiration

"If someone's out tomorrow, who else knows their stuff?" Every team has work that only one
person really understands, and it shows up at the worst time: a holiday, a sick day, a
departure. Research on open source puts numbers on it: Nourry et al. computed the truck factor
of over 36,000 projects and found that "89% of our studied projects have experienced losing
their core development team at least once", and that "only 27% of projects that were abandoned
were able to attract at least one new TF developer" ([arXiv 2412.00313](https://arxiv.org/abs/2412.00313)).
Teams usually notice after the person is gone. We wanted the warning, the backup and the
handover to exist **before** anyone is out.

## What it does

Understudy works in three verbs, plus the proof that they helped:

- **FIND** the live work (Jira epics and items, Confluence pages, goals) that only one person
  really understands, ranked by fragility with its reasons in plain words. Two team numbers:
  "one absence stalls work" (the smallest group whose absence stalls critical work) and the
  classic truck factor.
- **PICK** a backup ("understudy") for each item from the Teamwork Graph: people close to the
  work who did real work on it or next to it, weighed against their open items. Over-capacity
  people are flagged, never suggested. The backup is **asked**, and only they can answer, as
  themselves. If only newcomers are free, it says so.
- **DRAFT** a handover brief with "Decisions & why", where every decision cites a real comment
  or page section and is checked against it. A lead approves one write: a handover task in Jira.
- **Prove it.** The team coverage line ("1 of 2 fragile items have a backup who said yes ·
  fragility down 20% since 11 Dec") moves only when real things happen: a yes, or the backup
  doing real work. Our own handover task is never counted as knowledge.

Surfaces: a Jira project page, the issue panel, a Confluence byline badge, a Rovo agent with a
skill, and two read-only MCP tools (`get_backup_for_item`, `simulate_absence`).

## How we built it

- **Forge**, Custom UI with Atlassian Design System components, Forge SQL and KVS, Runs on
  Atlassian eligible on both environments ([data-handling.md](data-handling.md)).
- **Teamwork Graph first**, always as the user: nine curated queries for team spaces, members, work
  items, comments, goals, page contributors and each person's assigned work. REST is a logged
  fallback, and every scan states its graph share (77% on PAY, 8 Dec).
- **The engine** (TypeScript, pure functions, frozen and hashed as `engine-v2`): knowledge
  shares from recency-weighted graph edges, K = 1/Σs², fragility F = I·min(1, max(0, 2−K));
  personalized PageRank for closeness; an exact search for "one absence stalls work".
- **Forge LLM** (Claude) drafts the brief with a forced tool call; the app verifies every
  citation (source exists, ≥ 30% content overlap, every number in the source, every named
  teammate wrote it or is in it) and drops what fails, showing why.
- **Rovo agent** with three actions (one CREATE, confirmed by Rovo) and the
  `understudy-absence-planning` skill; **`rovo:mcp`** exposes the two read-only tools.
- **Privacy:** one scan, filtered per viewer by their own Jira and Confluence access; hidden work
  is never titled, counted or cited, and access removed after a scan disappears within 10
  minutes.

## Rigour

- **Expected results written before the data existed.** Orbit's truth was committed before any
  engine run: **41/46, 5 misses**, each traced to our expectations, truth file unchanged
  ([orbit-offline.md](orbit-offline.md)). NREL's was committed before it was seeded: 8
  situations scored live, **2 misses**, 3 not recorded ([fresh-site.md](fresh-site.md)); one
  miss was the citation check dropping true decisions, which re-scores 4/4 after the D25 fix.
  Harbor, a second blind org: 14 of 16.
- **Two live blind predictions**, committed before the action: ORB-1 after Lena's yes,
  predicted 0.77 / live 0.78; after her first real work, predicted 0.63 / live 0.65 (both
  within ±0.02).
- **Ablation, sensitivity, repeatability:** each component's effect measured on three orgs
  (recency weighting showed no measurable effect, and we say so); 26 settings around the
  defaults leave every backup unchanged; 5 runs per org are byte-identical, in CI.
- **Adversarial citations:** 8 of 8 must-reject fixtures rejected, 0 of 4 faithful lost.
- **Misses we found live and fixed** (each a numbered decision in
  [decisions.md](decisions.md)): our own handover task counted as knowledge (D21), true
  decisions dropped by the citation check (D20, D25), mixed workload counts (D23).
- 450 tests; one-page summary: [engineering-report.md](engineering-report.md).

## Challenges

- The Teamwork Graph is user-only, so the scan runs as the person who clicks, in resumable
  batches under Forge's limits, and survives rate limiting by pausing and resuming.
- On day 2 our headline number dropped 19%, and it was our own write. Finding that before a
  judge did changed how we treat every app-created item.
- Being honest about misses: the truth files never change to match the output.

## What's next

- **Carry risk along dependency links:** today each item is scored alone; a fragile blocker
  doesn't yet raise the item it blocks.
- **"One absence stalls work" for 2-person teams:** today R6 and R7 are hidden under 3 members.
- Departure mode (a planned leave, not a short absence).

## How it differs from apps we found

| App (Marketplace)                                                                                                                     | What its listing says it does                                                                                      | Difference                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [Meridian People & Skills Hub](https://marketplace.atlassian.com/apps/3737897377/meridian-people-skills-hub) (Elevatic, Early Access) | "Find experts and map team skills in Jira and Confluence"; "Flag single points of failure before a project starts" | Maps **skills of people**; Understudy scores **work items**, never people, picks a consenting backup per item and drafts the handover         |
| [TeamBit Steward](https://marketplace.atlassian.com/apps/1213107504/teambit-steward) (TeamBit)                                        | "Offboarding for Jira and Confluence: find orphaned work … then reassign them safely"; "pick a successor"          | For a user who is **leaving** (ownership and admin cleanup); Understudy prepares **before** any absence, asks the backup, and cites decisions |
| [Offboarding Map for Jira](https://marketplace.atlassian.com/apps/149495416/offboarding-map-for-jira) (Quietfail Apps)                | "See exactly what breaks before you deactivate someone"; "it finds dependencies, it does not reassign them"        | An admin inventory at deactivation; Understudy measures knowledge from the Teamwork Graph and tracks risk going down                          |

None of the three listings mentions the Teamwork Graph or an AI-drafted, cited handover.

## Sources

- Nourry, Kondo, Saito, Iimura, Ubayashi, Kamei, "Myth: The loss of core developers is a critical
  issue for OSS communities", arXiv 2412.00313, 2024: <https://arxiv.org/abs/2412.00313>
  (figures quoted from the abstract).
- Marketplace listings above, read 13 Dec 2026.
- **Dropped (not confirmed from a primary page):** Panopto's "$47 million" and "42% of
  knowledge is unique to the individual" (the release page now 404s; the report is gated; only
  the survey size, 1,001 US employees with YouGov, is on
  [Panopto's page](https://www.panopto.com/ebooks/valuing-workplace-knowledge/)); a "40%"
  figure on Atlassian's knowledge-sharing page (its text did not load); any Team Playbook or
  Engineering Handbook framing (no page we found says it).
