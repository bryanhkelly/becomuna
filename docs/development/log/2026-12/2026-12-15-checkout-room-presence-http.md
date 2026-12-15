# CAP-008 checkOutRoomPresence HTTP acceptance

Revision: pending push on branch `cursor/checkout-presence-http-2dfb`.

## Meaningful changes

- Added disposable-database integration coverage for `checkOutRoomPresence` (`POST /api/v1/supervision-blocks/{blockId}/presence/check-out`), including departed readback, idempotent replay, persisted `departed_at`, and outsider denial.
- Updated umbrella CAP-008 scenario evidence and gap note in `docs/capabilities/registry.csv`.

## Verification

- `BECOMUNA_DISPOSABLE=1` with local PostgreSQL admin URL: `node --test apps/api/tests/integration/instruction-delivery.test.ts` (see PR CI for canonical same-head jobs).

## Remaining work

- WS-ATTENDANCE browser acceptance for facilitated runs and advance-notice/site/personal mutation flows remains open per `work/ATTENDANCE.md`.
- Authorized pickup checkout continues to be asserted separately from direct room check-out.

## References

- `apps/api/tests/integration/instruction-delivery.test.ts`
- `docs/capabilities/registry.csv` CAP-008
