# Readiness accepts release-first migrations

Date: 2026-12-22. Product owner directed: "fix the readiness check next".

## Meaningful changes

`GET /api/v1/health/ready` required every manifest migration in primary's ledger, while the register and AGENTS.md require the API to be released before a migration that changes how an existing command or read behaves. The release that registers such a migration could never become ready, so Render's deploy of main `036bfe2b` timed out on 503s until `0173-learner-journey-notifications` was applied ahead of its release ([primary 0173](2026-12-22-primary-0173.md)).

- A manifest entry may carry `"releaseFirst": true`. The API's catalog reads it.
- Readiness compares the ledger with the catalog in `migrationLedgerState`. A trailing run of release-first migrations that the ledger does not record at all is awaiting application and does not fail readiness. Anything else still fails it: an unrecorded migration before the trailing run, a release-first migration with a later migration recorded, an unflagged migration after it, and a recorded row whose checksums differ from the manifest.
- The privilege probe is unchanged; it no longer carries the migration comparison, which now runs on the ledger rows the probe already read for the log.
- A ready API with migrations awaiting application logs, once per change, `Readiness: ready; release-first migrations await application.` at warn level with their versions. The public response is unchanged.
- `0173-learner-journey-notifications` is marked release-first, as its register entry says. It is already applied, so readiness treats it like any other migration.
- AGENTS.md and API conventions say to mark such a migration, and the readiness route description in the contract and SDK says what readiness requires.

## Verification

- Unit tests cover the release-first cases above, the existing ledger comparison and the once-per-change log: `tsx --test tests/account-email-and-readiness.test.ts tests/health.test.ts`, 12 passed.
- `build:api`, `contracts:check`, `sdk:check`, `migrations:check` (173 migrations, wrappers, checksums and register agree), `docs:check` and `docs:test` passed locally. Full lint, typecheck and browser regression are left to CI on the verify branch.

## Remaining work

- Mark each future migration that must follow its API release `"releaseFirst": true` when it is registered; `migrations:check` does not compare the flag with the register's wording.
- An API that serves before its release-first migration must tolerate its absence; readiness does not check that.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [API conventions](../../../api/foundation/API-CONVENTIONS.md)
