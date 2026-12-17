# December 17, 2026 — Classroom Connect: safe pickup

WS-CLASSROOM-CONNECT, owner-directed ("Start safe pickup"). Base: main `146f858f`. Written as `0109` and renumbered to `0116` because main allocated `0109`–`0115` first.

## Meaningful changes

- **Migration `0116-classroom-safe-pickup`** (function-only; the logical model is unchanged; guarded on the `0115-commerce-purchase-notifications` ledger row):
  - Internal `becomuna_auth.instruction_learner_is_adult(block, person, at)` applies the 0103 adult rule: the canonical operation-scoped birth date is at least 18 years before the session calendar's local date. It returns false for an unknown birth date or an unresolvable time zone. It is not executable by PUBLIC or the application role.
  - `instruction_supervision_block_roster` gains `departure`: `self` for a verified adult, otherwise `release_required`. The return type changed, so the function is dropped and recreated with the same grants.
  - New `instruction_presence_release_collectors(presence)` returns the verified collectors for an open presence that requires release. It applies the same authorization and guardian-authority conditions as `instruction_checkout_presence`.
    - It returns no collectors under a current custody hold, and does not say why.
    - Only unreleased supervising staff of the block can read them.
    - An adult has none.
  - `record_room_presence` refuses departure (`check_violation`, HTTP 422) for anyone who is not a verified adult. Check-in, replay of a recorded departure and authorization are unchanged.
- **API:** the roster response requires `departure`. The new route `GET /api/v1/room-presence/{presenceId}/release-collectors` (`listLearnerReleaseCollectors`) resolves the presence workspace first. The OpenAPI contract and SDK are regenerated.
- **Web:** `supervision-learner-presence.tsx` passes the roster's `departure` to Brentwood `RoomSupervisionRoster`. A learner who requires release opens `LearnerReleasePanel`:
  - It lists the verified collectors and requires the staff member to confirm the adult's identity.
  - It submits `authorizeLearnerCheckout` with one event id per attempt, so a retry replays.
  - An empty list blocks release.
- **Scenarios:** `classroom_adult_departure.sql` now covers:
  - the minor release in its mixed room;
  - the roster departure values;
  - exact collectors, with revoked authorizations excluded;
  - custody hold, adult and non-staff denials;
  - function privileges.

  `persona_operations.sql` and `delivery_lifecycle.sql` previously checked out unknown-age learner 000b directly. They now assert the refusal and release through a verified collector, then retire that collector.

## Verification

- `npm run db:scenarios` passed against local disposable PostgreSQL 18.7.
- The `instruction-delivery` HTTP integration tests passed 2/2. They cover:
  - roster `release_required` and the 422 direct check-out for an unknown-age learner;
  - roster `self`, no collectors, and check-out for a learner on their eighteenth birthday;
  - exact collectors after a guardian-authority revocation;
  - an empty list under a custody hold;
  - an outsider 404;
  - the existing authorized release, replay and denials.
- `npm run sdk:prepare` (contract and SDK current), `npm run typecheck`, eslint on the changed files and `npm run architecture:check` passed.
- `npm run db:migration-equivalence` passed: fresh installation, historical upgrade and the compiled catalog match. `npm run db:verify`, `npm run docs:check`, `npm run docs:test`, `npm run format`, `npm run brentwood:check` and web tests (210/210) passed.

## Remaining work

- Not applied to primary `becomuna_v1`; that needs separate owner authorization, after 0109–0115.
- No browser regression yet exercises room check-in, adult check-out or minor release. Canonical CI on the pushed revision is the acceptance record.
- **Policy follow-ups for the owner:**
  - A minor under a custody hold cannot leave the room, and the run cannot close, until the hold ends. There is no escalation path yet.
  - A minor who may leave alone (for example, an older teen with guardian consent) has no self-release authority. Both belong with the Class age policy.
- The Class age-policy candidate (18+, under 18, all ages) remains unallocated.

## References

- `packages/database/schema/forward/0116-classroom-safe-pickup.sql`
- `packages/database/schema/scenarios/classroom_adult_departure.sql`
- `apps/api/src/modules/instruction/routes.ts`
- `apps/web/src/components/supervision-learner-presence.tsx`
- `apps/api/tests/integration/instruction-delivery.test.ts`
- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
