# Session idle warning candidate

Date: 2026-12-17. Branch `claude/dazzling-mayer-slye76` (PR bryanhkelly/becomuna#244). Work record: [session activity management](2026-12-17-session-management-closeout.md).

## Meaningful changes

- Candidate SQL `becomuna_auth.current_session_idle_state(session, digest, record)` in `packages/database/schema/candidates/account-session-administration.sql`. It returns the last recorded activity, the managed-device idle limit and the idle deadline for the calling session. Both the limit and the deadline are null unless the session runs on a registered device whose policy sets an idle limit. With `record` it first calls `record_session_activity` with a one-second floor. A session that `session_status` denies gets no row, so the call cannot extend or revive it. Execute is granted to `becomuna_app` only.
- Candidate routes in `session-administration-routes.ts`: `GET /api/v1/auth/sessions/current/idle` (`getCurrentSessionIdleState`, read-only transaction) and `POST /api/v1/auth/sessions/current/activity` (`recordCurrentSessionActivity`). Both are no-store and still unregistered.
- Web `apps/web/src/lib/idle-warning.ts` adds `planIdleWarning` (pure) and `useIdleWarning`. The hook re-reads the deadline when the warning time arrives, counts down during the warning window, and hands the ended state to the session provider. It is not mounted yet.

## Verification

- API and web typecheck pass. ESLint passes on the changed files.
- The route test covers unauthenticated 401s for both routes.
- `apps/web/tests/idle-warning.test.ts`: 2 passing.

## Remaining work

No database integration run was done for the new function. The hook is not mounted. Activation needs a migration allocation (WS-00 #119), route registration, SDK generation and a Brentwood re-pin that includes #64.

## References

- [Session activity management](2026-12-17-session-management-closeout.md)
- [Sign-out-all and ended-session handling](2026-12-17-sign-out-all-and-ended-session-handling.md)
