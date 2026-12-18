# Primary migrations 0126–0128 and deploy diagnostics

Date: 2026-12-18. Product-owner directed, after a Render deploy of main `c57123a` timed out.

Status: **migrations applied to primary; the code change is on branch `claude/wizardly-carson-yaykuw`, not on main.**

## Context

- The deploy timed out after about 15 minutes of `503` from `/api/v1/health/ready`. Readiness requires every manifest migration in the ledger with matching checksums. Primary held 125 rows, and main expected `0126-notification-quiet-hours` and `0127-calendar-sources-and-feeds`. Migrations are not part of the deploy, so nothing applied them.
- With owner authorization, `0126` and `0127` were applied to primary, then `0128-session-security` after it merged. The evidence is in the [primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md).
- The owner's first password reset email after the deploy did not arrive. Primary shows the account is eligible and the recovery challenge was issued, and has no other record of the send: account email is submitted in the background after the response, and an outcome other than accepted produced only an unstructured process warning. An instance stopping during the deploy could drop an in-flight submission silently. The cause of that missing email is not confirmed.

## Meaningful changes

- **Account email survives shutdown.** `deliverCode` tracks each submission. The API's `onClose` hook waits up to 10 seconds for submissions still in flight (`settleAccountEmails`) before closing the database, and logs how many were left if it stops waiting.
- **Account email outcomes are logged.** Each submission logs its outcome (`accepted`, `rejected`, `unconfirmed` or `failed`) with the challenge id and purpose, through the API logger. The address and code are never logged.
- **Readiness names its cause in the log.** `Database.readiness` reports the pending manifest versions when the probe fails on the schema (an empty list means every migration is recorded and the runtime role or privileges fail the probe), and the SQLSTATE or network code when the database fails. The route logs this once per change of state, including recovery to ready. The public response is unchanged.

## Verification

- `apps/api/tests/account-email-and-readiness.test.ts` (7 tests): outcome logging without address or code, rejection and failure warnings, waiting and its limit, `app.close()` waiting for an in-flight email, the pending-version comparison, and once-per-change readiness logging with an unchanged public response.
- API unit suite: 343 passed, twice. API typecheck, ESLint and Prettier pass on the changed files. `docs:check` passes.
- Not run: the integration suite on disposable PostgreSQL and the browser regression job. The readiness ledger query runs only against a real database; it reads the same table the probe already reads as the app role.

## Remaining work

- Apply migrations before each deploy (a pre-deploy `npm run db:migrate` with a migration-only login on the direct host) so readiness cannot fail on pending migrations.
- Rotate the `becomuna_dev_owner` password; it passed through the session that applied these migrations.
- Confirm a reset email arrives and that the `AUTH_EMAIL_FROM` domain is verified with Resend. This was the first account email sent from production.
- The `0128` daily retention job still needs an operator-created `becomuna_activity_maintenance_runtime` login and a scheduler.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Build, release and deployment](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
- [Session security follow-ups](2026-12-18-session-security-follow-ups.md)
- [Notification quiet hours](2026-12-18-notification-quiet-hours.md)
