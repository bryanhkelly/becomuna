# Reference workflows

The original six workflows below are foundation acceptance definitions, not an exhaustive current test inventory. Later scenarios, including REF-07, REF-08 and domain-specific workflows, are defined by current tests and applicable scenario specifications.

The original workflows run in `apps/api/tests/integration/reference-workflows.test.ts` through the generated SDK and a separate SQL readback. Personas live in `packages/database/schema/fixtures/api_foundation_seed.sql`. Harbor Learning Center and Open Fields School share one disposable database.

| Id     | Actor                           | Proof                                                                                                                                                                                                           |
| ------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REF-01 | Learner and teacher             | Sign-in, current session, class lists, roster denial for the learner, schedule, and cross-tenant schedule denial.                                                                                               |
| REF-02 | Teacher                         | The same class access and roster path used by REF-01, without a second class service.                                                                                                                           |
| REF-03 | Learner and teacher             | Submit, replay, conflicting key, wrong learner denial, grade, stale head, release, and a gradebook that shows only the released score. No credit award is created.                                              |
| REF-04 | Teacher                         | The same grade command and release used by REF-03.                                                                                                                                                              |
| REF-05 | Guardian                        | Dependents, slots, delegated context keeps the guardian as actor and returns `context_required` for the command, then the guardian books for the named learner, replays, races capacity, replaces, and cancels. |
| REF-06 | Payer, finance, staff, outsider | Personal invoice amounts 40, 15, and 25; void outstanding 0; organization invoice 125.5; other-tenant and unprivileged reads hidden.                                                                            |

The capacity race uses two concurrent bookings of one seat. One response is 201 and the other is 409. The database keeps one booked row.

## Scenario isolation

Use the existing disposable database and generated SDK infrastructure. Assign scenario-specific fixture IDs or isolate the database lifecycle where necessary; seed and authenticate explicitly. Independent scenarios must not rely on execution order, stale credentials or unscoped row counts modified by unrelated scenarios. Preserve intentional sequences within a single business lifecycle. Assert authorized outcomes and denied actions; verify persisted records and correction/replay behavior. Route rendering does not establish command success.
