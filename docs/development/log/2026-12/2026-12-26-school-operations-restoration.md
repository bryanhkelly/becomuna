# School operations restoration from CAN OS

Date: 2026-12-26. Product owner directed restoration of field trips, summer and after-school seasons, student course-change requests, school-to-school records transfer, credential delivery, the remaining partial flows from the Nov 20 CAN OS review, and the family and registrar updates.

## Meaningful changes

- Candidate persistence in `packages/database/schema/candidates/school-operations.sql` for field trips, enrichment season reads, course-change requests, records transfer, credential release and access history, guardian health review, diploma issue and revoke, academic-year activation, catalog-authorized school grading periods, public website inquiry, saved sites and site contact sharing. The candidate is not registered. The manifest ends at `0188-website-design-catalog-1-19`. Next manifest id is `0189`. Only the coordinator allocates that id.
- Canonical SIS routes and generated OpenAPI/SDK for those commands and reads. Guardian records-transfer and health writes resolve the learner operation when the workspace has no operation. Bodyless school-operation commands accept an empty JSON object.
- Authenticated pages composed from Brentwood: field trips, enrichment catalog, school-year studio, family course changes, records transfer, health updates and credential delivery, registrar course changes, transfer handoff, credential delivery, health review, diplomas and website inquiries, learner course changes, school community and field trips, onsite school day, and family/student/staff start pages.
- Family home and registrar home link to those pages. Account settings save sites and contact sharing. A published public website accepts an inquiry and lists open summer and after-school classes.
- Brentwood page contracts are on `bryanhkelly/brentwood` pull request 69. This branch pins a local pack of `70569555` until the coordinator promotes a CI artifact.
- Five baseline files that failed the required Prettier check on `f30b1d92` were formatted so this branch can pass `verify`.

## Verification

Disposable database `becomuna_test_migration`, migrated through 0188, with the candidate applied. API at `http://127.0.0.1:3418`. Production web preview at `http://127.0.0.1:4173`.

- Field trip propose, authorize, invite, guardian permission, checkpoint and completion succeeded for Harbor museum visit. The production page listed the completed trip for the registrar and the guardian.
- Published Harbor summer-camp classes appeared on the public website and the family enrichment catalog. A public inquiry was submitted and listed for the registrar.
- Guardian course-change request for Family chess was approved and the class enrollment persisted. An earlier Family robotics request remained open.
- Guardian health update submitted without an operation id, reviewed, and accepted. A later browser submission stayed pending for registrar review.
- Guardian records-transfer request submitted without an operation id and remained open for registrar handoff.
- Academic year 2026-2027 and term Fall 2026 were created. A school grading period was created without the report-card capability, and the year activated.
- Favorite site save and site contact share persisted.
- Production browser journeys covered the public site, registrar school-year studio, inquiries, field trips, course changes, health review and records transfer, guardian family pages, and learner course-change, field-trip and school pages. A follow-up check confirmed the learner field-trip page shows an empty selection prompt, and the family health page lists Mila Harbor's active guardian authority and confirmed class placements.
- API, SDK and web typecheck; OpenAPI and SDK checks; lint; format; architecture check; Brentwood check and pages; docs check and docs test.

Not exercised on this disposable seed: transcript issuance and records-transfer handoff, because Harbor Learning Center is not a school operation and Open Fields has no enrollment or adopted grades. Diploma issue and credential release were not completed through the Harbor registrar workspace. Report-card grading-period reads on the existing registrar home still require the institutional academic-record capability, which this seed does not enable.

Canonical `verify` and `browser-regression` have not run on this revision. Main `f30b1d92` already failed both checks: format, and classroom duty check-in returning 422.

## Remaining work

- The coordinator allocates `0189` (or the next free id) on main before this candidate is registered as a migration.
- The coordinator promotes a CI Brentwood artifact and regenerates OpenAPI/SDK if those surfaces must match a coordinator pin.
- Primary `becomuna_v1` is unchanged. Do not apply this candidate to primary without separate owner authorization.
- Main is protected. Land only after `verify` and `browser-regression` pass on the proposed revision.

## References

- [Student information](../../../product/STUDENT-INFORMATION.md)
- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Academic records and credentials](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Capability restoration](../../../engineering/CAPABILITY-RESTORATION-STANDARD.md)
