# Usability test (Step 5 Part B)

A 15-minute session with 2–3 people who have never seen Understudy, on a site with Understudy
installed and **no scan yet** (so they start on the sample). The facilitator only watches and
takes notes. **No telemetry:** the app has no analytics, so nothing about these sessions is recorded beyond Atlassian's usual operational logs. The only thing
kept in the browser is "welcome strip dismissed" (local storage). Notes are written by hand
and summarised below with no names.

## Setup

- Open any Jira project → **Apps → Understudy**. Don't explain anything.
- Read aloud: "This app helps teams prepare for absences. Think aloud as you go."
- Per task, record: done without help (yes/no), time, clicks, and the words they used.

## Tasks

| #   | Task (read aloud)                                                    | Success looks like                                                                         | Verb  |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----- |
| 1   | "In your own words, what does this app do?" (after 60 s on the page) | Mentions work only one person knows, or backups before someone is out                      | FIND  |
| 2   | "Which piece of work is most at risk, and why?"                      | Points to Billing retries; reads the "Why" column or the hover (only Priya knows it)       | FIND  |
| 3   | "Priya is out over the holidays. What stalls, and who could cover?"  | Opens **Absence simulator** (Priya out 15–31 Dec is preset); names Sam for Billing retries | PICK  |
| 4   | "Show me what Sam would need to read before covering."               | Opens the item panel (≤ 2 clicks); finds the brief's "Decisions & why" and a citation      | DRAFT |
| 5   | "Now try this on your own team."                                     | Finds **Scan your own team →** and understands that asking and Jira tasks start there      | all   |

## What we look for

- Words that confused them (log every one; "R6", "K", "PageRank" should never be needed).
- Any dead end, empty screen or error without a next step.
- Whether they noticed the sample banner and knew the data was not theirs.
- Whether "Score work, never people" held: did anyone read a screen as ranking people?

## Results

| Session | Date              | Tasks done unaided | Confusing words | Changes made |
| ------- | ----------------- | ------------------ | --------------- | ------------ |
| 1       | _to run (Part D)_ |                    |                 |              |
| 2       | _to run (Part D)_ |                    |                 |              |
| 3       | _optional_        |                    |                 |              |

## Independent check

On the fresh site ([fresh-site.md](fresh-site.md), project ORB, after the day-1 scan). Each
tester (2–3) gets only the README and these three tasks, with no hints. Success means done
unaided; time runs from the first click to the answer.

| Task                          | Success when the tester…                                   |
| ----------------------------- | ---------------------------------------------------------- |
| A. Find the most fragile item | names **Offline sync**                                     |
| B. Find who covers it         | names **Sam**, and says why Ali isn't the pick             |
| C. Create the handover        | gets a confirmed plan (or "already done") for Offline sync |

| Tester | A (done · time) | B (done · time) | C (done · time) | Notes |
| ------ | --------------- | --------------- | --------------- | ----- |
| 1      | _to run_        |                 |                 |       |
| 2      | _to run_        |                 |                 |       |
| 3      | _optional_      |                 |                 |       |
