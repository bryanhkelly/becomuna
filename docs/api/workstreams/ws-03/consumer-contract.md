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

| Operation                                                                                | Contract                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assignClassStaff`                                                                       | Requires `write_catalog` in the operation and an active `staff_assignments` placement covering the requested interval.                                                           |
| `scheduleClassOccurrence`                                                                | Native facilitated/onsite/online Class only; requires a valid calendar, active Class/deployment interval, and current teacher/instructor/facilitator coverage.                   |
| `reserveInstructionRoom`                                                                 | Requires the selected operation and site, a confirmed active space and enough capacity. Space rows are locked consistently before overlap checks.                                |
| `rescheduleClassOccurrence` / `cancelClassOccurrence`                                    | Requires the previously read timestamps. A run, supervision block or template-generated event cannot be changed.                                                                 |
| `openInstructionalSession`                                                               | Creates the actual run and expected session participants at the scheduled occurrence. Facilitated delivery requires the assigned, checked-in primary facilitator.                |
| `releaseInstructionActivity`                                                             | Freezes the supplied prompt and records an ordered release control event for a running run.                                                                                      |
| `recordInstructionActivityResponse` / `recordInstructionParticipation`                   | Records participation only. Neither creates attendance, completion or a grade.                                                                                                   |
| `recordSessionAttendance`                                                                | Revision-based instructional evidence. `expectedHead` is optimistic concurrency, not idempotency.                                                                                |
| `createSupervisionBlock` / `assignSupervisionStaff`                                      | Requires a matching confirmed room and a current eligible staffing decision. Primary and backup coverage are unique while open.                                                  |
| `recordSupervisionDuty` / `acceptRoomHandoff`                                            | Duty transitions pin eligibility and preserve the old assignment. A handoff creates a checked-in primary and releases the outgoing primary and incoming backup.                  |
| `checkInRoomPresence` / `checkOutRoomPresence`                                           | Operational physical presence by the checked-in primary. It is not official daily attendance and does not infer device activity.                                                 |
| `authorizeLearnerCheckout`                                                               | Checks canonical pickup authorization and guardian authority, rejects active custody holds, and atomically records a released pickup event plus departure.                       |
| `registerInstructionDevice`                                                              | Stores a SHA-256 device-key digest; the raw key is never persisted.                                                                                                              |
| `openInstructionDevicePairing` / `pairInstructionDevice` / `disconnectInstructionDevice` | Pairing tokens are stored only as digests, expire, and are pinned to the effective site policy. Cleanup runs explicitly and when a run finishes. Pairing never marks attendance. |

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
