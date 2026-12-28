# Approving room supervisors

Date: 2026-12-28 UTC. Product owner directed: "start on approving room supervisors", then "skip the full verify, checks and tests and merge and migrate". Base: main `4e7eebdf`.

Status: registered as `0235-room-supervisors`, applied to primary and released: production API revision `21c5dd3f` is ready and serves the room supervision route. `verify` and `browser-regression` both passed on it.

## Why

A room needs a primary and a backup supervisor who are each approved for it. Nothing in the product recorded that approval, no role on primary held `manage_supervision`, and nothing could issue the learner grant that checking a learner in required, so rooms and authorized pickup could not be used at a real site.

## Meaningful changes

- A person's record has Room supervision under Teaching. For each program they are placed in, a manager sees whether they are approved, until when and by whom, or what is missing, and can approve them or withdraw it.
- Approval needs a program placement, the Room facilitator role for the program or organization, and a current clearance verified by someone other than that person. Nobody approves themself, and a person known to be under 18 cannot be approved. It ends on the chosen date or with the clearance, whichever is first.
- Withdrawing it, or revoking the clearance, frees the rooms they have not checked in to. They keep a room they are on duty in until a backup takes over, and the manager is told so.
- A supervisor on duty receives and releases the learners on that room's roster without a separate grant for each learner.
- The backup can accept a handover without being a manager.
- `GET /api/v1/organizations/{organizationId}/people/{personId}/room-supervision`, `PUT …/operations/{operationId}/staff-assignments/{assignmentId}/room-supervision` and `POST …/room-supervision/withdrawal`.

## Verification

- `scenarios/room_supervisors.sql` passes on a disposable database migrated to 0235, under the restricted role: blockers, who may approve, unusable clearances, exact and changed repeats, handover by the backup, withdrawal on and off duty, revoked clearances, another organization and direct access.
- `room-supervisors.test.ts` passes over HTTP, creating its state through the API.
- `room-supervision.test.ts` covers the wording of each state.
- The first registration did not load as a fresh compiled schema, because the compiled model already creates the new column. Another session found it before anything was applied. The artifact now adds the column, constraints and index only where they are missing, and a database migrated from 0234 and one built from `schema.sql` have the same functions, constraints and indexes.
- All database scenarios, the migration equivalence check and the instruction delivery and safety roles integration tests pass.
- Not run locally, as the product owner directed: the full suites and the browser regression. No browser journey covers the new section yet, and the classroom browser fixture still inserts its approvals by SQL.

## Primary application

Applied to primary `becomuna_v1` at 2026-12-28 10:38:11 UTC as one guarded statement: the migration lock, a 234-row ledger ending at 0234 with its checksums, the artifact's SHA-256 (`5d9ea76800a3de492e4b4409c8a6866b526a093d99e1f5e438daebfdf7a54558`), then the artifact and its ledger row. The same statement was rehearsed on a disposable database at 0234. The product owner directed it: "merge and migrate 0235 once 0234 is live", then "fix the 0234 browser test failure, merge and migrate", then "can you do both?", taken as releasing 0234 and 0235 together. 0234 was on primary; its API release was still waiting on checks.

Read back: 235 rows; all 1,617 `becomuna_auth` functions equal to the rehearsed database; the manager role holds `manage_supervision`; `becomuna_app` can approve and cannot call the internal function.

## Limitations

- An organization whose only manager also supervises rooms needs a second manager to approve them.
- People are approved before a session starts: an approval given after it began does not cover it.
- Site leaders cannot approve.

## Remaining work

- Add a browser journey, and have the classroom fixture approve its supervisors through the product.

## References

- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
