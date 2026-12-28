# Approving room supervisors

Date: 2026-12-28 UTC. Product owner directed: "start on approving room supervisors", then "skip the full verify, checks and tests and merge and migrate". Base: main `4e7eebdf`.

Status: registered as `0235-room-supervisors`. Not merged to main and not applied to primary: the product owner directed that it follow the 0234 release ("merge and migrate 0235 once 0234 is live").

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
- Not run, as the product owner directed: the full suites and the browser regression. No browser journey covers the new section yet, and the classroom browser fixture still inserts its approvals by SQL.

## Limitations

- An organization whose only manager also supervises rooms needs a second manager to approve them.
- People are approved before a session starts: an approval given after it began does not cover it.
- Site leaders cannot approve.

## Remaining work

- Apply `0235-room-supervisors` to primary, then merge and release.
- Add a browser journey, and have the classroom fixture approve its supervisors through the product.

## References

- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
