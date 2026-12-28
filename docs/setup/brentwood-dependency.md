# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                                 |
| Source       | [`594c9138`](https://github.com/bryanhkelly/brentwood/commit/594c9138aa07854e2a345b3b007563ea130fa12c)                              |
| Verified run | None. This archive was packed locally from a clean commit on the Brentwood branch `claude/blissful-mayer-vfiuah`. `ciRunId` is null |
| SHA-256      | `218f7649ea14a7d648e356796261c59578c2e5a34a3ddf1cede14ac1c48b6a04`                                                                  |
| Integrity    | `sha512-Ipm1A6v1/xIjy+CUTl7u9cbNqgEcTXaQ0QSnnHPWpAlc1HXkSMrNUJ6/JdcC0HnRsYgeOK1ERO7FnvZ2bRirBg==`                                   |
| Node         | `v22.24.0`                                                                                                                          |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a Brentwood branch that is not yet on Brentwood main. It adds `MessagesPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
