# WS-03 implementation and verification handoff

## Phase 03 status (2026-12-04)

Integrated on main through migration `0014-instruction-delivery` (not the historical proposal named `0014-instruction-delivery`). Phase 02 accepted at `909cc11`. Parallel branch work retired. Exact-head CI green: [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087). Primary apply of `0010`–`0017` remains deferred.

## Ownership

Branch: `copilot/ws-03`, based on `origin/main` at
`d3033542ad4a4992def99d8b121587d2ce1aef74`. The work is intentionally one
cohesive instruction workstream. WS-03 retains native Class staffing,
scheduling, actual instructional delivery, participation, room facilitation,
operational presence, device and pickup evidence. WS-05 retains official daily
attendance and custody policy.

## Integrated source

- The existing instruction routes registrar is now the only registrar. It calls
  the previously disconnected delivery registrar from the same module.
- `apps/api/src/modules/instruction/{routes,service,repository}.ts` implements
  29 generated operations. There is no direct table mutation from TypeScript.
- Migration `0014-instruction-delivery` applies
  `schema/forward/0014-instruction-delivery.sql`, schema SHA-256
  `6f6c0d6ace4eaa44647ffde6af5affbefed057002d4eec52ec7addc8fd824c78`.
  The logical-model SHA-256 is unchanged. The migration is proposed on this
  branch only; it has not been applied to primary.
- Superseded candidate SQL files were removed after their contracts were
  reconciled into the canonical forward artifact.
- OpenAPI and the TypeScript SDK are regenerated from the API source.

## Executed evidence

`apps/api/tests/integration/instruction-delivery.test.ts` passed on disposable
PostgreSQL 19 database `becomuna_test_ws03_http` using the generated SDK and the
production JWT verifier with the synthetic test issuer.

The test executes:

- Class staff assignment and replay, session scheduling, room capacity and
  overlap conflicts, reschedule and cancellation.
- Eligible primary/backup supervision assignment, check-in, handoff and
  check-out.
- Actual run open, participant creation, activity release, assisted/learner
  participation and instructional attendance revision.
- Managed device registration, expiring hashed pairing, policy-checked pairing,
  cleanup and closure cleanup.
- Learner arrival, denied collector, authorized pickup, departure and run
  closure.
- Unassigned staff concealment and self-paced non-scheduling.
- Independent SQL readback:
  `completed|ended|0 open presence|0 open device|late|released`.

The API process returns no pairing secret. The persisted run has both
`pairing_digest` and `pairing_expires_at` cleared after finish.

Pull request [#16](https://github.com/bryanhkelly/becomuna/pull/16), exact
head `52c881961d8682f4cede705603f5e58fdc9ab667`, passed verify run
[47265740998](https://github.com/bryanhkelly/becomuna/actions/runs/47265740998).
That PostgreSQL 18 run includes formatting, schema creation/scenarios/races,
fresh and upgrade equivalence, generated contract/SDK checks, unit and
authenticated integration tests, architecture, foundation acceptance and
smoke. It also covers the exact 18 inherited formatting files repaired by the
second commit.

## Verification still required on combined CI

- Repeat the SDK integration and reference suites on the exact merged revision
  with the repository's PostgreSQL 18 service.
- Run all 16 SQL scenarios and four concurrency races.
- Run fresh/upgrade/compiled migration equivalence and PUBLIC/application grant
  checks including 0010.
- Run generated contract/SDK drift, architecture, foundation acceptance and
  the exact CI workflow.
- Add a live Neon HTTP replay only with integration-coordinator approval. No
  primary migration or role/password change was performed.

## Consumer handoff

- WS-04: consume run, participant, release, response and participation-evidence
  IDs. Self-paced Classes remain sessionless.
- WS-05: consume physical-presence, instructional attendance and pickup event
  IDs; do not reinterpret them as official daily attendance or duplicate pickup
  policy.
- WS-07: consume canonical session/schedule/duty source identifiers for
  notifications. This module does not claim delivery.
- WS-08: consume class-staff and actual supervision/delivery evidence for
  engagement; no financial decision is made here.
- WS-09: use the source facts and lineage documented in
  `consumer-contract.md`.

## Remaining blockers

- `WS03-VERIFY-01` — owner integration coordinator. Exact PostgreSQL 18 PR CI
  passed. Affected scope: merged-tree release acceptance. Remaining: rerun the
  coordinator check after combined-main merge; do not treat PR-head evidence as
  post-merge evidence.
- `WS03-NEON-01` — owner integration coordinator. Approved isolated Neon
  credentials and branch are not available. Affected scope: live runtime HTTP
  replay. Work continued through the disposable local equivalent. Remaining:
  approved isolated Neon migration and HTTP readback.

See `capability-matrix.csv`, `consumer-contract.md`, `legacy-disposition.md` and
`scenario-register.md` for the durable capability, scenario and legacy record.
