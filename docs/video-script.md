# Video script (3:00)

The rules allow under 5 minutes ([judging.md](judging.md#rules-checklist-codegeist-2026)); we
aim for **3:00** so every second is used. Recorded on **understudy-judge-test**, production
install, at 1440×900 or larger, browser zoom 100%, as the **admin** unless a beat says
otherwise. Every screen below exists today. Voiceover is about 150 words a minute.

**Live-data flags.** ⚠️ marks a click that writes or changes stored data. Everything else only
reads. Before recording: don't rescan any project (the numbers below are the stored scans);
check that ORB-1 still shows 0.65, Sam declined, Lena pledged and the plan ORB-37.

## 0:00–0:12 The problem

- **Screen:** Jira → ORB board, Mei's avatar on most cards.
- **On-screen text:** "If someone's out tomorrow, who else knows their stuff?"
- **Voiceover:** "Every team has work only one person really understands. You find out when
  they're out. Understudy finds it first, picks a backup, and drafts the handover, before
  anyone is out."

## 0:12–0:40 FIND (PAY)

- **Clicks:** Jira → **Northwind Payments (PAY)** → **Understudy** in the sidebar.
- **Show:** the **Fragile work** list; the card "One absence stalls work: 1"; Billing retries
  (PAY-1) high, with its Why: known only by Priya, linked to the goal, due soon. Hover the
  card's info for the classic truck factor.
- **On-screen text:** "Scores work, never people."
- **Voiceover:** "Understudy reads who really worked on what from Atlassian's Teamwork Graph,
  as you. Billing retries is the most fragile item: only Priya knows it, and it's tied to a
  goal. One absence, Priya's, would stall this team's critical work."

## 0:40–1:15 PICK (ORB-1, the consent loop)

- **Clicks:** Jira → **Orbit (ORB)** → **Understudy** → **Offline sync** row → **Backup →**.
- **Show:** **Suggested understudies**: Lena with "said yes"; Sam with "declined" (moved
  down); Ali flagged **Over capacity**. Each with its reason from the graph.
- **Do not click** "Ask to be backup" ⚠️ (it sends a real request).
- **Optional cut-in (already recorded state, no click):** Lena's **Backup requests for you**
  screen, logged in as Lena, showing her answered request.
- **Voiceover:** "For Offline sync, Understudy looked for people close to the work in the graph,
  and skipped Ali, who already has too much open. It asked Sam: Sam said no, and Understudy
  moved on. It asked Lena, and only Lena could answer, as herself. She said yes."

## 1:15–1:45 DRAFT

- **Clicks:** in the same panel, **Handover brief**.
- **Show:** "Decisions & why", each with a citation; click one citation to open its comment.
  Scroll to the claims the check dropped, with the reason.
- **Clicks:** **Handover plan** → **Create handover plan** ⚠️ (safe: ORB-37 exists, so it writes
  nothing and shows "Already done · Nothing new was written"). Then open **ORB-37** in Jira.
- **Do not click** "Regenerate" ⚠️ (may draft a new brief, about $0.01).
- **Voiceover:** "The brief carries the decisions and why they were made. Every decision cites a
  real comment or page, and the app checks it; what fails is dropped, and shown. A lead
  approves one write: a handover task in Jira. Press it twice and nothing new is written."

## 1:45–2:10 PROOF

- **Show:** ORB-1's before → after: **0.85 → 0.65**, and its Why: "backup Lena said yes" and
  "Lena has started: took ORB-8". Then the **Team coverage** line: "fragility down 20% since 11
  Dec".
- **Cut to:** [engineering-report.md](engineering-report.md) on GitHub, the two blind
  predictions highlighted: 0.77 predicted / 0.78 live; 0.63 predicted / 0.65 live.
- **On-screen text:** "Predicted in git before it happened."
- **Voiceover:** "Risk only drops when something real happens: a yes, then real work. We wrote
  down both numbers before they happened, and both landed within two hundredths. On day two
  our own task made the number drop; we caught it, and our writes never count."

## 2:10–2:25 Trust (Priya)

- **Clicks:** log in as **Priya** (separate browser profile), ORB → Understudy → **ORB-2**.
- **Show:** no trace of the restricted page "Partner push terms": "Some items you can't open
  are left out."; and "A brief exists, but it is only shown to people who can open all of its
  sources."
- **Voiceover:** "Everyone sees the same scan, filtered by their own access. Priya can't open
  one page, so it never appears: not its title, not a count."

## 2:25–2:40 Rovo

- **Clicks:** Rovo chat → **Understudy** agent → type "Who covers ORB-1 if Mei is out?"
- **Show:** the answer citing ORB-1, Lena first, Ali flagged over capacity, and the source line.
- **Voiceover:** "The same answers in Rovo, and in Claude or any MCP client through two
  read-only tools."

## 2:40–2:55 Rigour

- **Show:** GitHub README → **Rigour** → the engineering report: Orbit **41/46, 5 misses**;
  NREL scored live, **2 misses**; ablation; 8 of 8 bad citations rejected.
- **Voiceover:** "Every expected result was committed before the data existed, and every miss
  is listed, not hidden."

## 2:55–3:00 Close

- **On-screen text:** "Understudy: find it, pick a backup, draft the handover, before anyone is
  out."
- **Voiceover:** "Score work, never people. AI drafts; people decide."

## Before uploading

- Total ≤ 3:05; captions on; no secrets, emails or tokens in frame (the judge site's account
  menu shows a name only).
- Upload to YouTube as **public**; put the link on the Devpost form.
