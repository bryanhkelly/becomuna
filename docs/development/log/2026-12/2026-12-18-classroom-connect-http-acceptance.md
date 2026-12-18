# December 18, 2026 — Classroom Connect HTTP acceptance and coordination refresh

The product owner asked for changes that need no database modification. This slice closes the Classroom Connect HTTP acceptance gaps, fixes one API defect the new assertions found, and refreshes `STATE.json`. Repository revision: main `04fded2d`. No migration was written, allocated or applied.

## Meaningful changes

- **HTTP acceptance** in `apps/api/tests/integration/instruction-delivery.test.ts`, on the existing WS-03 fixture:
  - `getSessionAttendanceVerification`: the facilitator reads an open verification window for the run.
  - `listInstructionSessionAttendance`: both revisions are returned; the correction (`late`) is current and supersedes the first record (`present`).
  - `pairInstructionDevice`: an outsider gets 404, a wrong pairing code is refused, and neither creates a connection row. The successful path was already covered through the SDK's `connectClassroomDevice`.
  - `createClassroomMediaDownload`: the facilitator and a connected learner each get a 60-second `https` link for the playing video; an outsider gets 404.
  - `createClassroomRehearsalMediaDownload`: a planned asset returns a 60-second `https` link, and an asset outside the session plan returns 404.
  - An outsider also gets 404 for both attendance reads.
- **Defect fixed:** `downloadClassroomMedia` in `apps/api/src/modules/files/service.ts` called `requireResourceInWorkspace` without `{ participants: true }`. The database function `instruction_classroom_media` authorizes a learner with an open device connection and active enrollment, but the API refused that learner first with 404, so the learner's own device could not load the classroom video. The fix matches the instruction service's learner reads. Staff with a resolved workspace still keep the workspace boundary.
- **`STATE.json`:** baseline revision, CI and open pull requests (#253, #254, #255); migrations through 0130 on primary and 0131 allocated, not registered; #249, Brentwood #67 and Website Templates #7 merged; Brentwood main checks; ecosystem check result; WS-ECOSYSTEM-STABILIZATION, WS-CURRICULUM-MARKETPLACE and WS-CLASSROOM-CONNECT notes.
- **Classroom Connect work record:** the five operations are marked as HTTP-accepted, and open gaps 3 and 4 are restated.

## Verification

- Local disposable PostgreSQL 16 (the session cannot reach the PostgreSQL 18 package host), `BECOMUNA_DISPOSABLE=1`, the canonical migration runner and fixtures:
  - Before the change, `instruction-delivery.test.ts` passed (2 of 2).
  - With the new assertions and without the fix, the connected learner's media download returned 404 `not_found`.
  - With the fix, the file passes (2 of 2).
- `npm run ecosystem:check` against Brentwood `37d6fb41`, Website Templates `2ccf1ac2` and SHCU `b3028c6d` fails only on the two SHCU findings.
- CI on PostgreSQL 18 (`verify` and `browser-regression`) is the acceptance check for this revision. It is recorded separately.

## Remaining work

- **Site device registration has no UI.** No canonical role is granted `manage_devices`; only the WS-03 integration fixture grants it. No API grants permissions to roles, so a registration screen would have no real user. Granting the permission to a standard role is a migration and needs an owner decision on the role.
- The connected learner's video download is not yet exercised in the browser regression.
- Deploying the API fix to production is a separate step.

## References

- [Classroom Connect work record](../../work/CLASSROOM-CONNECT.md)
- [Development state](../../STATE.json)
- `packages/database/schema/schema.sql`: `becomuna_auth.instruction_classroom_media`, `becomuna_auth.instruction_register_device`
- `apps/api/src/modules/instruction/service.ts`: `requireInstructionResourceWorkspace`
