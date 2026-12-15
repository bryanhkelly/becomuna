# APP-04 implementation register

Date: 2026-12-04

## Scope and baseline

This working-tree application slice consumes the canonical generated SDK and the verified Brentwood package. It does not add an API, generated artifact, direct database access, Section model, alternate shell, QA-only route, or simulated transport.

- Repository baseline: `b1add1403be972caace17e63d1f6ab1d7ca6df9f`.
- APP-00, APP-02, and APP-03 working-tree application sources were preserved.
- An established authenticated APP-00 session is the accepted precondition. OIDC bootstrap configuration is not an APP-04 implementation gate, and the screens consume the resolved actor, credential, organization, operation, site, and represented context from that session.
- No primary database mutation or migration was performed.
- Persisted cross-persona and realtime/provider results require their own evidence; authentication itself is not treated as missing.

## Route, role, and operation map

| Route                                          | Persona boundary                                                                                      | Canonical operations                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                            | Teacher, instructor, educator, facilitator, scorer, assessor, supervisor                              | `getMyWorkspace`/`listDashboardHighlights` context plus `listTeachingClasses`, `listMyFacilitatedSessions`, `listMySupervisionAssignments`, `recordSupervisionDuty`                                                                                                                                                                                                                                      |
| `/classes/:classId`                            | Teacher/facilitator/scoring staff; learner and administrator retain their existing shared-route views | `getClassCurriculum`, `listClassCurriculumActivities`, `getClassSchedule`, `getClassRoster`, `listClassAssignments`, `listClassSubmissions`, `listClassGradebook`                                                                                                                                                                                                                                        |
| `/classes/:classId` assignment controls        | Teacher-authorized mutation only                                                                      | `createClassAssignment`, `updateDraftAssignment`, `publishClassAssignment`                                                                                                                                                                                                                                                                                                                               |
| `/classes/:classId` grade controls             | Teacher/scorer-authorized mutation only                                                               | `recordSubmissionGrade`, `releaseGradeRevision`                                                                                                                                                                                                                                                                                                                                                          |
| `/classes/:classId` operator schedule controls | Existing administrator/operator Class view                                                            | `assignClassStaff`, `scheduleClassOccurrence`, `reserveInstructionRoom`, `rescheduleClassOccurrence`, `cancelClassOccurrence`                                                                                                                                                                                                                                                                            |
| `/sessions/:occurrenceId`                      | Facilitator deep link from the authorized session projection                                          | `listMyFacilitatedSessions`, `getSessionActivityPlan`, `syncSessionActivityPlan`, `setSessionActivityPlan`, `listClassroomRehearsalMedia`, `openInstructionalSession`, `finishInstructionalSession`, `listInstructionSessionParticipants`, `openInstructionDevicePairing`, `controlInstructionClassroomMedia`, `releaseInstructionActivity`, `recordInstructionParticipation`, `recordSessionAttendance` |
| `/assessment-scoring/:scoringAssignmentId`     | Exact authorized scorer deep link                                                                     | `listAssessmentScoringResponses`, `scoreAssessmentResponse`, `finalizeAssessmentResult`                                                                                                                                                                                                                                                                                                                  |

## Package disposition

