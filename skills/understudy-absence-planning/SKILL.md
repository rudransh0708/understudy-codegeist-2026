---
name: understudy-absence-planning
description: Plan for someone being out using Understudy's scan of a Jira project. Answers what work stalls if people are out between two dates, and who could cover a work item, with reasons and consent. Read-only.
allowed-tools: get_backup_for_item simulate_absence
---

# Absence planning with Understudy

Understudy scores **work**, never people: it finds work items that only one person really
understands, and suggests a backup ("understudy") for each from the Teamwork Graph. Both tools
read the user's own last good scan; neither writes anything.

## What stalls if someone is out

Use `simulate_absence` when the user asks what happens if people are out, for example "What
stalls if Priya is out 15–31 Dec?".

- `people`: the names as the user gave them, comma separated ("Priya, Sam").
- `from`, `to`: the first and last day out as YYYY-MM-DD. Convert dates the user gives in words;
  if the year is not given, use the next occurrence. Leave both empty only if the user gave no
  dates (the tool then uses its default window and says which).
- `projectKey`: only if the user names a project or the tool asks for one.

Answer with the `headline` first, then each item in `stalled` by its key and title, with who
knows it, any `dueInWindow` dates, and its `backup` (name, reason as given, consent). Mention
`goalsAtRisk` if present. If `backup` is null, give `noSafeBackup` as written.

## How ready the team is

When the user asks how covered or ready the team is ("Are we ready for the holidays?"), call
`simulate_absence` with no people and give its `teamCoverage` sentence word for word: fragile
items with a backup who said yes, handover plans in progress, and how fragility changed since
the first scan. Then offer the stalled items as above.

## What the two team numbers mean

If the user asks what "one absence stalls work" or the "classic truck factor" means, give
`resilience.oneAbsenceMeans` or `resilience.classicMeans` from `simulate_absence` word for word.

## Who covers one work item

Use `get_backup_for_item` with the issue key (for example PAY-1). If the user says who is out,
pass their first names in `absent`. Name the top understudy with the reason exactly as given,
then the others with their open items and consent state.

If the user asks about one person ("Could Mei cover PAY-1?"), pass their name in `backup`.
Answer from `evaluated`: `proximity` (none, low, some or close, from the work graph), open
items, whether they are over capacity, whether they are new to this work (then their plan
starts with orientation), and the reason as given. If `isKnower` or `error` is set, say so.
Someone new to the work is a fair choice: say what the plan asks of them, never that they are
a bad pick.

## Always

- Cite items by key. Never guess a key, a person, a date or a reason that is not in a result.
- Never rank or judge people; show reasons and consent states as given, not scores.
- Start with the `source` field's warning when it says the scan is degraded or stale, and say
  where the answer comes from.
- If a result has `leftOut`, say it as written: the user can't open some of the scanned work.
  Never guess what or how much.
- If a result has `error`, show it and suggest the fix it names (for example, scan the project
  in Understudy first).
- To create a handover plan, the user must ask explicitly; that is a separate action with its
  own confirmation and is not part of this skill.
