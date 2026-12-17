# Classroom Connect: adult voluntary departure

Date: December 17, 2026 (Pacific). Base: main `6bf4ae81`. Work: WS-CLASSROOM-CONNECT, owner-directed.

## Meaningful changes

- Closed a safeguarding-policy defect: an adult learner who left a supervised room without a staff check-out blocked the run in two places. `instruction_record_supervision_duty` refused the primary's duty check-out ("primary cannot leave learners unattended"), and `finish_instructional_session` refused closure ("room has learners still checked in"). Finishing requires closed duty, so either refusal made closure impossible. The owner rule is that adults may leave voluntarily and no adult presence record may prevent instructional closure.
- Migration `0103-classroom-adult-departure` (function-only; logical model unchanged):
  - New internal `becomuna_auth.instruction_block_requires_supervision(block, at)`. It is true while a block holds an open presence that is not a verified adult. Adulthood is the canonical operation-scoped `person_operation_profiles.birth_date`, at least 18 years before the session calendar's local date, using the existing 18-year boundary. It is not executable by PUBLIC or the application role.
  - Duty check-out and run closure now use that predicate. Minors, learners with no birth date, and sessions whose calendar time zone cannot be resolved still require supervision, so no existing safeguard is weakened.
  - At closure, adults still present have `departed_at` set to the run's `ended_at` in the same transaction.
- Unchanged: ordinary staff check-in/check-out, authorized pickup (`instruction_checkout_presence`), API routes, OpenAPI, SDK and web.

## Verification

All of the following ran locally on PostgreSQL 18.7, the CI version, with Node 22.

- `db:verify`, `db:scenarios` (full suite including the new rollback-only `scenarios/classroom_adult_departure.sql`), `db:migrate` through 0097 with the synthetic seed, and `db:migration-equivalence` (fresh, upgraded and compiled catalogs match).
- The scenario drives the canonical commands under `becomuna_app` in these cases:
  - unknown birth date blocks closure
  - a learner one day short of eighteen blocks closure
  - an unresolvable time zone blocks even adults
  - in a mixed room, the minor departs through staff check-out, the primary leaves duty with the adult still present, and the run closes: the adult's presence is closed at `ended_at`, the closure replay is idempotent and there are no pickup events
  - on a learner's eighteenth birthday, two adults remain and the run closes
- `instruction-delivery.test.ts` passed 2/2 through the HTTP API and generated SDK:
  - a learner one day short of eighteen keeps the primary on duty (422)
  - an adult does not (200), with the presence still open and no pickup event
- Negative controls:
  - The scenario fails against the prior function definitions.
  - The HTTP test fails (expected 200, actual 422) with 0097 removed from the manifest.
- Canonical CI on the proposed revision is the acceptance record; neither job has run on it yet.

## Remaining work

- **Migration allocation.** Integrated to main as `0113-classroom-adult-departure`. The coordinator's [baseline recovery](2026-12-17-baseline-recovery.md) then made the unapplied suffix contiguous, and it became `0103-classroom-adult-departure` with the artifact bytes and checksum unchanged (see the [primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)). The verification above ran when this change was numbered 0097 and followed 0096.
- **Primary.** Applied to `becomuna_v1` under the owner's authorization of `0098`–`0106` ([coordination reset](2026-12-17-coordination-reset.md)).
- **Class age designation and minor pickup enforcement.** The `class-age-policy` candidate is still separate. Ordinary staff check-out still releases a minor without pickup when a Class requires it.
- **Adult self-departure.** An adult cannot yet mark their own departure in the app; staff check-out or closure records it. The browser regression does not yet exercise closure with an adult present.

## References

- `packages/database/schema/forward/0103-classroom-adult-departure.sql`
- `packages/database/schema/scenarios/classroom_adult_departure.sql`
- `apps/api/tests/integration/instruction-delivery.test.ts`
- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
- [Classroom Connect domain](../../../product/CLASSROOM-CONNECT.md)
