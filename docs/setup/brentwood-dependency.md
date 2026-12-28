# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`d33499f3`](https://github.com/bryanhkelly/brentwood/commit/d33499f3669f8b3e2602a5f2691dd36eb74f58ba) |
| Verified run | None. This archive was packed locally from clean Brentwood main. `ciRunId` is null                     |
| SHA-256      | `b098cf588817b885f6b79fda96ef1908ba77e14aca21822134a2a71e1ef805b0`                                     |
| Integrity    | `sha512-edaGMfhuiU3Xp7zsjYsNcC9bTtk8Zl5/E4+PgX/tlJGX1x5x2Qbym6IqY5UCecud5gEsPBwqeYyOo5Lik8ffGA==`      |
| Node         | `v22.24.0`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of Brentwood main. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
