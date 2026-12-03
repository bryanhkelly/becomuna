# WS-02 programs, curriculum, deployment, and enrollment

One programs module on the existing Fastify API. Routes call the service. The service calls `becomuna_auth` functions through the transaction manager. There is no second server, no generic CRUD, and no screen in this change.

Migration `0003-programs-enrollment` installs `programs_enrollment.sql`. It adds functions only. Table DDL and the logical-model hash stay at the `0001-v047` baseline. `0003` is verified on local disposable PostgreSQL 18. It is not applied to Neon project `bitter-shadow-86164679`, branch `br-quiet-surf-bedh51zp`, database `becomuna_v1`.

## Legacy disposition

| Item                                             | Disposition | Reason                                                     |
| ------------------------------------------------ | ----------- | ---------------------------------------------------------- |
| Sections and Class Versions                      | Retired     | The class is the placement unit                            |
| Separate noncredit tables                        | Retired     | `class_enrollments.credit_mode` is `credit` or `noncredit` |
| Cohort membership as class access                | Retired     | `join_cohort` does not insert a class enrollment           |
| Publication opening registration                 | Retired     | `set_registration` is its own command                      |
| FullFlow and QA flags                            | Retired     | Journeys are HTTP scenarios, not branch triggers           |
| Existing `transfer_class` and `claim_class_seat` | Kept        | The module calls them; it does not copy them               |

## Capability matrix

| Child id      | Capability                                          | Operation                                                                                             | Command                                                                                          |
| ------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| ws-02-CAP-001 | Publish an offering without opening registration    | `publishOffering`                                                                                     | `publish_offering`                                                                               |
| ws-02-CAP-002 | Deploy a published offering                         | `deployOffering`                                                                                      | `deploy_offering`                                                                                |
| ws-02-CAP-003 | Place a class, including session count              | `placeClass`                                                                                          | `place_class`                                                                                    |
| ws-02-CAP-004 | Open or close registration                          | `setClassRegistration`                                                                                | `set_registration`                                                                               |
| ws-02-CAP-005 | Apply, admit, and enroll                            | `submitApplication`, `decideApplication`, `enrollInClass`                                             | `submit_application`, `decide_application`, `enroll_class`                                       |
| ws-02-CAP-006 | Hold, wait, claim, release, and withdraw a seat     | `holdClassSeat`, `joinClassWaitlist`, `claimClassSeat`, `releaseClassSeat`, `withdrawClassEnrollment` | `hold_seat`, `join_waitlist`, `claim_reserved_seat`, `release_seat`, `withdraw_class_enrollment` |
| ws-02-CAP-007 | Transfer a class enrollment                         | `transferClassEnrollment`                                                                             | `transfer_class`                                                                                 |
| ws-02-CAP-008 | Authorize a repeat and start another attempt        | `authorizeClassRepeat`, `startCourseAttempt`                                                          | `authorize_repeat`, `start_course_attempt`                                                       |
| ws-02-CAP-009 | Open a cohort without granting class access         | `openCohort`, `joinCohort`, `associateCohortClass`                                                    | `open_cohort`, `join_cohort`, `associate_cohort_class`                                           |
| ws-02-CAP-010 | Publish, adopt, supplement, and withdraw curriculum | `publishCurriculum`, `adoptCurriculum`, `publishCurriculumSupplement`, `withdrawCurriculum`           | `publish_curriculum`, `adopt_curriculum`, `publish_supplement`, `withdraw_curriculum`            |
| ws-02-CAP-011 | Choose an instructional track                       | `chooseInstructionalTrack`                                                                            | `choose_track`                                                                                   |

Reads: `listPrograms`, `listOfferings`, `listDeployments`, `getDeployment`, `getClassRegistration`, `getClassCurriculum`, `listEnrollmentPlacements`.

## Consumer contract

Commands return HTTP 200, including a replay of the same idempotency key and payload. A different payload for the same key is HTTP 409 and leaves the stored row unchanged. Unknown or unauthorized resources are HTTP 404. Closed registration, missing entitlement, ineligible credit, unapproved rights, withdrawn or mismatched curriculum, and a self-paced class with sessions are HTTP 422. A second held seat past capacity is HTTP 409.

Collections return `{ items, nextCursor }`. Instants are UTC. The actor is the authenticated person. Registrar actions require `write_catalog` or `write_enrollment` on the operation. A learner enrolls only as themselves.

Publication does not deploy a class and does not open registration. A positive current price requires an active unexpired entitlement. This module does not create prices, purchases, or entitlements. That issuance stays in WS-08. A free offering, one with no positive price, enrolls when the other gates pass.

Credit enrollment requires an offering marked credit-eligible, a school operation, and an admission offer. A community operation rejects credit mode. Formal SIS placement remains WS-05. Session operations remain WS-03. Gradebook remains WS-04.

## Scenario register

| Scenario | What the disposable HTTP test shows                                                                                                                                                                                                                                                                                                                                                                      |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WS02-01  | Harbor registrar publishes a noncredit four-session workshop, deploys it, places the class, then opens registration. An outsider applies, is admitted, and enrolls `noncredit`. Credit mode on that class is rejected. A Fields school registrar publishes a credit-eligible offering and enrolls a learner as `credit`. A teacher cannot publish.                                                       |
| WS02-02  | A capacity-one class accepts one hold and rejects the second. Two claims of the same reservation produce one success and one rejection. Withdrawal keeps the prior row and promotes the waiting person, who then claims the seat. Duplicate active enrollment is rejected. Cross-deployment transfer is rejected. A same-deployment transfer keeps the prior row as `transferred` and links the new row. |
| WS02-03  | Curriculum publishes only with approved rights. Adoption, a supplement, and a track selection are recorded. Withdrawal leaves the class pin in place and marks it withdrawn. A different course version cannot replace that pin. Another learner cannot select the first learner's track.                                                                                                                |
| WS02-04  | A repeat authorization is consumed by the prior learner and rejected for someone else. A second course attempt abandons the started attempt and inserts the next number on the same class enrollment. Cohort membership does not create a class enrollment and does not reveal that class schedule. A self-paced class has zero sessions; a session count of one is rejected.                            |
| WS02-05  | Closing registration leaves the offering `available` and rejects a later enrollment. A positive price with only an expired entitlement is rejected and writes no class enrollment. Purchase and entitlement issuance are not implemented here.                                                                                                                                                           |

## Verification boundary

Local disposable PostgreSQL 18, `BECOMUNA_DISPOSABLE=1`, database `becomuna_test_api`, test issuer `https://identity.test.becomuna.local`. Readback uses SQL outside the API. REF-01 through REF-06 stay in `reference-workflows.test.ts`.

Not verified: live Neon HTTP, a live identity provider, applying `0003` to `becomuna_v1`, and WS-08 checkout. Those remain external. This record is not production acceptance.
