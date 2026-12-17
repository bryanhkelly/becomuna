# Classroom Connect slice 2: room supervision on the facilitator console

Date: December 16, 2026 (Pacific). Base: main `7ae87531`. Work: WS-CLASSROOM-CONNECT.

## Meaningful changes

- Closed a lifecycle blocker: `require_session_staff` refuses to open a facilitated run unless the facilitator is the checked-in primary on a supervision block for the session's event, but no application surface could create a block or assign supervision staff, so a facilitated session could not be started through the product.
- Migration `0093-instruction-session-supervision-reads`: three read functions with the same rules the commands enforce. `instruction_session_supervision` (event, confirmed room, block, whether the actor manages supervision; session staff and supervision managers only), `instruction_supervision_block_staff` (placements with latest duty state; block staff, session staff on the event and managers), `instruction_supervision_staff_candidates` (current assignment and eligibility decision covering the event, excluding people already placed; managers only).
- API and generated SDK: `getSessionSupervision`, `listSupervisionBlockStaff`, `listSupervisionStaffCandidates`.
- Facilitator console `ClassroomSupervisionPanel`: establish supervision for the confirmed room, assign eligible staff by role, own duty check-in/out, take over as primary from a checked-in backup with a recorded reason (`acceptRoomHandoff`), and learner room presence for the on-duty primary. Sessions that are not facilitated and have no block show nothing beyond an optional manager action, so adult and online classes gain no supervision steps.
- Consolidated duty check-in/out into one `SupervisionDutyActions` component used by the teaching dashboard and the console.

## Verification

Local (PostgreSQL 16.15; CI uses 18): typecheck, lint, format, architecture, Brentwood check/test, foundation check, contracts and SDK current, `db:verify`, `db:apply`, `db:scenarios`, migration chain through 0093 with seed, fresh/upgrade catalog equivalence, web production build, unit tests (463 pass), and `instruction-delivery.test.ts` 2/2 with new assertions: room, block and manager flag readback; block staff with `check_in` duty and actor flag; the placed person excluded from candidates; outsider receives 404 for the session read and no rows for staff and candidates.

## Remaining work

- Browser regression for the supervision panel and a full facilitated run, set up through the application rather than SQL fixtures.
- Run controls do not pre-check the facilitated precondition; the server refusal is shown.
- Primary database remains through 0091; 0092 and 0093 need owner authorization.

## References

- `packages/database/schema/forward/0093-instruction-session-supervision-reads.sql`
- `apps/web/src/components/classroom-supervision-panel.tsx`
- `apps/web/src/components/supervision-duty-actions.tsx`
- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
