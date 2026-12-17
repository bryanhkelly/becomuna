# Record session activity on authenticated requests

Date: 2026-12-17. Committed directly to main. Work record: [session activity management](../../work/SESSION-ACTIVITY-MANAGEMENT.md).

## Meaningful changes

- `apps/api/src/foundation/session-activity.ts` adds `recordSessionActivity`. It calls `becomuna_auth.record_session_activity` (migration 0101) in its own write transaction with a 60-second interval.
- The process-local throttle keeps one attempt per session per interval and is bounded at 10,000 tracked sessions. A failure is swallowed.
- `withPrincipal` in `apps/api/src/foundation/context.ts` awaits it once the request transaction finishes, whether the work succeeded or threw, whenever the credential resolved to an allowed session.
- Read-only requests stay read-only. Unresolved credentials record nothing.
- With this, "last active" in the account session inventory and the managed-device idle limit follow real authenticated use, not only learner study events.

## Verification

- API typecheck and ESLint pass.
- `apps/api/tests/session-activity.test.ts` covers throttling, a write transaction and the arguments, and that a failure never fails the caller.
- The full API unit suite passes (317).

## Remaining work

- No integration run against a database with 0101 applied. The existing `session-activity-recording` integration test covers the SQL function directly.
- On a database without 0101 the call fails quietly and is retried each minute per session.
- Mount the idle warning.

## References

- [Account session migration 0101](2026-12-17-account-session-migration-0101.md)
- [Session activity recording candidate](2026-12-17-session-activity-recording-candidate.md)
