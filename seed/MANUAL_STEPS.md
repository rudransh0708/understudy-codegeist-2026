# Northwind — manual steps (no API available)

Do these **after** `npm run seed` has finished and `npm run seed:verify` passes. They cover what the
seed can't do over REST: Atlassian Teams, the goal, and the goal's links to work items. Values
come from [`northwind.yaml`](northwind.yaml); keep them exactly as written, because
`seed/ground-truth.json` depends on them.

Site: <https://one-atlas-ozgd.atlassian.net>

Rules:

- Use only the six Northwind accounts: Priya Raman, Sam Okafor, Ali Haddad, Mei Lin, Omar Farouk
  and Lena Novak.
- Do not add anyone from the 21 sample teams, and do not edit those teams.
- Do not change any Jira work item or Confluence page. The seed owns them.

## 1. Teams

Open Atlassian Home and go to **Teams**.

| #   | Team name            | Type     | Members                                         | Linked spaces                                            |
| --- | -------------------- | -------- | ----------------------------------------------- | -------------------------------------------------------- |
| 1   | `Northwind Payments` | Official | Priya Raman, Sam Okafor, Ali Haddad, Lena Novak | Jira **PAY** (Northwind Payments), Confluence **NWP**    |
| 2   | `Northwind Platform` | Official | Mei Lin, Omar Farouk                            | Jira **NWPLAT** (Northwind Platform), Confluence **NWP** |

For each team:

- [ ] Create the team with the exact name above.
- [ ] Add exactly the members listed, and no one else. If the admin account is added
      automatically as the creator, remove it if the UI allows. If it doesn't, write it down here:
      the engine will see an extra team member.
- [ ] Link the team to both spaces listed. Use the team's **Linked work/spaces** section, or the
      space's settings, wherever the UI offers it.

## 2. Goal

Open Atlassian Home and go to **Goals**.

- [ ] Create the goal `Q1 2027: cut failed payments 30%`.
  - Type: **Objective**
  - Owner: **Omar Farouk**
  - Target date: **31 Mar 2027**
- [ ] Add one update to it, **as Omar if you can log in as him** (otherwise as the admin, and
      note that here):
  - Status: **On track**
  - Text: `Retries and 3DS are both in flight. First retry numbers expected mid-December.`

## 3. Link the goal to its two epics

Link exactly these two Jira epics to the goal as contributing work, and no others.

| Epic (key on this site, seeded 2026-12-03)                                             | Or find it with this JQL      |
| -------------------------------------------------------------------------------------- | ----------------------------- |
| Billing retries — [PAY-1](https://one-atlas-ozgd.atlassian.net/browse/PAY-1)           | `labels = nw-billing-retries` |
| 3-D Secure challenge flow — [PAY-5](https://one-atlas-ozgd.atlassian.net/browse/PAY-5) | `labels = nw-checkout-3ds`    |

- [ ] Open each epic and add the goal in its **Goals** field (or link the epic from the goal's
      side). Either direction is fine.
- [ ] Don't link Ledger reconciliation, Search reindex or any other item: the expected "critical"
      flags depend on exactly these two goal links.

## 4. Report back

- [ ] Tell Claude when you've finished.
- [ ] Report anything that differed from this checklist: an extra team member, the goal update
      posted as the admin, a field that wasn't available.
- [ ] Note the time, so the indexing-lag check can measure from it.
