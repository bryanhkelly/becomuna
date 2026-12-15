# WS-03 consumer contract

WS-03 owns the native Class instructional lifecycle. A self-paced Class has no
`class_sessions`; it remains a WS-04 learning/attempt journey. WS-05 owns official
daily attendance and custody policy, while WS-03 records instructional
attendance, room presence, pickup execution evidence, participation and duty
facts.

## Commands

All commands are bearer-authenticated and actor-attributed. Unknown or
unauthorized resources are concealed as 404. Known but invalid lifecycle,
eligibility or interval state returns 422. Revision, room, capacity and replay
conflicts return 409. Successful first execution and an exact retry return 200.

| Operation                                                                                | Contract                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `assignClassStaff`                                                                       | Requires `write_catalog` in the operation and an active `staff_assignments` placement covering the requested interval.                                                                                                                                                               |
| `scheduleClassOccurrence`                                                                | Native facilitated/onsite/online Class only; requires a valid calendar, active Class/deployment interval, and current teacher/instructor/facilitator coverage. Does not infer a session activity plan.                                                                               |
| `getSessionActivityPlan` / `setSessionActivityPlan` / `syncSessionActivityPlan`          | Read or replace planned `session_activities` while the occurrence is still scheduled. Activities must come from the active class curriculum adoption. `syncSessionActivityPlan` copies the adopted course in curriculum order. `openInstructionalSession` requires a non-empty plan. |
| `reserveInstructionRoom`                                                                 | Requires the selected operation and site, a confirmed active space and enough capacity. Space rows are locked consistently before overlap checks.                                                                                                                                    |
| `rescheduleClassOccurrence` / `cancelClassOccurrence`                                    | Requires the previously read timestamps. A run, supervision block or template-generated event cannot be changed.                                                                                                                                                                     |
| `openInstructionalSession`                                                               | Creates the actual run and expected session participants at the scheduled occurrence. Facilitated delivery requires the assigned, checked-in primary facilitator.                                                                                                                    |
| `releaseInstructionActivity`                                                             | Freezes the supplied prompt and records an ordered release control event for a running run.                                                                                                                                                                                          |
| `recordInstructionActivityResponse` / `recordInstructionParticipation`                   | Records participation only. Neither creates attendance, completion or a grade.                                                                                                                                                                                                       |
| `recordSessionAttendance`                                                                | Revision-based instructional evidence. `expectedHead` is optimistic concurrency, not idempotency.                                                                                                                                                                                    |
| `createSupervisionBlock` / `assignSupervisionStaff`                                      | Requires a matching confirmed room and a current eligible staffing decision. Primary and backup coverage are unique while open.                                                                                                                                                      |
| `recordSupervisionDuty` / `acceptRoomHandoff`                                            | Duty transitions pin eligibility and preserve the old assignment. A handoff creates a checked-in primary and releases the outgoing primary and incoming backup.                                                                                                                      |
| `checkInRoomPresence` / `checkOutRoomPresence`                                           | Operational physical presence by the checked-in primary. It is not official daily attendance and does not infer device activity.                                                                                                                                                     |
| `authorizeLearnerCheckout`                                                               | Checks canonical pickup authorization and guardian authority, rejects active custody holds, and atomically records a released pickup event plus departure.                                                                                                                           |
| `registerInstructionDevice`                                                              | Stores a SHA-256 device-key digest; the raw key is never persisted.                                                                                                                                                                                                                  |
| `openInstructionDevicePairing` / `pairInstructionDevice` / `disconnectInstructionDevice` | Pairing tokens are stored only as digests, expire, and are pinned to the effective site policy. Cleanup runs explicitly and when a run finishes. Pairing never marks attendance.                                                                                                     |

## Reads

- `listTeachingClasses` and `getClassRoster` are workspace-scoped staff
  projections.
- `listLearningClasses` and `getClassSchedule` are personal learner
  projections. A self-paced learner receives no fabricated sessions.
- `listInstructionSessionParticipants` returns all participants to assigned
  session staff and only the learner's own participant row to that learner.
- `listMyFacilitatedSessions` is the facilitator queue, ordered by session ID and
  filtered by the selected operation/site.
- `listMySupervisionAssignments` is the facilitator duty queue.

Collections use `{ items, nextCursor }`; `nextCursor` is an opaque UUID cursor.
Timestamps are UTC instants. Prompt and response payloads are JSON, while
attendance and duty use stable state enums.

## Flexible instructional content disposition

The two instruction commands with flexible nested JSON are intentionally
different from stable receipt fields. `releaseInstructionActivity.prompt`
preserves the supplied release snapshot; `recordInstructionActivityResponse.response`
preserves submitted participation evidence. Both use the existing JSONB
owner-command contract. Content can vary by activity and does not establish
authority, attendance, assessment scores or completion.

