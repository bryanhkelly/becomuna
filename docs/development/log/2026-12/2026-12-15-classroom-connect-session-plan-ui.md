# Classroom Connect session plan UI and acceptance

Date: December 15, 2026 (Pacific). Revision: main through explicit plan API (0089) plus facilitator console wiring.

## Meaningful changes

- Facilitator session console: activity plan panel (sync from adoption, reorder, save), rehearsal gated on non-empty plan, run open blocked until planned.
- WS-03 HTTP integration: empty plan and rehearsal before sync, open rejected at 422, rehearsal and `setSessionActivityPlan` after sync.
- Reference communication scenario: minimal `session_activities` row so `openInstructionalSession` satisfies the 0089 plan gate.

## Verification

No exact-revision verification was recorded for this slice; main `verify` and `browser-regression` were red when it landed (see the ecosystem stabilization log).

## Remaining work

- Disposable-database CI for full instruction-delivery journey remains integration-owner gated.
- Browser regression for facilitator/display routes not added in this slice.

## References

- `apps/web/src/components/classroom-session-plan-panel.tsx`
- `apps/web/src/pages/facilitator-session-page.tsx`
- `apps/api/tests/integration/instruction-delivery.test.ts`
- `docs/application/APP-04-IMPLEMENTATION.md`, `docs/product/CLASSROOM-CONNECT.md`
