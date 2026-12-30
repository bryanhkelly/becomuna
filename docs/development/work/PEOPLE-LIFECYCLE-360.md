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
- The record goes deeper (December 18 slice; [log](../log/2026-12/2026-12-18-person-record-depth.md)):
  - a Schedule tab with the next two weeks and the teaching load;
  - role end dates, offboarding with a reason, and class withdrawal and transfer;
  - safety and release details, with guardian features limited to minors;
  - read-only communication preferences;
  - the audit trail in Activity;
  - admissions, purchases, invoices and credentials;
  - teacher professional records with expiry;
  - directory filters by site and status, search by local ID or email, and CSV export.

- Staff handoffs from a person record, class or site program must filter the enrollment table by the same exact record identities that initialize the forms. Changing or clearing a handoff resets its drafts and paging. The staff endpoint still authorizes the selected scope; a bounded or failed read must not imply that a learner has no enrollments. See the [person-to-enrollment handoff candidate](../log/2026-12/2026-12-29-person-enrollment-handoff.md).

- Learner 360 serves adults and K–12 students in the same Learning tab. Actual class credit modes, age designation and issued recognition are independent. Applicant or issued-award history keeps Learning available even without a learner role or academic ID. Staff commands and official-record links require the relevant effective workspace and selected operation; award expiration and accessibility of additional records are not inferred from missing data. See the [learner pathway candidate](../log/2026-12/2026-12-30-learner-360-pathways.md).

- The Teacher 360 person-to-class assignment handoff resolves the exact authorized person independently of the directory result window. Changing the class or person resets the staffing draft; a refused handoff cannot seed the command. Accepted assignments link back to the authorized Teaching record. See the [staffing handoff candidate](../log/2026-12/2026-12-29-teacher-class-staffing-handoff.md).

- The person profile's current teaching count follows the same distinct Class and validity rules as the canonical teaching-load read. The Teaching tab names its rows as individual role assignments and identifies upcoming, current and ended placement validity. See the [teaching workload correction](../log/2026-12/2026-12-29-teacher-workload-validity.md).

- The cumulative Teacher 360 candidate has been reconciled onto current main for exact-revision verification. See the [December 30 reconciliation](../log/2026-12/2026-12-30-teacher-360-reconciliation.md).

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
- The person-record-depth migration `0142` is applied to primary (December 18); see its dated evidence. Live HTTP acceptance remains separate.

[Current evidence, delivered slices and owned gaps](../log/2026-12/2026-12-17-people-lifecycle-360.md)
