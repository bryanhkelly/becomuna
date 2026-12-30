# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`781600dc`](https://github.com/bryanhkelly/brentwood/commit/781600dcf8bf548d7206c4cc5b8c1b400ea3283c) |
| Verified run | None. This archive was packed locally from a clean commit on Brentwood main. `ciRunId` is null         |
| SHA-256      | `ad749689a2e9365a2a272cd9fd028af45acc81f768220dfc59edc6efbf9423a4`                                     |
| Integrity    | `sha512-IATjaH8gOZLvF8WAs6Iq2AlUeCU1v+2jdLpdA6Cd0Lmz9gW6YKBB+guchepFTIKVar2O2MGHzxgl09dj5G3nzA==`      |
| Node         | `v22.24.0`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a commit that is on Brentwood main. It adds the birth date and parent request steps and username sign-in to `AccountAccessPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
