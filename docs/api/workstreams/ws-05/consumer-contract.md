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
