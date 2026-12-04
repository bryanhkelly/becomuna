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
