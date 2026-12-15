# Classroom Connect slice 1: supervision roster recovery and workstream registration

Date: December 16, 2026 (Pacific). Base: main `6cbbe667` (verify 49771247167 green). Work: WS-CLASSROOM-CONNECT.

## Meaningful changes

- Registered WS-CLASSROOM-CONNECT (intake package, execution brief, work record with operation traceability matrix, STATE entry).
- Recovered PR #175 (open, conflicted, migration 0087 collided with main) onto current main: supervision block learner roster read (`listSupervisionBlockPresenceRoster`), roster-backed room check-in/out on the teaching dashboard, facilitator verification-window and attendance-revision readback panels. Renumbered the migration to `0092-instruction-supervision-block-roster` after 0091.
- Corrected a defect in the recovered SQL: the roster joined run-time `session_participants`, which exist only after the facilitator opens the run, so learners arriving before class were never listed. Eligibility is now the current active enrollment of the Class session sharing the block's calendar event.
- Corrected the recovered web component: `limit`/`cursor` were passed outside `params` and never sent; multi-page rosters were always reported incomplete; a retried check-in after a lost response minted a new identifier instead of replaying the same command.
- Corrected a stale `withPrincipal` reference to the current `withSessionPrincipal` read transaction.
- Extended HTTP acceptance: roster readback after check-out (`onSite=false`, no open presence) and an outsider receives no roster rows.

## Verification

Local, on PostgreSQL 16.15 (CI uses 18): typecheck, lint, format, Brentwood check/test, foundation check, `db:verify`, `db:apply`, `db:scenarios`, full migration chain through 0092, fresh/upgrade catalog equivalence, contracts and SDK current, and `instruction-delivery.test.ts` (2/2 pass; the recovered roster assertion failed before the SQL correction). Canonical CI on the integrated revision is recorded in the work record.

## Remaining work

- Primary `becomuna_v1` is through 0091; applying 0092 needs owner authorization.
- No Classroom Connect browser regression yet; supervision staffing, room handoff, authorized pickup and device registration lack UI consumers (see the work record).

## References

- `packages/database/schema/forward/0092-instruction-supervision-block-roster.sql`
- `apps/web/src/components/supervision-learner-presence.tsx`
- `apps/api/tests/integration/instruction-delivery.test.ts`
- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
