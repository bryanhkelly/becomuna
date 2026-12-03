# WS-02 consumer contract

Commands return HTTP 200, including a replay of the same idempotency key and the same material payload. A different payload for the same key is HTTP 409 and leaves the stored row unchanged. Unknown or unauthorized resources are HTTP 404. Closed registration, an ineligible audience, a missing or expired admission offer, ineligible credit, a missing learner profile, a missing entitlement, unapproved rights, withdrawn or mismatched curriculum, a missing operating authorization, and a self-paced class with sessions are HTTP 422. A second held seat past capacity is HTTP 409.

Collections return `{ items, nextCursor }`. Instants are UTC. The actor is the authenticated person.

| Actor                       | Subject                                                      |
| --------------------------- | ------------------------------------------------------------ |
| Adult learner               | That person                                                  |
| Parent or guardian          | A dependent whose guardian authority includes `enrollment`   |
| Registrar                   | A person inside the operation covered by `write_enrollment`  |
| Institutional administrator | A person inside an assignment that covers `write_enrollment` |

An organization administrator does not receive catalog or enrollment permission from `manage_organization`.

Direct enrollment, a reservation claim, a waitlist join, and a seat hold call `assert_class_enrollment_eligible`. Transfer calls it with purpose `transfer` and does not open a new registration or require a new repeat authorization. The actor must cover `write_enrollment`. A learner does not transfer their own enrollment. The prior enrollment must already be active in the same deployment.

Credit mode `credit` requires a credit-eligible offering, a school operation, an unexpired admission offer, and a person-operation profile. A community operation rejects credit. Noncredit open registration does not require a profile. A positive current price requires an active unexpired entitlement for the person or the operator. This module does not create prices, purchases, or entitlements.

`deployOffering` requires `authorizationId` of an existing approved authorization. `authorCurriculum` requires the units, lessons, and activities to publish. `publishCurriculum` requires that draft and an approved review. A `synthetic/` asset key is rejected.

Publication does not deploy a class and does not open registration. Formal SIS placement remains WS-05. Session operations remain WS-03. Gradebook remains WS-04.