The release receipt contains only release and run IDs. The response receipt
contains response, release and participant IDs. The assisted flag is a
separate typed field, and the database checks whether the authenticated
actor is the learner or authorized session staff. Do not expose raw
responses through generalized reporting or a public activity lookup.

The expanded authenticated SDK journey checks nested prompt/response
fidelity, same-request replay while the run is open, changed-payload
conflict, unrelated actor denial and independent persisted JSON and row
counts. These assertions do not establish a full content-kind vocabulary
or replay after the run closes. A release replay currently compares the
actor, run, activity and prompt but does not bind the event/request IDs;
that command-integrity gap requires coordinated owner-command review.

## Source facts for dependents

| Consumer | Facts                                                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| WS-04    | `class_session.id`, run, release, participant, response/evidence IDs and timestamps                                                         |
| WS-05    | `physical_presence`, session attendance revision and supervision/pickup event IDs; official decisions and custody policy remain WS-05 owned |
| WS-07    | Scheduled, rescheduled, cancelled, opened, handed-off and completed source identifiers; notification delivery is not implied                |
| WS-08    | Valid `class_staff_assignments` and actual supervision/delivery evidence, never a payment decision                                          |
| WS-09    | Participant/session/Class/operation/site grain, actor, occurred/recorded timestamps, revisions and supersession lineage                     |

Restricted names, presence details, eligibility and custody evidence must retain
their owner authorization. No reporting aggregate may be derived from a
connection or pairing event.

## WS-09 operational source-fact handoff

The following is a schema-grounded inventory of authoritative operational facts, not a reporting API or a metric definition. Each row identity is the named table's primary key; the listed fields describe join keys, state, timestamps and correction lineage. Use the current canonical model, verified owner commands and authorized reporting contracts. Do not read protected tables directly from a browser or general-purpose reporting endpoint.

Each fact has a database `created_at` record timestamp; use the explicit effective, occurrence, submitted, issued or decided timestamp for its business time. Preserve UTC instants and site timezone for local dates. Resolve organization/operation/site/Class through the stated owner lineage and temporal associations, not by duplicating fact rows across every affiliation. Reporting freshness, as-of history, denominator rules, permitted dimensions and disclosure decisions belong to WS-09. Raw person/contact identifiers and sensitive payloads are restricted; use aggregate/authorized projections with applicable consent and reporting grants. No real provider delivery, verified contact time, credit or cash movement may be inferred from intent or client telemetry.

- `class_sessions`: Scheduled occurrence via calendar event versus actual delivery. A sessionless self-paced Class does not manufacture a session. Source fields: `id`, `class_id`, `event_id`, `delivery_mode`, `state`, `actual_start`, `actual_end`.
- `session_delivery_runs`: Actual execution attempt; repeated runs do not automatically count as separate scheduled sessions. Source fields: `id`, `session_id`, `facilitator_id`, `state`, `started_at`, `ended_at`.
- `session_participants`: Expected participant; not proof of attendance or response. Source fields: `id`, `session_id`, `class_enrollment_id`.
- `session_attendance`: Attested attendance revision. Current and historical as-of views must retain predecessor lineage. Source fields: `id`, `participant_id`, `recorded_by`, `state`, `observed_at`, `is_current`, `supersedes_id`.
- `session_presence_evidence`: Presence evidence independent of official attendance and verified learning time. Source fields: `id`, `run_id`, `participant_id`, `asserted_by`, `kind`, `occurred_at`.
- `session_activity_releases`: One actual activity release; not proof of individual participation. Source fields: `id`, `run_id`, `session_activity_id`, `released_by`, `released_at`, `closed_at`.
- `session_activity_responses`: Learner response evidence; preserve assisted flag, not mastery. Source fields: `id`, `release_id`, `participant_id`, `recorded_by`, `client_submission_id`, `assisted`, `submitted_at`.
- `physical_presence`: Operational arrival/departure interval; not school-day attendance. Source fields: `id`, `block_id`, `enrollment_id`, `person_id`, `recorded_by`, `arrived_at`, `departed_at`.
- `pickup_events`: Restricted release decision; retain authorization lineage without broad disclosure. Source fields: `id`, `presence_id`, `dependent_person_id`, `collector_id`, `actor_id`, `decision`, `occurred_at`.

Resolve site from the actual event, room or supervision scope where available, not an arbitrary site assigned to a deployment. Pairing secrets, response payloads and restricted pickup identities are excluded. Operational presence is evidence for SIS, not an official daily attendance decision.

## Retained business scope and acceptance

The following domain requirements, stable capability references and original scenario IDs are retained from the former parallel directive. They define business scope, not an active assignment or a claim that every scenario has passed. Current source, contracts and authorized integration state govern implementation. Review discrepancies rather than silently dropping a requirement. Original directive: [historical source](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/workstreams/ws-03/DIRECTIVE.md).

