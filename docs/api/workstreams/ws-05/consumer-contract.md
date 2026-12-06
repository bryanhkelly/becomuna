# WS-05 consumer contract

## Ownership

WS-05 owns official SIS decisions, restricted student operations, conference
lifecycle, and cross-domain workspace composition. WS-01 owns identity and
guardian authority, WS-02 owns applications and enrollment, WS-03 owns
instructional presence and schedules, WS-04 owns released learning evidence,
and WS-07 owns communication policy and delivery. Brentwood owns display and
banner rotation.

## Public operations

| Operation                                                                                                                                 | Method/path                                             | Authority and lifecycle                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------- |
| `createConferenceSeries`                                                                                                                  | `POST /api/v1/conference-series`                        | Teacher/registrar `write_conference`; actor+idempotency payload           |
| `createConferenceSlot`                                                                                                                    | `POST /api/v1/conference-series/{seriesId}/slots`       | Organizer and operation calendar                                          |
| `publishConferenceSeries`                                                                                                                 | `POST /api/v1/conference-series/{seriesId}/publication` | Requires an available future slot                                         |
| `listConferenceSlots`, `createConferenceBooking`, `replaceConferenceBooking`, `cancelConferenceBooking`                                   | existing conference booking routes                      | Guardian authority or learner self; command receipt verified              |
| `prepareConference`, `completeConference`, `listConferenceNotes`                                                                          | booking preparation/completion/notes                    | Organizer only for writes; note visibility controls reads                 |
| `createAcademicYear`, `createAcademicTerm`, `createAcademicStudent`, `placeAcademicStudent`                                               | SIS collection routes                                   | Formal school registrar operations                                        |
| `recordDailyAttendance`, `listDailyAttendance`                                                                                            | `/api/v1/daily-attendance`                              | Attendance permission; corrections preserve prior revision                |
| `adoptOfficialAcademicGrade`, `awardAcademicCredit`                                                                                       | official grade and credit routes                        | Separate institutional decisions; credit only from current final grade    |
| `issueAcademicTranscript`, `listAcademicTranscripts`                                                                                      | `/api/v1/academic-transcripts`                          | Immutable snapshot; reissue uses `priorIssuanceId`                        |
| `getGraduationEligibility`, `recordGraduationDecision`                                                                                    | graduation routes                                       | Published requirement set and fulfillment evidence                        |
| `recordStudentCustodyHold`, `recordStudentHealthVisit`, `createStudentSupportPlan`, `openStudentSafeguardingCase`, `recordPickupDecision` | restricted SIS routes                                   | Purpose-specific write permissions; custody denial is authoritative       |
| `listRestrictedStudentRecords`                                                                                                            | `GET /api/v1/restricted-student-records`                | Returns only case/grant/guardian/subject-visible rows                     |
| `getMyWorkspace`                                                                                                                          | `GET /api/v1/workspaces/me`                             | Composes owner projections; no persona persistence                        |
| `listDashboardHighlights`                                                                                                                 | `GET /api/v1/dashboard-highlights`                      | Recipient-scoped WS-07 announcements, effective dates, ascending position |

Collections use `{ items, nextCursor }`. Idempotent commands derive deterministic
IDs from actor and idempotency key. The database binds the remaining request
payload and returns the authoritative resource UUID. A changed payload for the
same key returns `409 conflict`.

## Cross-domain inputs and outputs

- **WS-02:** `applications`, accepted `admission_offers`, active `enrollments`
  and `academic_placements` are reused. WS-05 does not create a second
  admissions or enrollment mechanism.
- **WS-03:** `physical_presence` and scheduled supervision are pinned as
  evidence. Official daily attendance remains a separate decision.
- **WS-04:** current released `class_outcomes` are the exact adopted grade
  source. Noncredit completion never creates official grades or credit.
- **WS-07:** booking creation, replacement and cancellation emit
  `conference.booked`/`conference.cancelled` events and corresponding
  notification intents in the same transaction. Cancelled reminders become
  archived. Provider delivery remains external to this contract.
- **WS-09:** transcript issuance IDs, grade/credit IDs, attendance revision
  lineage, conference booking/event IDs, and workspace section/item IDs are
  stable source identifiers. No metric formulas are implemented.

## Errors and privacy

- `401 unauthenticated`: missing/invalid session.
- `403 context_required` or `forbidden`: workspace/self-context/permission
  failure.
- `404 not_found`: concealed foreign or invisible resource.
- `409 conflict`: idempotency payload collision or capacity conflict.
- `409 conflict_revision`: optimistic revision conflict.
- `422 invalid_precondition`: state, evidence or lifecycle mismatch.
- `500 internal_error`: missing authoritative mutation receipt.

Conference notes, safeguarding details, health details, support goals and
custody reasons are never projected by broad workspace queries. Guardian access
is purpose-bound by active authority scope. WS-05 does not log tokens or
restricted payload values.

## WS-09 operational source-fact handoff

