# WS-03 scenario register

Executable evidence is
`apps/api/tests/integration/instruction-delivery.test.ts` against disposable
`becomuna_test_ws03_http`. It uses the production OIDC verifier with the local
synthetic issuer and the generated `@becomuna/sdk`.

| Scenario             | Result         | Verified evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API-E2E-05 / WS03-01 | Passed locally | Assigns facilitator; schedules/replays current session; reserves room; creates/assigns supervision; checks in primary; opens run; lists participant; releases activity; records observed and response participation; records/revises attendance; registers/pairs/disconnects shared device; checks in learner; hands off to eligible backup; rejects unauthorized pickup; authorizes valid pickup; checks out duty; finishes run. Independent SQL readback is `completed | ended | 0 open presence | 0 open device | late | released`; pairing digests are cleared. |
| WS03-02              | Passed locally | Stale attendance head receives 409; zero-capacity room and overlapping room receive 409; unassigned outsider open is concealed as 404; future occurrence is rescheduled with expected timestamps, cancelled, and exact retry is successful.                                                                                                                                                                                                                              |
| WS03-03              | Passed locally | Primary/backup eligibility decisions are pinned; unchecked or wrong-duty paths fail closed; wrong collector does not mutate presence; valid pickup atomically records departure; shared device is policy-pinned and cleaned.                                                                                                                                                                                                                                             |
| WS03-04              | Passed locally | Session participant and facilitator queue projections are exercised after closure; the facilitator receives the completed session and released duty. A self-paced learner schedule is empty and the schedule command is 422.                                                                                                                                                                                                                                             |

Additional required regressions:

- Existing `reference-workflows.test.ts` and `programs-enrollment.test.ts`.
- Database `run_scenarios.py`: 16 scenario files and four concurrency races.
- Fresh/upgrade/compiled migration equivalence, including 0014 (branch-era
  proposed id 0010) and application
  versus PUBLIC grants.
- Generated contract and SDK drift checks.

Phase 03 status: `instruction-delivery.test.ts` is part of
`npm run test:integration` in the repository workflow and passed in exact-head
[verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087)
at `909cc11` (migrations through `0017`, PostgreSQL 18 service). The branch-era
record that follows is retained as history.

Only the local PostgreSQL 19 disposable run is complete in this workstream
branch. PR [#16](https://github.com/bryanhkelly/becomuna/pull/16) repeated it on
the repository's PostgreSQL 18 CI service in verify run
[47265740998](https://github.com/bryanhkelly/becomuna/actions/runs/47265740998).
No Neon primary, production or live-identity action was performed.
