# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`75f1c3df`](https://github.com/bryanhkelly/brentwood/commit/75f1c3df69e4d4d6167e8b39133538aa59a4d9dd) |
| Verified run | None. This archive was packed locally from clean Brentwood main. `ciRunId` is null                     |
| SHA-256      | `ebb69dac32f1ceaeb0b32598129cf907fa0bb8d0176b0f7bbb6aa40cc38c6ae5`                                     |
| Integrity    | `sha512-Y0V4e85jMyEcdeZnMnDZPvTYYQSIsu5CuAIl80YnJC1ooaK/JaKuEjVhwRrFw5Bfe6JqCMgGeE9SD/vHgvFTew==`      |
| Node         | `v24.24.0`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of Brentwood main, with the new-password checklist, popovers that stay hidden until placed, and chart labels measured at their drawn size. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. The product owner directed its adoption on main on 2026-12-27. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
