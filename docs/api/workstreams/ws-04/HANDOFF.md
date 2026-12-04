# WS-04 implementation handoff

## Phase 03 status (2026-12-04)

Integrated on main through migration `0011-ws04-learning` plus completion-policy commands in `0016-phase02-closure`. Assignment authoring and learner study sessions are on the learning module. Teacher guides/standards remain deferred (WS04-B04). Issue #11 disposition: internal coordination resolved; deferred items preserved. Exact-head CI green: [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087).

Updated December 3, 2026. Branch `copilot/ws-04` is based on current `origin/main`.

## Implemented

- Preserved the 100-row keyset pagination corrections and regression tests.
- Added assignment authoring, draft edit, publication, recipient pinning, submission/resubmission, scoring, correction, release, and released learner/guardian projections.
- Added authenticated self-paced study, curriculum navigation, activity evidence, completion, progress, private notes, and verified-time projection.
- Added assessment item/form authoring and publication, administration/opening/access grants, scorer appointment, fixed-form delivery, response revisions, scorer-only keys, scoring, result pinning, review, and gradebook adoption.
- Reconciled the former study and assessment candidates into restricted canonical functions in `packages/database/schema/security.sql`; the redundant executable candidate files were removed.
- Generated OpenAPI and `@becomuna/sdk` from the registered learning routes.

## Executed evidence

- `apps/api/tests/learning-pagination.test.ts`: passed.
- `apps/api/tests/integration/learning-journeys.test.ts`: passed through generated SDK on disposable `becomuna_test_ws04_api`.
- The journey used a native self-paced noncredit Class with zero scheduled instructional sessions.
- Teacher created and published an assignment; learner navigated pinned curriculum, studied, completed evidence, submitted twice, and wrote a private note.
- Teacher graded, rejected stale revision, corrected with a reason, and released the grade. Learner and authorized guardian retrieved the released result.
- Assessment authoring, publication, scorer appointment, learner attempt, item response, score, exact score pin, accepted review, adoption, and release passed. Learner item payload contained no scoring key.
- Independent SQL readback found one activity event, one activity completion, two submission revisions, one released corrected grade, one score pin, one assessment adoption, zero Class sessions, and zero credit awards.
- Fresh canonical `db:apply` passed: 400 tables, 47 triggers, 38 forced-RLS policies.
- Existing `db:scenarios` passed all 16 registered scenarios and all four race checks on PostgreSQL 19.
- TypeScript, lint, schema drift, contract generation/check, SDK generation/check, API runtime tests, and architecture/foundation checks passed.

## Coordination and remaining gates

- **WS04-B01 — WS-00 migration:** the coordinator allocated `0011-ws04-learning` after `0010-commerce` with hash `70db9b97dc192df65a88ac3658c0558d81e0b861fac1b00082f0ee14fd7a4327`. Fresh, upgrade, and compiled catalogs were equivalent on the original domain branch. No primary database was changed and no applied migration was edited; combined-equivalence verification and primary application remain coordinator actions.
- **WS04-B02 — PG18/CI:** local acceptance used available PostgreSQL 19. Run the same disposable journey in repository PostgreSQL 18 CI before combined acceptance.
- **WS04-B03 — shared file contract:** WS-04 did not invent a storage provider or parallel attachment table. Assignment responses and assessment forms already carry typed IDs/objects; PLAT-03 requires coordinator agreement before attachment activation.
- **WS04-B04 — guides/standards:** no canonical teacher-guide or standards-blueprint entity/contract is present. This behavior is deferred, not retired, until the owning shared document component is activated.
- **Phase 03 reconciliation of the gates below:** `WS04-B01` is closed (migration allocated as `0011-ws04-learning`, equivalence and CI green at `909cc11`; primary apply deferred). `WS04-B02` is closed (PostgreSQL 18 CI ran the same journey). `WS04-B03` and `WS04-B04` stay deferred: no teacher-guide, standards-blueprint, or PLAT-03 file route exists, so they are retained requirements, not implemented capabilities. `WS04-B05` completion now requires class adoption and evaluated learning evidence under `0018-integrity-closure` (`integrity-closure.test.ts`).
- **WS04-B05 — completion policy:** activity completion, released learning evidence, and progress are implemented. A final Class completion revision and correction route must use an actually published `completion_policy_version` and `class_completion_policy`; it must not invent automatic completion or academic credit.

See [capability-matrix.csv](capability-matrix.csv), [consumer-contract.md](consumer-contract.md), [legacy-disposition.md](legacy-disposition.md), and [scenario-register.md](scenario-register.md).