| ID     | Disposition                                                     | Boundary and evidence                                                                                                                                                                                                                                                                                                                                   |
| ------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A04-01 | Implemented for accepted projections                            | The staff dashboard displays only real teaching Classes, facilitated sessions, supervision assignments, and authorized highlights. It does not synthesize workload or completion counts.                                                                                                                                                                |
| A04-02 | Implemented                                                     | One native Class route now selects administrator, learner, or instructional staff composition from the verified workspace role. Teacher/facilitator reads retain API authorization and explicit denied states.                                                                                                                                          |
| A04-03 | Implemented with candidate-reader gap                           | Operator Class detail reads schedule and submits exact staff, schedule, room, reschedule, and cancel commands. Candidate staff, calendars, and rooms are supplied only as accepted owner IDs; the UI does not guess availability or invent conflict results.                                                                                            |
| A04-04 | Partial                                                         | A staff member can record own duty check-in/check-out from an accepted assignment. Safe handoff is blocked because no reader exposes the outgoing, incoming, and new-primary assignment identities together.                                                                                                                                            |
| A04-05 | Implemented for accepted control/read models                    | Session console plans adopted curriculum activities while scheduled, previews rehearsal media from the plan, and shows schedule state, exact occurrence/run/site identity, participants, and server receipts for open/finish. Open is blocked until a non-empty plan exists. Run state does not imply attendance, participation, completion, or grades. |
| A04-06 | Partial                                                         | Facilitator opens pairing, controls synchronized video, copies a presentation display link, and retains short-lived pairing tokens in page state. APP-03 owns learner/device pairing; presentation display polling uses pairing-scoped readback. Live push and formal reconnect protocol are not claimed.                                               |
| A04-07 | Partial across owners                                           | Facilitator can release an exact prompt and record separate observed participation. APP-03 must provide the accepted companion response reader/control before response viewing is activated. Response records are never inferred from presentation state.                                                                                               |
| A04-08 | Session attendance implemented; presence/checkout blocked       | Session attendance is explicit and revision-linked, distinct from device connection and participation. Physical presence reader/assignment discovery and APP-06 pickup/custody projections are insufficient for safe learner presence or checkout UI.                                                                                                   |
| A04-09 | Assignment and review implemented; file attachment gap          | Teachers can create/update/publish exact assignment revisions and inspect authorized submissions. Canonical file assignment/upload attachment UI remains blocked until the accepted teacher file lifecycle is exposed through the app helper. No direct asset URL or upload is invented.                                                                |
| A04-10 | Implemented for exact records; missing-work denominator blocked | Submission grade drafts and explicit release controls use authoritative expected heads and revision receipts. Gradebook keeps zero, no points, draft, and released states distinct. No missing-work percentage or denominator is inferred from a bounded page.                                                                                          |
| A04-11 | Scoring deep link implemented                                   | Authorized scorer deep links load exact response/item/form context, score response revision queues, and finalize attempts. Scoring-queue discovery and independent review/adoption role/result readers are missing, so authoring, queue navigation, review, and gradebook adoption are not fabricated.                                                  |
| A04-12 | Blocked by accepted owner operations                            | Teacher referral, notices, discussions, professional development, and restricted learner support are not activated without their canonical read/write contracts.                                                                                                                                                                                        |
| A04-13 | Blocked by URL/meeting owner                                    | No external launch, credentials, provider attendance, or meeting embedding is presented without an accepted launch/discovery contract.                                                                                                                                                                                                                  |

## Safety and authority boundaries

- Switching a dashboard or represented context never grants authority; every protected request uses the current session headers and the API remains authoritative.
- Teacher and facilitator controls are separate. Assignment/grading controls are shown only for teaching/scoring role contexts; the API still decides access.
- Physical room presence, device connection, session participation, attendance, completion, grade release, and official academic outcome are separate records.
- Pairing tokens are generated in memory and are not stored in analytics or durable browser state.
- Assessment scoring keys are rendered only by the authorized scoring-assignment route and are not placed in learner routes, notices, logs, or shared cache keys outside the scoped session query cache.
- Browser time, page visibility, reservation, pairing, and URL possession are never treated as verified learning, attendance, presence, safety, or official credit evidence.

## Verification performed

```text
npm run typecheck -w @becomuna/web
passed

npm test -w @becomuna/web
3 passed

npx eslint [APP-04 TypeScript files] --max-warnings 0
passed with zero warnings

npm run build -w @becomuna/web
passed; 2136 modules transformed

Production preview responsive readback
320, 390, 768, 1280, 1440 CSS px: body width matched viewport width.
Protected workflows assume the accepted APP-00 authenticated session; no
local QA identity or alternate sign-in path was introduced.
```

## Owner handoffs

1. **JOINT-03 / APP-03:** expose accepted learner companion pairing, current connection state, released prompt, response receipt, reconnect/closure, and revocation projections before Classroom Connect is called interactive or realtime.
2. **APP-01 / API-02:** provide authoritative candidate staff, room/space, calendar, and conflict readers if APP-04 must offer selection rather than exact owner-issued IDs. Add assignment-block readers for safe room handoff identities.
3. **JOINT-03 / APP-03:** provide authorized learner activity-response/control reads, no-device facilitated practice state, and explicit response receipts.
4. **File/media owner:** complete teacher assignment attachment lifecycle in the shared SDK helper, including attachment listing, upload completion, expected assets, and failed-upload retry.
5. **Assessment owner:** provide scoring-assignment queue discovery, exact form/attempt/result readers, independent reviewer role-assignment discovery, and review/adoption projections. Do not expose answer keys to non-scorers.
6. **APP-06:** own daily attendance, learner checkout, custody/pickup authorization, and official grade adoption/release visibility. Current UI intentionally blocks those workflows rather than infer clearance.
7. **URL/resource owner:** provide canonical meeting registration, association, safe external launch, and revocation/expiry behavior before APP-04 activates external meeting launch.

## Not claimed

Authentication is accepted as an APP-00 prerequisite. Persisted cross-persona readback, synchronized playback, durable reconnect, live push, live provider, official attendance, official credit award, statutory safety clearance, external meeting, production worker, and provider-attendance behavior are not claimed by this register unless separately evidenced.
