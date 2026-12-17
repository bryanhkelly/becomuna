# Account security settings: signed-in sessions

Date: 2026-12-17. Branch `claude/dazzling-mayer-slye76` (PR bryanhkelly/becomuna#244). Work record: [session activity management](2026-12-17-session-management-closeout.md).

The owner chose to activate this on the branch ahead of migration allocation and Brentwood #64 merging.

## Meaningful changes

- **API.** `registerSessionAdministrationRoutes` is registered in `apps/api/src/app.ts`. The generated contract and SDK now include:
  - `GET /api/v1/auth/sessions`
  - `DELETE /api/v1/auth/sessions/{sessionId}`
  - `DELETE /api/v1/auth/sessions/others`
  - `GET /api/v1/auth/sessions/current/idle`
  - `POST /api/v1/auth/sessions/current/activity`

  Generated artifacts were produced by `contracts:generate` and `sdk:generate`; `sdk:check` reports them current.

- **Web.** `AccountSessionsPanel` (`apps/web/src/components/account-sessions-panel.tsx`):
  - Composes Brentwood `AccountSessionList`, reading through the shared query lifecycle and revoking through `useSdkMutation` with a list readback.
  - Shows confirmed outcomes ("Signed out of N other sessions.") and failures.
  - Supports loading more pages and signing out of this session.
  - Ordering lives in `apps/web/src/lib/account-sessions.ts`: current session first, then most recent activity.
  - The Sign-in & security section shows this session's facts above the panel.
- **Brentwood archive.** Local build of Brentwood `claude/dazzling-mayer-slye76` (#64), promoted with `scripts/promote-brentwood.mjs`. The previous pin came from an unpushed Brentwood revision (`b9a2d5c`) whose compatibility props about 60 screens use. Those props are recovered on #64 (`6f9fc873`) so the new build is a superset of the old one.

## Verification

- Web typecheck passes. ESLint passes on the changed files.
- `brentwood:check` and `brentwood:test` pass.
- Web unit suite passes, plus a new ordering test.

## Remaining work

- No browser or database run of the page.
- The candidate SQL is not in a migration. On a database without it, the routes answer 500.
- The archive must be rebuilt from Brentwood main after #64 merges.

## References

- [Session activity management](2026-12-17-session-management-closeout.md)
- [Sign-out-all and ended-session handling](2026-12-17-sign-out-all-and-ended-session-handling.md)
