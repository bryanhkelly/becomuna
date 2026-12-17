# Sign out of all other sessions and ended-session handling

Owner-directed WS-SESSION-ACTIVITY-MANAGEMENT continuation on `claude/dazzling-mayer-slye76` after `5cbfdb2c`, base main `6bf4ae81`.

## Meaningful changes

- Staged `becomuna_auth.revoke_other_account_sessions` in the unallocated account session candidate. It requires an active self context, locks the account's sessions in id order (matching single-session revocation), re-checks the caller after locking, revokes every other unexpired session, writes one `auth_session.revoked` audit row per session with scope `all_other_sessions`, and relies on the canonical revocation trigger to close contexts and study intervals. A retry revokes nothing more.
- Added candidate route `DELETE /api/v1/auth/sessions/others` (`revokeAllOtherAccountSessions`, no-store, `{ revokedCount }`) through the identity repository and service boundaries. It remains unregistered with the other session administration routes until migration allocation.
- The web application now notices a session that ended on the server. Bearer SDK clients pass a new SDK `onResponse` observer; a 401 to a request carrying the current credential triggers one confirming `GET /api/v1/auth/sessions/current`, and only a confirmed 401 clears the page's credential, query cache and workspace selection and shows "Your session has ended. Sign in again to continue." on the sign-in page. Sign-in, code and preview-token 401s do not end a valid session; network failures are not treated as an ended session; concurrent reports share one confirmation; a confirmation for a credential that has since been replaced does nothing. Reaching the expiry time now shows the same message instead of signing out silently. This uses existing canonical endpoints and needs no migration.

## Verification

- On a local disposable PostgreSQL 16.15 cluster with canonical `schema.sql` and the candidate, under a restricted NOINHERIT login granted `becomuna_app`, the extended `account-session-administration.test.ts` passed: delegated sign-out-all denied (403), the count matches the account's other live sessions, other devices get 401, the caller and another account remain signed in, one scoped audit row per revoked session, contexts closed, and a retry returns `revokedCount: 0`. `session-activity-recording.test.ts` still passed.
- `session-administration-routes.test.ts` covers the new route rejecting a missing credential before database access.
- New `apps/web/tests/session-ended.test.ts` (6 tests) covers confirmation, deduplication, non-confirmation, network failure, credential mismatch and replacement, and a real SDK client observed through `onResponse` against a local HTTP server.
- Web unit suite (173 before this test file) passed; web and API typecheck and focused ESLint passed.

Canonical CI has not run on this revision. Main's own browser-regression was failing in the classroom session plan check at the time of writing.

## Remaining work

The API returns the same 401 for every ended-session cause, so the browser cannot yet say whether the session was revoked elsewhere, expired or reached an idle limit. No browser acceptance against the production build yet proves that revoking from one browser signs out the other; that belongs with the Settings sessions page. Sign-out-all, inventory, revocation and activity recording remain unregistered pending WS-00 allocation on [issue #119](https://github.com/bryanhkelly/becomuna/issues/119).

## References

- [Work specification](../../work/SESSION-ACTIVITY-MANAGEMENT.md)
- [Session activity recording candidate](2026-12-17-session-activity-recording-candidate.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)

## Session end reason

`resolvePrincipal` now attaches `x-becomuna-session-state` to the 401 it raises when the presented credential resolves to a session that `session_status` denies: `session_revoked` → `revoked`, `session_expired` → `expired`, `session_idle` → `idle`, anything else → `ended`. A credential that matches no session gets no header, so it reveals nothing about unknown tokens. `ApiError` carries optional response headers, both error paths send them, and CORS exposes the header. The browser's confirming read takes the reason from that header, and the provider shows a message for each reason; when the local expiry timer fires, the provider uses `expired`. Evidence: API and web typecheck, plus `apps/web/tests/session-ended.test.ts` (7 passing). No database integration run was done for the header. The OpenAPI error responses do not declare the header yet.
