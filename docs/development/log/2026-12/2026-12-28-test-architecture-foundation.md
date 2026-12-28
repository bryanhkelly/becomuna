# Test architecture foundation

## Meaningful changes

Owner-directed WS-ECOSYSTEM-STABILIZATION test reassessment, rebuilt on main at `b7ee73e8`. The canonical API and generated SDK are the path for business workflows and synthetic business data; raw SQL stays for database integrity, database function verification and the infrastructure bootstrap. The [test architecture standard](../../../engineering/TEST-ARCHITECTURE-STANDARD.md) defines the layers, where test state comes from and how a scenario moves, and forbids new seed files, new test environment variables and parallel harnesses.

The [inventory](../../../engineering/test-inventory.json) classifies all 103 scenarios (including `closure/` files and those included with `\ir`) and all 40 API integration suites. Scenarios: 79 database function, 19 database integrity, 1 infrastructure bootstrap, and 4 SQL business workflows to migrate. Seven newer scenarios that narrate lifecycles with few negative paths are marked for review against their API suites. Missing operations that block migration: professional services and sponsored funding (commerce), online live class join (instruction), learner-record access grants (programs), document intake for publication evidence (documents) and purpose-specific resource grants (resources).

There is one shared harness, `apps/api/tests/integration/support/disposable-api.ts`. It resets the database, applies only `api_foundation_seed.sql`, starts the identity provider and the API, and signs in through the canonical auth endpoint. It reads no environment variables beyond the existing ones. `disposable-launch-harness.ts` is folded into it and removed. `support/builders.ts` grants and accepts roles, authors, approves, publishes and adopts curriculum, and schedules sessions with activity-plan sync, all through the SDK. `programs-enrollment`, `reference-workflows` and `website-template-install` use the harness, and COM-02 uses the builders.

`npm run architecture:check` runs `scripts/check-test-architecture.mjs`. It fails on unclassified scenarios or suites, new SQL business workflows, raw writes above or below a file's recorded ceiling, a new suite-local harness, an ORM or query builder, or product code branching on a test environment. Ceilings only decrease.

The twelve suites first listed as debt now use the shared harness. They moved without new fixtures, environment variables or harness copies. Four of them used a stub identity verifier and now sign in through the harness identity provider. The harness grew only what those suites needed:

- `app` may be a callback, so a suite can build a worker on the disposable database.
- `spawn()` starts a second app on the same database and identity.
- `restart()` relaunches the app.
- `signIn` can select an organization while creating the session.
- `identity.signClaims` signs tokens that carry email claims.
- `database.provisionsLogins` tells a suite whether it may create worker logins.

Each suite's business rows that have no API operation yet stay where they were, marked as labelled prerequisites. Their raw-write ceilings are unchanged. The two remaining fixture files are applied as recorded debt.

Correction: the first detection rule missed suites that create their own database inline, usually by loading `schema.sql` directly. The checker now treats any suite that runs `CREATE DATABASE` as owning its harness. That reveals 23 more suites, now listed in `OWN_HARNESS_DEBT`. Entries can only leave the list, so no new suite can copy the pattern.

The seven flagged lifecycle scenarios were reviewed against their API suites. None duplicates one. Each asserts what only the database layer can prove: refusal matrices, replay conflicts, refused direct writes, unexposed helpers, and derived or date-driven state. All seven are kept with the reason recorded.

No SQL business-workflow scenarios remain, and `SQL_WORKFLOW_DEBT` is empty.

- New HTTP refusal checks:
  - `instruction-delivery`: a learner cannot plan or open a session, a backup who has not checked in cannot take over, the session cannot finish with a learner in the room or by the released primary, and a guardian cannot record presence.
  - `programs-enrollment`: a learner cannot transfer their own enrollment.
  - REF-05: a guardian cannot book a conference for a learner they do not represent.
- `delivery_lifecycle` and `persona_operations` already called the canonical functions as the application role, so they are now database function tests.
- `cross_domain` and `session_assessment_reporting` remain committed prerequisite rows for 15 later database suites. Readbacks now proven over HTTP were removed; constraint checks and `session_status()` checks stay.
- A transfer into a full class, formative exclusion from the gradebook, and representation revocation remain database-layer invariants.
- Institutional report issuance is recorded as a missing operation: no command writes `report_issuances`.

Missing operations, item by item:

- Document intake already existed (upload, complete, activate, then declare a document version). The new `fileStore` double and `uploadDocument` builder replace the raw document rows in launch-workspace and website-template-install; launch-conversation's rows were unused.
- Purpose-specific resource grants already had commands, and resource_meetings now calls them.
- Professional services and sponsored funding already had operations, proven over HTTP in phase02-closure; their cross_domain readbacks are removed.
- The safeguarding team is granted through roles in child-safety.
- Ceilings fell by 10 raw writes, and those five records were removed.
- Three operations remain genuinely missing, each needing a migration:
  - online live class join (Classroom Connect)
  - learner-record access grants (programs)
  - institutional report issuance (reporting)

The other 23 suites in `OWN_HARNESS_DEBT` now use the shared harness too, and the list is empty. None of them creates a database, applies `schema.sql`, creates the runtime role or starts its own identity provider. The harness gained one capability for this: `adminPsql` passes psql variables, and `adminPsqlAsync` runs administrator SQL without blocking. The generation suites use these to seed with the lesson's source digest, and to prove that two reservations and two settlements contend atomically.

- Raw writes fell where the API already covered the state. `account-session-administration` (5 to 0) and `product-activity-round-trip` (5 to 1) run on the full app with seeded subjects. `session-activity-recording` (6 to 1) revokes its session through `DELETE /api/v1/auth/sessions/{id}`. Their ceilings are lowered.
- Suites that activated every organization and site now activate only the organizations they signed up, so the foundation seed is left alone.
- `site-signup` compared program and class counts with zero. It now compares them before and after sign-up, because the seed has its own.
- `session-security` now runs its idle-policy branch, which the empty schema-only database used to skip.
- In `session-activity-recording` the lock holder is a second runtime connection that records activity and rolls back, instead of an administrator `SELECT ... FOR UPDATE`. The recording still returns `none` within three seconds and leaves `last_activity_at` unchanged.
- The generation suites log the worker in as `becomuna_generation_worker_runtime`, the production role name, instead of a random role.

## Verification

`programs-enrollment`, `reference-workflows` and `website-template-install` pass against disposable PostgreSQL 18 (30 tests, 0 failures). The checker passes on the repository, and its tests cover each failure rule. Canonical CI and independent review remain outstanding.

## Remaining work

- Implement the recorded missing operations in their owning modules, then remove the matching raw writes and lower their ceilings.
- Rebuild the remaining raw-write fixtures (for example `private-messages`, 20 writes) on the seeded personas and builders.

## References

- [Ecosystem integration](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [Drizzle assessment](../../../engineering/DRIZZLE-ASSESSMENT.md)
- [Scenario-driven integration standard](../../../engineering/SCENARIO-DRIVEN-INTEGRATION-STANDARD.md)
