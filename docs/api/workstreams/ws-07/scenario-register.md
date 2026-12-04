# WS-07 scenario register

| Scenario   | Status                         | Evidence boundary                                                                                  |
| ---------- | ------------------------------ | -------------------------------------------------------------------------------------------------- |
| WS07-01    | implemented, not HTTP-executed | CRM, frozen audience, schedule, cancel and delivery-intent routes are generated; no live transport |
| WS07-02    | implemented, not HTTP-executed | booking/cancellation trigger, feed and read contracts; disposable PostgreSQL HTTP readback pending |
| WS07-03    | implemented, not HTTP-executed | survey authoring, branching and response routes; aggregate/disclosure remains blocked on WS-09     |
| WS07-04    | blocked                        | requires WS-06 task/evidence consumer contract                                                     |
| API-E2E-09 | partial                        | public interest token, invitation conversion and authenticated provider receipt remain external    |
| API-E2E-14 | partial                        | survey journey is implemented; small-cell aggregate/export remains coordinated                     |

No source in this branch claims a real provider send, receipt, primary migration, or Neon HTTP execution.
