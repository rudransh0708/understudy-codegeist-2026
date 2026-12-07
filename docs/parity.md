# Fixture vs live parity (Step 2)

**Status: pending.** The live run waits for the Teamwork Graph recheck (the open issue in
[spike-1c.md](spike-1c.md#open-issue-intermittent-not-permitted-to-query-this-organization)).
Nothing below is a live result yet.

## Offline parity (done)

`tests/adapters-contract.test.ts` checks the Teamwork Graph adapter against a site simulated
from the Northwind fixture. The site answers in the response shapes of the docs, with real
paging and injected failures. These are simulated responses, not live recordings. On that site:

- The top 5, every F, R6 = 1 and R7 = 3 (Priya, Ali, Sam) equal the fixture's.
- PAY-1 "Billing retries" ranks first.
- With `jiraWorkItemComments` failing, comments come from REST, each failure is logged with its
  request id, and the ranking holds.
- With the team lookup failing, the scan runs REST-only, labels the team "(approximated team)",
  and PAY-1 still ranks first.
- With 70% of graph calls failing at random, the snapshot stays consistent.

## Live parity (to do, in PAY)

1. Run the graph recheck: on the **Understudy (spike)** global page, run the probe and the
   Northwind check (it checks PAY and NWPLAT).
2. In PAY, open **Understudy** and press **Scan**.
3. Record the top 5, R6, R7, the data-sources line and any fallbacks next to the fixture:

| Check       | Fixture                        | Live |
| ----------- | ------------------------------ | ---- |
| Top 1       | Billing retries (PAY-1), Priya |      |
| Top 5       | from `npm run eval`            |      |
| R6          | 1                              |      |
| R7          | 3 (Priya, Ali, Sam)            |      |
| Graph share | n/a                            |      |
| Fallbacks   | n/a                            |      |

**Expected differences.** Live edge dates are approximations:

- an assignee counts from the item's creation;
- a page contributor counts from the page's last update.

Live comment dates are real. So the Fs can differ slightly, but the order should hold. Without
the Confluence scopes, page comments are missing (logged), which can raise a page's F a
little.

If the graph still fails, record the REST-fallback result here and keep the status
**pending**.