The following is a schema-grounded inventory of authoritative operational facts, not a reporting API or a metric definition. Each row identity is the named table's primary key; the listed fields describe join keys, state, timestamps and correction lineage. Use the current canonical model, verified owner commands and authorized reporting contracts. Do not read protected tables directly from a browser or general-purpose reporting endpoint.

Each fact has a database `created_at` record timestamp; use the explicit effective, occurrence, submitted, issued or decided timestamp for its business time. Preserve UTC instants and site timezone for local dates. Resolve organization/operation/site/Class through the stated owner lineage and temporal associations, not by duplicating fact rows across every affiliation. Reporting freshness, as-of history, denominator rules, permitted dimensions and disclosure decisions belong to WS-09. Raw person/contact identifiers and sensitive payloads are restricted; use aggregate/authorized projections with applicable consent and reporting grants. No real provider delivery, verified contact time, credit or cash movement may be inferred from intent or client telemetry.

- `academic_student_records`: Institution-specific student identity; not a separate learner identity. Source fields: `id`, `person_id`, `institution_id`, `status`.
- `daily_attendance`: Official school-day decision with revision lineage, not physical presence. Source fields: `id`, `enrollment_id`, `attendance_date`, `state`, `recorded_by`, `supersedes_id`, `is_current`.
- `daily_attendance_presence_pins`: Exact attendance-to-presence evidence relationship. Source fields: `id`, `attendance_id`, `presence_id`, `enrollment_id`, `person_id`.
- `official_academic_grades`: Separate authorized adoption of a common outcome; retain operation capability and issuer context. Source fields: `id`, `student_record_id`, `outcome_id`, `term_id`, `issuer_id`, `actor_id`, `finalized_at`, `supersedes_id`, `class_enrollment_id`, `operation_id`, `is_current`.
- `credit_awards`: Formal credit award only; decimal credits never inferred from grade, attendance or noncredit completion. Source fields: `id`, `student_record_id`, `grade_id`, `issuer_id`, `operation_id`, `credits`, `subject`, `awarded_at`, `recognition_id`.
- `academic_record_issuances`: Immutable issuance history; exact grade revisions linked through academic_record_grade_pins. Snapshot is restricted. Source fields: `id`, `student_record_id`, `issuer_id`, `operation_id`, `kind`, `issued_at`, `supersedes_id`.
- `graduation_decisions`: Authorized graduation decision, not a derived credential issued by reporting. Source fields: `id`, `student_record_id`, `requirement_id`, `operation_id`, `actor_id`, `decision`, `decided_at`, `supersedes_id`, `is_current`.
- `conference_bookings`: Booking and replacement lineage; appointment and held outcome are distinct. No restricted conference notes in broad reporting. Source fields: `id`, `slot_id`, `booker_id`, `learner_id`, `previous_booking_id`, `state`.

Academic records require institution/operation scope, purpose-bound guardian authority and current reporting permissions. Raw transcript snapshots, custody reasons, safeguarding, clinical details and conference notes are excluded from general facts.

## Retained business scope and acceptance

The following domain requirements, stable capability references and original scenario IDs are retained from the former parallel directive. They define business scope, not an active assignment or a claim that every scenario has passed. Current source, contracts and authorized integration state govern implementation. Review discrepancies rather than silently dropping a requirement. Original directive: [historical source](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/workstreams/ws-05/DIRECTIVE.md).

| Coordination item                                       | Contract                                                                                                                                                                                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capability/gap references                               | CAP-009, CAP-010, CAP-014; G04, G05, G08, G15, G17; formal SIS and school operations                                                                                                                                                                             |
| Dependencies                                            | WS-01 account/guardian authority, WS-02 placement/enrollment, WS-03 schedules/presence, WS-04 released grades; WS-07 communications contract; conference subset can proceed before academic issuance                                                             |
| Single-writer module/component ownership                | formal academic records, conferences (extend existing), cross-domain persona workspace composition, custody/safeguarding policy and official daily attendance.                                                                                                   |
| Existing operations/DB contracts to preserve or inspect | listDependents, listConferenceSlots, listConferenceBookings, createConferenceBooking, replaceConferenceBooking, cancelConferenceBooking; book_conference, cancel_conference, issue_transcript; prior enrollment/grade/attendance functions via canonical owners. |

## Owned business requirements

- Formal school admissions institutional student record, academic year/term, placement, daily attendance and corrections, grade checkpoints and official adoption, academic credit, transcripts/reissue and graduation eligibility under real institutional policy. Do not duplicate enrollment/gradebook; separate released learning grade and authorized academic decision. Ordinary noncredit completion never awards credit.
- Scope restricted health/support/custody/safeguarding to explicit purpose and permissions, protect record contents/PII, honor denied pickup and custody restrictions. WS-03 owns operational presence and duty; official daily attendance is a separate decision pinned to evidence. No invented clinical/legal policy.
- Extend existing conference routes to teacher series/create/publish, availability/slots, eligibility, preparation/topics, participants, bookings and outcome/follow-up; guardian/student discover/book/replace/cancel, confirmations/reminders via WS-07. Failed replacement preserves original; separate booking and attendance/meeting outcome. Guardian remains actor and names learner; notes restricted. Preserve Classroom Connect capabilities verified from CAN OS; communications delivery owned by WS-07.
- Compose teacher, learner, guardian, registrar and room facilitator workspace projections using existing owner contracts. Include site leader/operator/platform admin appropriately scoped; no new persona stores or duplicated calculations. Preserve ordered, effective audience-scoped dashboard banner/highlights payload, links/media refs, consent where applicable; Brentwood owns rotation. WS-06 owns public publication, WS-07 owns campaign/announcement content; use existing canonical source. Do not render UI.