| Coordination item                                       | Contract                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capability/gap references                               | CAP-006, CAP-008; G01, G15; facilitated learning, school-day supervision                                                                                                                                                                                                          |
| Dependencies                                            | WS-01 scoped authority, WS-02 Class/enrollment/adoption; WS-04 consumes participation; WS-05 owns official daily attendance and restricted safeguarding decisions                                                                                                                 |
| Single-writer module/component ownership                | extend existing instruction module; session scheduling, staffing, facilitation, room/resource use. Own reusable scheduling/availability/capacity adapter with WS-02 and WS-05 as consumers; no universal scheduling engine.                                                       |
| Existing operations/DB contracts to preserve or inspect | listTeachingClasses, listLearningClasses, getClassRoster, getClassSchedule; becomuna_auth.open_instructional_session, finish_instructional_session, accept_room_handoff, record_room_presence, record_attendance; my_supervision, class_schedule, class_roster, my_participation. |

## Owned business requirements

- Native Class staff assignment and scoped roster; scheduled Class session, calendar/time zone, conflicts, room/reservation, reschedule/cancel; scheduled vs actual run. Instructor opens/releases activity and closes actual session; recording/assisted/live participation, response evidence, device registration/pairing and shared-device cleanup according to policy. A self-paced Class has no fake scheduled sessions.
- Room facilitator eligibility, supervision block, primary/backup duty assignment, check-in, handoff, presence, authorized checkout/pickup and closure. Distinguish onsite presence, actual supervision, instructional participation and recorded attendance decision; no attendance inferred from connection or telemetry. Safeguarding/custody access belongs to WS-05; do not invent policy. Reuse canonical learner presence evidence for official SIS attendance.
- Teacher and facilitator workspace projections: next scheduled/actual sessions, rosters and appropriate duty queues, start/finish state, attendance and exception status; no separate persona persistence. WS-05 owns cross-domain workspace composition.

### Retained inventory from the prior complete API directive

The following original requirements remain in scope subject to the ownership boundaries above; where they overlap another workstream, consume its public contract instead of rebuilding it. Treat actual retained legacy evidence and approved canonical model as the authority for specific policies.

**Original phase C**

- Native Classes, staff assignments, Class calendar/schedule, scheduled occurrences, room/resource reservations, class roster, planned vs actual session, opening/finishing/cancellation/rescheduling, release of activities/materials, participant and attendance evidence, session controls, live/assisted participation and responses, device connection/pairing and shared-device policies.
- Room facilitator duties, qualification/eligibility, supervision blocks, primary/backup assignment, check-in/out, handoff, onsite presence and closure; distinguish scheduled duty, actual presence and attendance. Preserve school-day staffing and authorized pickup/safety workflows; never infer authorization from proximity or device pairing. Self-paced Classes do not require fake scheduled sessions.
- Execute: teacher schedules and opens an occurrence; facilitator accepts assigned duty, checks a learner in, handles a normal handoff, records presence/attendance, checks learner out; teacher closes delivery; devices/resources/activities close according to policy. Verify durable event history and correct roster, absence of unauthorized attendance or unassigned staff changes.

## Required executed SDK journeys

The following are minimum ordinary business journeys, not exhaustive endpoint lists. Use real synthetic roles and real persistence. Preserve previously verified references and map every missing retained verb to a test.

- **API-E2E-05 / WS03-01**: assign teacher and facilitator, schedule/open Class Session, list roster, release activity, record learner participation, onsite check-in, attendance decision, handoff to eligible backup, checkout and finish. Independent readback staff/duty/run/event/presence/attendance chain; verify after closing no stale open duty/run/device state.

- **WS03-02**: reschedule/cancel scheduled occurrence, enforce ordinary room/time/capacity conflict; unassigned staff and unrelated tenant cannot start, mutate roster/attendance or accept handoff; existing learner evidence remains.

- **WS03-03**: facilitator opens only assigned authorized room duty; check-in/out and handoff maintain primary coverage; deny another learner pickup without explicit authority. Shared-device credential/pairing policy and clean exit; pairing alone does not mark attendance.

- **WS03-04**: teacher/student see correct schedule, roster and session state; facilitator sees only assigned sessions; self-paced learner can use WS-04 without scheduled session. Preserve REF-02 and registered delivery/concurrency tests.

## Downstream handoff and boundaries

Hand actual session/attendance/participation evidence to WS-04 and WS-05, scheduling and availability primitives to conference owner WS-05, events to WS-07, metrics to WS-09. WS-02 owns enrollment/seat placement; WS-05 owns official daily attendance, safeguarding, academic record decisions. Do not duplicate them.
