# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                                 |
| ------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                         |
| Source       | [`7d6a2655`](https://github.com/bryanhkelly/brentwood/commit/7d6a26559fbcaa16c6f50da836de7746c581b586)                      |
| Verified run | None. This archive was packed locally from clean Brentwood branch `cursor/calendar-recommendations-72d4`. `ciRunId` is null |
| SHA-256      | `74662a3c93b482583f8bc42183f6b03dca735c50c56776e315c7930a14ee3164`                                                          |
| Integrity    | `sha512-FDRig1FJmn9RONSjRY1SDMu8TDKo8Lrd9LLYSz36Fm0f7Hi7Y3g/4W57GUYPuQ4WVPrahPkpWQKCp7bPtqTs4Q==`                           |
| Node         | `v24.22.1`                                                                                                                  |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of the calendar recommendation presentation, including the month-day plus. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
