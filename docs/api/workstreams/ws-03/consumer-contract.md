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