### Retained inventory from the prior complete API directive

The following original requirements remain in scope subject to the ownership boundaries above; where they overlap another workstream, consume its public contract instead of rebuilding it. Treat actual retained legacy evidence and approved canonical model as the authority for specific policies.

**Original phase E**

- Licensed school admissions, institutional student record, school year/term/calendar, academic placement, course/Class schedule, daily and Class attendance with independent evidence, school-day duties and presence, grade periods, official academic grades, credit award, transcripts, corrected/reissued records, graduation requirements and eligibility, recognized prior learning where retained. Support formal policy without requiring community programs to use school-only records.
- Registrar workflows: review applications/documents, admit/place/enroll, transfers, attendance corrections with authority, academic checkpoints, approved credit adoption, transcript issuance/correction. Preserve prior official grades/credit and audit trail, no silent rewrite.
- Safeguarding, restricted health/support and custody records require purpose-limited grants; do not expose broad student PII. Do not invent a custody or clinical decision policy. Block sensitive operations until authoritative requirements are established.
- Execute: one representative formal semester from placement to Class completion, released grade, separately authorized credit and transcript; correct a grade/record without losing the earlier issuance. Deny non-authorized issuer. Contrast with noncredit completion that produces no institutional credit.

**Original phase F**

- Teacher conference series, availability/slots, scope and eligible learners, preparation/topics, participants, booking list, outcomes/follow-up. Guardian/learner discover allowed slots, book, reschedule, cancel, receive confirmation and reminders, see own booking history. Ensure actual teacher/participant authority, capacity, time zones, conflict and cancellation policy; failed reschedule preserves original booking. Complete meeting, record scoped notes/outcome and follow-up; notification delivery is separately verified.
- Support Classroom Connect and related teacher/guardian communication capabilities retained from prior product; verify actual scope rather than inventing new communication channels. Conference notes are not universally readable by guardian/staff roles.
- Role-specific dashboard/workspace projections: teacher (Classes, roster, sessions, assignments, grading, conferences); learner (next activity, schedule, work, gradebook, progress); guardian (authorized dependents, schedule, progress, conferences); registrar (admissions, records, enrollments, transfers); room facilitator (assigned duty, room/session roster, check-in/out, handoff); site leader/admin, partner operator and platform administrator (scoped operations). Reuse shared domain projections, do not build parallel persona persistence.
- Preserve dashboard banner capability: API supplies authorized/published, active, ordered banner/highlight items, audience scope, effective dates, media references and permitted links if retained. Brentwood owns rotation/presentation only. Use existing canonical content/promotion entities if suitable; avoid a second announcement platform. Support dismiss/read state only if product requirements call for it.
- Execute cross-persona conference booking, reschedule, cancellation, completion, notification receipt and readback. Verify role dashboard counts/queues reflect actual persisted state transitions, not hardcoded examples.

## Required executed SDK journeys

The following are minimum ordinary business journeys, not exhaustive endpoint lists. Use real synthetic roles and real persistence. Preserve previously verified references and map every missing retained verb to a test.

- **API-E2E-07 / WS05-01**: representative formal semester admission/placement, term, Class enrollment, attendance and correction, released grade -> separate authorized grade adoption/credit -> transcript issue -> correction/reissue, with immutable prior issuance and evidence pins. Unrelated registrar/teacher cannot issue; noncredit comparator yields no official credit.

- **API-E2E-06 / WS05-02**: teacher creates/publishes series with slot, guardian discovers for authorized learner, books, retries, replaces, cancels, completes another meeting, records restricted outcome/follow-up. Verify capacity race, failed replacement keeps original, unauthorized guardian/foreign slot rejected, notification intent durable; external receipt separate. Preserve REF-05.

- **WS05-03**: authorized daily attendance decision and correction from actual presence; custody restriction denial and sensitive record access proof, no broad staff visibility. Do not simulate a policy absent owner evidence.

- **API-E2E-15 / WS05-04**: five core personas retrieve scope-specific workspaces before/after prior business operations; queues/counts/next actions reflect persisted records. Verify actual content for teacher, learner, guardian, registrar, facilitator; unauthorized tenants and unreleased grades/private notes excluded. Verify banner audience/effective dates/published order, no UI rotation logic.

## Downstream handoff and boundaries

Use WS-02 enrollment, WS-03 presence/schedule, WS-04 grade evidence, WS-07 notification service; provide workspace composition contracts for all application consumers and academic/meeting evidence to WS-09. WS-06 owns launch/publishing, not conference notes. No alternate portal API.
