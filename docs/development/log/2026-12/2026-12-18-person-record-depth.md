# Person record depth: schedule, lifecycle, safety, finance and professional records

[WS-PEOPLE-LIFECYCLE-360](../../work/PEOPLE-LIFECYCLE-360.md), product-owner direction on December 18: "do everything but 1 and 7" of the recommendations that followed the [unified person record](2026-12-17-people-lifecycle-360.md). Two recommendations were excluded: live acceptance on primary, and duplicate detection, merge and bulk import. The other eight are delivered here.

## Meaningful changes

### Database: `0142-person-record-depth`

The migration adds columns and functions; it changes no existing command except the directory read, which gains optional filters and keeps its 0124 behavior when they are omitted.

- **`professional_qualifications`** existed with no API. It gains nullable `organization_id`, `title`, `identifier`, `recorded_by`, `verified_by`, `verified_at`, `revoked_at` and `revocation_reason`. Two checks are added: a verified record held by an organization names its verifier and time, and a revoked one records when.
- **`audit_events`** gains an index on `object_id`, so the per-person audit read does not scan the table.
- **`organization_person_schedule(org, person, start, end)`** returns teaching, class, supervision and conference events from the organization's operations. Ranges are at most 93 days and 200 rows. It is gated like the person record.
- **`organization_person_details(org, person)`** returns the record's deeper sections. Each section is `null` when the reader may not see it:
  - adult designation from recorded birth dates;
  - teaching load, with active learners and sessions in the next seven days;
  - each enrolled class's age policy;
  - verified release collectors and custody hold, for managers or `read_custody_status`;
  - quiet hours and communication preferences, for managers;
  - the 50 newest audit events about the person and their roles, profiles, placements, staffing, guardian authorities, pickup authorizations and professional records, for managers;
  - admissions, for organization-level `manage_organization` or `write_enrollment`;
  - purchases and invoices with totals and payments, for organization-level `manage_organization`;
  - credentials issued by the organization, for organization-level `manage_organization` or `read_academic_record`;
  - professional records with derived expiry, for managers or `read_safeguarding`.
- **`set_role_assignment_end(session, digest, org, assignment, valid_to)`** sets or clears when a role ends. It requires `manage_organization` on the role's scope, refuses a past or pre-start date, and audits `role_assignment_end_set`.
- **`offboard_organization_person(session, digest, org, person, reason)`** requires organization-level `manage_organization` and refuses the actor themself. It refuses while the person has unreleased future supervision, room coverage, or staffing that starts later. Otherwise it ends current class staffing and placements, revokes every role in the organization, and audits `person_offboarded` with the reason and counts.
- **`record_professional_qualification`** is idempotent by client id: a different payload under the same id is a conflict. **`decide_professional_qualification`** verifies a pending record or revokes one with a reason. **`organization_expiring_qualifications`** lists verified records that have expired or expire within 1–365 days, for people the actor manages. Every change is audited.
- **`organization_person_directory`** gains site and status filters. Its search also matches a local identifier in operations the actor reads, and an exact email address only for people whose role the actor manages.

### API (organization module, regenerated OpenAPI and SDK)

- `GET /organizations/{organizationId}/people/{personId}/schedule?start&end` (`getOrganizationPersonSchedule`)
- `GET /organizations/{organizationId}/people/{personId}/details` (`getOrganizationPersonDetails`)
- `PUT /organizations/{organizationId}/role-assignments/{assignmentId}/end` (`setRoleAssignmentEnd`)
- `POST /organizations/{organizationId}/people/{personId}/offboarding` (`offboardOrganizationPerson`)
- `PUT /organizations/{organizationId}/people/{personId}/qualifications/{qualificationId}` (`recordProfessionalQualification`, `Idempotency-Key` equals the id)
- `POST /organizations/{organizationId}/qualifications/{qualificationId}/decision` (`decideProfessionalQualification`)
- `GET /organizations/{organizationId}/expiring-qualifications?withinDays` (`listExpiringQualifications`)
- `GET .../person-directory` accepts `siteId` and `state` (`active` or `pending`).

Every response schema is closed and typed. Money totals are decimal text.

### Web

- **Schedule tab** on every person record: the next two weeks of teaching, classes, supervision and conferences, and the current teaching load.
- **Lifecycle:** each active role can be given, changed or cleared an end date. Organization managers can offboard a person with a reason. Enrollment managers can withdraw a learner from an active class placement or transfer it to another class. Completion stays with the class's completion policy in the registrar.
- **Safety and release** on the Learning tab: adult or minor designation, each class's age policy, verified release collectors and custody hold. Guardian authority over an adult learner is not offered; an adult learner can still be granted authority as a guardian of others.
- **Communication preferences** on the Access tab, read-only: quiet hours and per-channel choices, which only the person can change.
- **Activity** merges audited changes, with who made them, into the record timeline.
- **Admissions, purchases and invoices, and credentials** on the Learning tab.
- **Professional records** on the Teaching tab: add, verify and revoke, with records expiring within 30 days flagged. People and access lists expiring and expired records for the next 60 days.
- **Directory:** site and status filters, search by name, local ID or the full email of someone you manage, and a CSV export of the filtered list. Cells that a spreadsheet would run as a formula are neutralized.

## Verification

Verified locally on disposable PostgreSQL 16 databases, on the merge of this work with main `e8f1419b`:

- `db:verify`, `migrations:check`, `db:apply` and `db:scenarios` pass.
- A fresh `db:migrate` through `0142-person-record-depth` applies, and `db:migration-equivalence` reports that the fresh installation, the historical upgrade and the compiled catalog match.
- `organization-journeys` integration (16 tests) passes. New assertions, under the restricted runtime role:
  - An operation-scoped registrar reads workload and age designation but gets `null` audit, finance and professional-record sections, and cannot offboard (404).
  - An organization administrator reads every section, including audit entries with the actor's name.
  - The schedule read refuses a range longer than 93 days.
  - A professional record replays idempotently, refuses a changed payload (409), appears in the expiring list, and needs a reason to revoke (422).
  - A role end date persists, is audited twice, refuses a past date (422), is concealed from another organization (404), and clears.
  - The directory finds a person by local identifier and by email, filters by status and site, and conceals the new reads across tenants (404).
  - Offboarding refuses the actor themself (422), revokes the leaver's role, and audits the reason.
- Web unit tests cover the merged timeline, audit wording, the adult rule, CSV quoting and formula neutralization, and the directory export.
- The authenticated browser regression passed with 168 persona-route checks on the production build. A new check sets a role end date from the record, reloads, finds the audited change with its author in Activity, and opens the Schedule tab. The directory filter check now waits for the filtered read instead of matching the unfiltered page.

## Remaining work

- Expiring professional records are listed on People and access and flagged on the record. No notification is sent yet when a record nears expiry.
- Offboarding refuses rather than reassigning supervision duty and room coverage. Those are reassigned from the class and the room first.
- Withdrawal and transfer use the existing class enrollment commands. A program enrollment has no withdrawal command yet.
- Professional records recorded before this migration have no organization and do not appear on any record.
- `0142-person-record-depth` is applied to primary (2026-12-18 10:25 UTC); its ledger checksums match the manifest (model `650dd66523a2`, schema `c26ba317336c`), read back read-only the same day. Live acceptance on primary and duplicate detection, merge and bulk import were excluded by the product owner.

## References

- [Work specification](../../work/PEOPLE-LIFECYCLE-360.md)
- [Unified person record](2026-12-17-people-lifecycle-360.md)
- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
