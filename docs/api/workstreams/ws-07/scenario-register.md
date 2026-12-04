# WS-07 scenario register

| Scenario   | Status                 | Evidence boundary                                                                                                                                                                                         |
| ---------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WS07-01    | HTTP-executed          | `communications-journeys.test.ts` asserts draft, schedule, cancel, delivery intent, CRM prospect/list membership, and SQL readback. Live provider transport remains external.                             |
| WS07-02    | partial: HTTP-executed | booking trigger intent, feed read and mark-read asserted in API-E2E-06 (`reference-workflows.test.ts`); cancellation invalidation and retry/duplicate cases are not asserted through HTTP                 |
| WS07-03    | HTTP-executed          | Survey draft, question, branch, publish, campaign, invite, form, and response (including hidden-branch and replay) are asserted in `communications-journeys.test.ts`. Aggregate/disclosure remains WS-09. |
| WS07-04    | blocked                | requires WS-06 task/evidence consumer contract                                                                                                                                                            |
| API-E2E-09 | partial                | public interest token, invitation conversion and authenticated provider receipt remain external                                                                                                           |
| API-E2E-14 | partial                | survey journey is implemented; small-cell aggregate/export remains coordinated                                                                                                                            |

Phase 03 reconciliation (`909cc11`, exact-head [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087)): migration `0012-communications` is integrated and registered. Campaign, CRM and survey operations (19 of the 21 communications/CRM/survey operations) have no committed HTTP/SDK integration assertion, so WS07-01 and WS07-03 stay `implemented, not HTTP-executed`. The branch-era isolated-Neon direct-SQL checks in the handoff are history, not combined-tree evidence.

No source claims a real provider send, receipt, primary migration, or Neon HTTP execution.
