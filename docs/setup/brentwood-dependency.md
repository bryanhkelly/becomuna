# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`ca34154b`](https://github.com/bryanhkelly/brentwood/commit/ca34154b41d16e3ae044c61deb157c3664df963b) |
| Verified run | None. This archive was packed locally from a clean commit on Brentwood main. `ciRunId` is null         |
| SHA-256      | `2d70e9996bc63921c7e6868f79a596220fcb74ea4a31d9f378b7ec3f58c24d8e`                                     |
| Integrity    | `sha512-cmw5IH3R3anKrjcfJJvf0FSE0FYU94sGfeDTHVd1ql2aBjOTLGK1rjqlhbweYc1d3RkpJKhfnQ23y610z3SY/Q==`      |
| Node         | `v22.24.0`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a commit on Brentwood main. It carries snooze and mute in the notification feed, sharing and the name choice on `CredentialWalletPage`, and the award statement, end and signatory fields on `CredentialAdministrationPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
