# WS-03 implementation and verification ledger

Baseline: main `58e0bb8a9f142981faa5e4b1ff2508bc6c63c9c4`, verify run [47193526000](https://github.com/bryanhkelly/becomuna/actions/runs/47193526000) successful (December 3, 2026). Source commits on main: `2511be896dedbe8ecf168b3863a20b3289aa8d78` (HTTP), `1d99d9e1809a77de00ff1882369d82d4f038ce31` (service), `ebe0a584e328cc417fd84ff201669a27086b01d4` (repository). WS-00 shared integration request: [issue #7](https://github.com/bryanhkelly/becomuna/issues/7). This is **not verified acceptance**.

## Capability/operation status

| Capability | Persona | Scoped contract | OperationId | State |
| --- | --- | --- | --- | --- |
| Read Class roster | Teacher | `class_roster`; `requireTeacherWorkspace` | `getClassRoster` | Existing baseline |
| Read Class schedule | Teacher/learner | `class_schedule_upcoming`; class authorization | `getClassSchedule` | Existing baseline |
| Revise session attendance | Assigned session staff | `becomuna_auth.record_attendance`; session/actor grant and expected head | `recordSessionAttendance` POST `/api/v1/session-participants/:participantId/attendance` | Domain source committed; SDK, HTTP and persisted verification pending |
| Onsite room presence arrival | Active primary facilitator | `becomuna_auth.record_room_presence`; supervision duty, enrollment and current event guards | `checkInRoomPresence` POST `/api/v1/supervision-blocks/:blockId/presence/check-in` | Domain source committed; SDK, HTTP and persisted verification pending |
| Onsite room presence departure | Active primary facilitator | Same, matching existing presence ID; cannot authorize custody or pickup | `checkOutRoomPresence` POST `/api/v1/supervision-blocks/:blockId/presence/check-out` | Domain source committed; SDK, HTTP and persisted verification pending |
| Class staff assignment, scheduled occurrence, start/finish, room conflict, duty assignment/check-in/handoff, participation/response, device pairing/cleanup | Teacher/facilitator/student | No validated complete canonical write contracts in reviewed existing Instruction repository; new restricted commands must be coordinated | Not assigned | Not implemented |

The current commands use the existing database transaction boundary and verified session actor. New API request IDs are explicit revision/presence UUIDs; attendance expectedHead is separate optimistic concurrency. Room presence is evidence of onsite presence, not official daily attendance or consent for pickup. Never infer attendance from a connection.

## Scenario execution register

| Scenario | Required verification | Status |
| --- | --- | --- |
| API-E2E-05 / WS03-01 | Assign staff, schedule/open, roster, activity release, participation, supervised presence, handoff and closure; SQL readback | Not executed: most write contracts not implemented |
| WS03-02 | Conflict/reschedule/cancel and unauthorized staff or tenant mutation | Not executed |
| WS03-03 | Authorized facilitator duty/presence and custody denial, pairing isolation | Not executed; custody belongs to WS-05 |
| WS03-04 | Scoped teacher/learner/facilitator schedule, self-paced path | Not executed |

No local PG18 or Neon HTTP/SDK replay was performed in this pass. No direct database writes or primary migration were applied. Source compilation, contract drift, SDK generation and exact merged-main CI are awaiting recorded execution. Do not infer acceptance from a successful baseline check.

## Handoff and source facts

WS-04 receives future actual-session and participant UUIDs after verified creation/participation operations exist. WS-05 consumes presence and session-attendance evidence but owns official daily attendance and custody decisions. WS-07 receives future event intents, not delivery receipts. WS-09 source facts: session participant ID, session ID, class enrollment, recorded actor, observed timestamp, revision and supersession; presence ID, supervision block, enrollment, person, recorded actor, arrived/departed timestamps. Access and consent restrictions must be preserved in projections.

Blocker record: `WS03-SHARED-01` — owner WS-00; dependency shared OpenAPI/SDK generation and acceptance; attempted domain HTTP/service/repository implementation and [integration request #7](https://github.com/bryanhkelly/becomuna/issues/7); affected three new operation IDs; independent work continued in instruction module; remaining generated contracts and tests. `WS03-DB-02` — owner WS-03 with WS-00 migration allocation; dependency additional restricted functions for staffing/scheduling/session/duty/device lifecycle; inspected existing instruction repository and security.sql; remaining implementation and isolated PG18 verification.
