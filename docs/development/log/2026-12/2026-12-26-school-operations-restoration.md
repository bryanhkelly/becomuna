# School operations restoration from CAN OS

Date: 2026-12-26. Product owner directed restoration of field trips, summer and after-school seasons, student course-change requests, school-to-school records transfer, credential delivery, the remaining partial flows from the Nov 20 CAN OS review, and the family and registrar updates.

## Meaningful changes

- Persistence as migration `0194-school-operations` for field trips, enrichment season reads, course-change requests, records transfer, credential release and access history, guardian health review, diploma issue and revoke, academic-year activation, catalog-authorized school grading periods, public website inquiry, saved sites and site contact sharing.
- Canonical SIS routes and generated OpenAPI/SDK for those commands and reads. Guardian records-transfer and health writes resolve the learner operation when the workspace has no operation. Bodyless school-operation commands accept an empty JSON object.
- Authenticated pages composed from Brentwood: field trips, enrichment catalog, school-year studio, family course changes, records transfer, health updates and credential delivery, registrar course changes, transfer handoff, credential delivery, health review, diplomas and website inquiries, learner course changes, school community and field trips, onsite school day, and family/student/staff start pages.
- Family home and registrar home link to those pages. Account settings save sites and contact sharing. A published public website accepts an inquiry and lists open summer and after-school classes.
- Brentwood page contracts are on `bryanhkelly/brentwood` branch `claude/adoring-turing-94cogz`, which merges pull request 69 with main. This branch pins a local pack of `8a90d9de` until the coordinator promotes a CI artifact.
- Five baseline files that failed the required Prettier check on `f30b1d92` were formatted so this branch can pass `verify`.

## Completion review

A second pass on the same day compared the candidate with the repository's own rules and corrected it before registration.

- Every function is closed to PUBLIC. Staff commands authorize through `require_operation_actor` on the record's own operation. A repeated command with different content is refused.
- A guardian consents for a minor, and an adult learner for themselves. A learner cannot approve a request they made.
- A records handoff accepts only a current transcript of the learner being transferred. A credential release goes only to the learner or a current guardian, opens for that person only, and records each opening.
- For-credit course changes use the learner's accepted admission offer. Before this, every for-credit approval was refused. The class list offers only classes with open registration. A class whose registration has consent terms is joined through registration.
- Trip attendance can be corrected until the trip is completed. A learner is invited once.
- One diploma stands per graduation decision until it is revoked.
- Public inquiries have length limits and a limit of 30 a minute for each form.
- Staff and families choose people, classes, transcripts, graduates and sites by name. No screen asks for an identifier. Health reviewers see what the family wrote and can return it with a note.
- The onsite day page uses the local date and learner names.

The eight new tables, and the new columns on `field_trips` and
`academic_years`, are declared in the logical model, which `db:apply` compares
with the installed catalog. Saved sites use their own `id` with a unique person
and site, as the model requires.

## Verification

- `SCHOOL-OPS-01` in `apps/api/tests/integration/reference-workflows.test.ts` runs field trip, course change, transfer handoff, credential release, health review and diploma through the generated SDK, with the refusals.
- `packages/database/schema/scenarios/school_operations.sql` proves privileges, inquiry limits and replay, and the school-year default.

### First pass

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

- Release the API, then apply `0193` and `0194` to primary with owner authorization. Both are release-first. The school operations pages are unavailable until `0194` is applied.
- Contact shares are recorded, but no screen for site staff reads them yet.
- An accepted health update is merged over the matching keys of the health profile. The submitted update is kept.
- The coordinator promotes a CI Brentwood artifact and regenerates OpenAPI/SDK if those surfaces must match a coordinator pin.
- Primary `becomuna_v1` is unchanged.
- Main is protected. Land only after `verify` and `browser-regression` pass on the proposed revision.

## References

- [Student information](../../../product/STUDENT-INFORMATION.md)
- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Academic records and credentials](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Capability restoration](../../../engineering/CAPABILITY-RESTORATION-STANDARD.md)
