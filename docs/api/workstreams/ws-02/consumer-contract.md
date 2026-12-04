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

## WS-09 operational source-fact handoff

The following is a schema-grounded inventory of authoritative operational facts, not a reporting API or a metric definition. Each row identity is the named table's primary key; the listed fields describe join keys, state, timestamps and correction lineage. Use the current canonical model, verified owner commands and authorized reporting contracts. Do not read protected tables directly from a browser or general-purpose reporting endpoint.

Each fact has a database `created_at` record timestamp; use the explicit effective, occurrence, submitted, issued or decided timestamp for its business time. Preserve UTC instants and site timezone for local dates. Resolve organization/operation/site/Class through the stated owner lineage and temporal associations, not by duplicating fact rows across every affiliation. Reporting freshness, as-of history, denominator rules, permitted dimensions and disclosure decisions belong to WS-09. Raw person/contact identifiers and sensitive payloads are restricted; use aggregate/authorized projections with applicable consent and reporting grants. No real provider delivery, verified contact time, credit or cash movement may be inferred from intent or client telemetry.

- `program_versions`: Versioned program; count actual participation against the offering/deployment pin rather than the newest definition. Source fields: `id`, `program_id`, `revision`, `state`, `published_at`.
- `offering_versions`: Immutable offering pin for deployment and purchase. Source fields: `id`, `offering_id`, `program_version_id`, `revision`, `state`, `published_at`.
- `deployments`: Operational realization; resolve actual site through deployment_sites, not publisher identity. Source fields: `id`, `operation_id`, `offering_version_id`, `state`, `starts_at`, `ends_at`.
- `registration_windows`: Availability and policy pin, separate from admission or enrollment. Source fields: `id`, `deployment_id`, `class_id`, `opens_at`, `closes_at`, `capacity`, `state`, `consent_version`, `consent_digest`.
- `applications`: One admission application, not a confirmed learner. Source fields: `id`, `deployment_id`, `person_id`, `submitted_at`, `state`.
- `admission_decisions`: Decision grain; do not count repeated decisions as new applicants. Source fields: `id`, `application_id`, `actor_id`, `decision`, `decided_at`.
- `admission_offers`: Offer lifecycle; not proof of enrollment. Source fields: `id`, `decision_id`, `expires_at`, `state`.
- `waitlist_entries`: Queued applicant interest; separate from a reserved seat. Source fields: `id`, `window_id`, `person_id`, `state`, `queued_at`.
- `seat_reservations`: Hold and consumed-placement lineage; held/expired/released rows are not active enrollments. Source fields: `id`, `waitlist_id`, `expires_at`, `state`, `class_enrollment_id`.
- `enrollments`: Deployment participation and predecessor lineage. Source fields: `id`, `person_id`, `deployment_id`, `admission_offer_id`, `state`, `starts_at`, `ends_at`, `previous_enrollment_id`.
- `class_enrollments`: Native Class participation; count current/active distinct learners with explicit time rules. Preserve repeat/transfer and exact consent linkage. Source fields: `id`, `class_id`, `enrollment_id`, `person_id`, `operation_id`, `deployment_id`, `state`, `credit_mode`, `starts_at`, `ends_at`, `previous_id`, `consent_id`.

Use the Class/deployment owner chain and effective registration/enrollment state. A waitlist entry, hold, admission offer, purchase entitlement or consent grant alone does not establish enrollment. Preserve the current enrollment consent pointer and historical policy digest; never export consent text as a dimension.
