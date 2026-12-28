# Sign-in limits, password storage and losing a database connection

Date: 2026-12-28. Issues #93 (items 2, 5 and 7) and #94.

## Meaningful changes

- **A lost database connection no longer stops the API.** When the database dropped a connection between two statements, the error had no handler and ended the whole process. That request now gets `503 unavailable` and the rest carry on.
- **Transactions left waiting end after 60 seconds.** Set per transaction with `SET LOCAL`, so it needs no role change and is safe behind a pooler.
- **Sign-in limits no longer lock out a school.** Five attempts in 15 minutes applied to each network address, which everyone at a school shares. A password now allows 5 for one email from one address, 30 for one email from anywhere and 50 for one address. A stranger can no longer lock a person out from a single address. Emailed codes stay at 5 for each email, with 50 for an address.
- **New and changed passwords use scrypt with five passes** (16 MiB, OWASP's setting) instead of one. Earlier passwords still work, and checking them takes as long as a current one.
- `/health/ready` reports the optional external sign-in provider separately, as `external_identity`. It never affects readiness.
- PDF renders wait their turn, up to four at a time in the queue, instead of refusing the second.
- The API logs a request summary every five minutes, and `npm run db:ledger` compares a database with the manifest.

## Verification

- The crash was reproduced first by ending a connection mid-transaction. The same step is now part of `reference-workflows`, along with the next request succeeding.
- One password check takes about 150 ms, up from 44 ms, at the same memory; 16 at once take about 1.1 s in total on four cores.
- Tests cover the shared limits, a neighbor on the same network, earlier password settings, the PDF queue, the summary holding no addresses, and every signed-in operation refusing a caller without a session.
- The API unit suite and all 49 integration files passed.

## Remaining work

- Stored passwords move to the new setting only when changed. Upgrading them at sign-in needs a database function, planned as the next free migration after 0239.
- An API version from before this change cannot check a password set after it. Rolling back would need those people to reset theirs.
- #94: alert delivery and a rehearsed restore need the hosting accounts.

## References

- [Build and release](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
