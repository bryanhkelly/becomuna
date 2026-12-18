# WS-PEOPLE-LIFECYCLE-360: One person, every role

The product owner dispatched one end-to-end integration agent on December 17 for Becomuna and Brentwood. The goal is a person-centered experience across people, teachers, students, staff and guardians. Each person has one authoritative identity. This is product integration and workflow completion: backend changes are made only where a functional gap is demonstrated. [WS-00](https://github.com/bryanhkelly/becomuna/issues/119) serializes migrations.

## Outcome

- A searchable people directory lists each person once, with every role they hold or were invited to and where it applies.
- One person record per organization, at `/organizations/:organizationId/people/:personId`, built on the Brentwood `PersonProfilePage`. Its tabs:
  - Access: roles, program profiles and account.
  - Teaching: classes, placements and staffing.
  - Learning: enrollments, placements, attendance and records.
  - Relationships: guardians and dependents.
  - Activity.
- Existing records can be corrected and their lifecycle managed in place: assign or revoke roles, correct program profiles, enable or disable access, place or end staff placements, and grant or revoke guardian authority.
- Navigation runs between people, classes, programs, sites and the organization. Records are chosen by name instead of by typed id.
- Directory access, record-level reads and tenant isolation are enforced in the database, not in the browser.

## Acceptance

- Verify each workflow end to end on disposable personas, with persisted readback, under the restricted runtime role:
  - create, invite and manage a person
  - assign a teacher to an operation and a class
  - follow a teacher's classes and students
  - admit and enroll a student, and view their history
  - guardian authority and its revocation
  - multiple roles on one person, without duplicates
  - cross-tenant denial
- `0124-organization-person-record` is applied to primary. Live HTTP acceptance against primary remains.

[Current evidence, delivered slices and owned gaps](../log/2026-12/2026-12-17-people-lifecycle-360.md)
