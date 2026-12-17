# December 17, 2026 — Classroom Connect: Class age designation

WS-CLASSROOM-CONNECT, owner-directed ("Class age policy next"). Base: main `d6d1575e`. Written as `0118` and renumbered to `0119` because WS-COMMERCE allocated `0118` first. This replaces the unallocated `class-age-policy` candidate and its candidate scenario, which are removed.

## Meaningful changes

- **Migration `0119-class-age-policy`** (guarded on the `0118-commerce-deployment-seat-check` ledger row):
  - The logical model and the migration add nullable `classes.age_classification` (`adult_only`, `minor_only`, `all_ages`) and `classes.authorized_pickup_required`. The constraint `classes_age_policy_allowed` requires both to be unset or both set, and an 18+ Class never requires pickup.
  - Internal `class_age_eligibility` evaluates the canonical operation-scoped birth date on the organization's local date. An unset or all-ages Class admits anyone. An age-restricted Class needs a recorded birth date.
  - The trigger `class_enrollments_age_policy` refuses a pending or active enrollment the designation does not admit (`check_violation`, HTTP 422). It runs on insert and on a change of state or Class, so every enrollment path is covered. Eligibility is evaluated at the later of the enrollment start and the Class start.
  - `class_age_policy(class)` returns the designation and whether the actor can manage it (`write_catalog` on the Class, organization or operation). Visibility matches the Class registration read.
  - `set_class_age_policy` requires `write_catalog`, replays through the audit receipt and refuses a designation that current pending or active enrollments do not satisfy.
  - Room departure follows the Class. Internal `instruction_learner_departs_alone` is true for a verified adult, or for a learner whose active enrollments in Classes on the session are all designated without pickup. The roster, the release collectors read and `record_room_presence` are redefined from 0116 with that rule. A Class without a designation keeps the 0116 behaviour.
- **API:** `GET /api/v1/classes/{classId}/age-policy` (`getClassAgePolicy`) and `PUT /api/v1/classes/{classId}/age-policy` (`setClassAgePolicy`) in the programs module. The OpenAPI contract and SDK are regenerated.
- **Web:** `class-age-policy.tsx` on the class detail page shows the designation and departure rule. A Class manager sets it through `OperationForm` (18+, Under 18, All ages; authorized pickup, never sent for 18+).
- **Scenario:** `class_age_policy.sql` covers:
  - the constraint refusals;
  - unknown, minor and adult learners against each designation;
  - a no-op state update and a refused move into a Class the learner does not satisfy;
  - roster departure and check-out for an unset Class, under-18 with pickup, and under-18 without pickup;
  - function privileges.

## Verification

- `npm run db:scenarios`, `npm run db:migration-equivalence` and `npm run db:verify` passed against local disposable PostgreSQL 18.7.
- The `programs-enrollment` HTTP integration test passed. It covers:
  - the unset read with `canManage`;
  - a 422 for 18+ with pickup;
  - setting and replaying under-18;
  - a 422 enrollment of an unknown-age learner;
  - all ages with enrollment;
  - a 422 for a designation that current enrollments do not satisfy;
  - a 404 for a learner.
- `npm run sdk:prepare`, `npm run typecheck`, eslint on the changed files and web tests (210/210) passed.

## Remaining work

- Not applied to primary `becomuna_v1`. Primary application needs separate owner authorization, after 0116 to 0118.
- Organization and Program defaults at Class creation, and explicit reconciliation of existing Classes before a designation is required, are not implemented. Unset Classes keep the earlier rules.
- There is no escalation path for a minor under a custody hold. `supervisionRequired` is still derived from delivery mode.
- No browser regression exercises the designation. Canonical CI on the pushed revision is the acceptance record.

## References

- `packages/database/schema/forward/0119-class-age-policy.sql`
- `packages/database/schema/scenarios/class_age_policy.sql`
- `apps/api/src/modules/programs/routes.ts`
- `apps/web/src/components/class-age-policy.tsx`
- `apps/api/tests/integration/programs-enrollment.test.ts`
- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
