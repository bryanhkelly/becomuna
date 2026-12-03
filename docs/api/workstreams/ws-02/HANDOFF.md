# WS-02 programs, curriculum, deployment, and enrollment

One programs module on the existing Fastify API. Routes call the service. The service calls `becomuna_auth` through the transaction manager. There is no second server, no generic CRUD, and no screen in this change.

Migration `0006-programs-enrollment` applies `packages/database/schema/forward/0006-programs-enrollment.sql`. Its schema digest is `ea86c0d69b577726309754988a8a18104de8a5065fc4a8c92d474067673af673`. The logical model digest is unchanged. Migrations `0001` through `0005` were not edited. `0005-identity-binding` stays the identity-binding migration. `0003-programs-enrollment` is not a migration id.

Authorization uses `require_command_actor`, `resolve_scope_ref`, `actor_covers`, `has_role_permission`, `effective_grant`, and guardian authority with `scope` containing `enrollment`. The registrar role grants `read_directory`, `read_catalog`, `write_catalog`, and `write_enrollment`. Organization administration does not imply catalog writes.

`assert_class_enrollment_eligible` is the shared gate for direct enrollment, seat holds, waitlist joins, and reservation claims. It checks actor authority, an open registration window, audience, credit eligibility, a school admission offer, a person-operation profile for credit, a positive-price entitlement, and an unconsumed repeat authorization. Transfer uses the same function with purpose `transfer`: it still checks authority, credit, admission, profile, and entitlement, and it does not require a new registration window or a new repeat authorization because it moves an existing active enrollment inside the same deployment.

Curriculum publication does not insert units, lessons, activities, assets, or rights. `register_content_asset` rejects a `synthetic/` storage key and requires a 64-character hex digest. `grant_content_rights` records an instruction grant. `author_curriculum` stores the caller’s units, lessons, and activities. `review_curriculum` records the actor’s decision. `publish_curriculum` requires authored activities, a latest approved review, and an active instruction grant for every referenced asset, then pins a manifest of those asset digests.

`deploy_offering` binds an existing approved program or institutional operating authorization. It does not insert one. When that authorization names a qualification decision, the decision must be current, approved, and unexpired. A replay compares the operation, offering version, name, state, start, and end.

## What dependents can call

- Offering publication, deployment against an existing authorization, class placement, and registration open or close.
- Application, admission, and class enrollment for the actor, an enrollment-scoped dependent, or a person inside a `write_enrollment` scope.
- Seat hold, waitlist, claim, release, withdrawal, and transfer. Holds and claims use the same eligibility contract as enrollment.
- Repeat authorization and the next course attempt on the same class enrollment.
- Cohort membership that does not create a class enrollment.
- Content asset, rights grant, curriculum draft, review, publication, adoption, supplement, and withdrawal.
- Reads: `listPrograms`, `listOfferings`, `listDeployments`, `getDeployment`, `getClassRegistration`, `getClassCurriculum`, `listEnrollmentPlacements`. Placement lists include the actor and enrollment-scoped dependents.

## Still open

- **ws-02-BLK-001 — Live HTTP replay:** primary schema is ledger-verified through 0009. WS-02 must replay its SDK journeys using the approved runtime secret on an isolated Neon branch.
- **ws-02-BLK-002 — Identity provider:** foundation identity owns approved issuer credentials and live verification.
- **ws-02-BLK-003 — Paid enrollment:** WS-08 owns price, purchase, settlement, and entitlement issuance. WS-02 retains the shared eligibility gate.
- **ws-02-BLK-004 — Consent:** WS-02 owns the enrollment acceptance contract, coordinated with WS-05. Preserve the immutable consent version and digest, authenticated accepting actor, represented learner, timestamp, and enrollment lineage. Direct enrollment and reserved-seat claim must share the contract; transfer preserves applicable evidence. Do not treat eligibility or guardian authority as acceptance.
- **ws-02-BLK-005 — Curriculum extensions:** WS-04 owns teacher guides and standards blueprints using the existing curriculum publication contract; WS-06 and WS-08 coordinate marketplace publication.

This record is not production acceptance.

## Corrective closure and development acceptance

`0007-programs-integrity` preserves deployed `0006`. It tightens temporal and audience eligibility, serializes parent enrollment creation, preserves reservation repeat/admission links, corrects release lock order and cohort state, checks each pinned curriculum item's current rights and reuses effective institutional adoptions, and restricts learner track selection to an existing approved track/policy. The integration scenario now publishes an approved track through the authorized catalog HTTP command before learner selection. The corrected authenticated HTTP journey passed in CI.

`0008-programs-contracts` adds durable registration and enrollment command replay evidence, separates authorized track catalog publication from selection of an existing adopted track, and replaces generic program response schemas with typed application contracts. The generated contract/SDK and HTTP tests passed in CI. Both artifacts were applied and ledger-verified on isolated Neon branch `br-long-night-bejoqbzn`.

`0009-programs-permissions` removes PUBLIC execution of the two internal enrollment helpers. Fresh, upgrade, and compiled authorization equivalence checks include application and PUBLIC execution privileges.

Accepted for continued development on December 3, 2026. PR [#5](https://github.com/bryanhkelly/becomuna/pull/5) was merged at `6bf68adc62acdb5b89e942235d2b260c9cba8d51` after [verify 47183028018](https://github.com/bryanhkelly/becomuna/actions/runs/47183028018) passed on the exact reviewed tree. The run passed 16 SQL scenarios, four concurrency checks, fresh/upgrade/compiled catalog and privilege equivalence, generated contract and SDK checks, eight unit tests, 17 authenticated integration tests, architecture, foundation acceptance, and smoke. The WS-02 integration test covers the five WS-02 journeys together. On December 3 at 11:18 AM Pacific, the three checksum-validated forward artifacts were applied to primary `becomuna_v1` in individual Neon connector transactions under the migration advisory lock, with all prior ledger entries preserved. Readback shows nine migration rows, 172 authorization functions, 140 application-executable functions, and zero PUBLIC-executable functions in `becomuna_auth`. Isolated runtime-role SQL connectivity and command/helper privilege separation were independently verified; live Neon HTTP replay was not executed. The production dependencies above remain open. Preserve 0001 through 0009; the next unused migration id is 0010.
