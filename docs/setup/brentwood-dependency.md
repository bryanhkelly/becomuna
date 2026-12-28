# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                                 |
| Source       | [`030a4afd`](https://github.com/bryanhkelly/brentwood/commit/030a4afd1350a963f24e7b45608f51cd29491e4a)                              |
| Verified run | None. This archive was packed locally from a clean commit on the Brentwood branch `claude/blissful-mayer-vfiuah`. `ciRunId` is null |
| SHA-256      | `57fac6046ac0302f01d6d9f4d76cd08502ff6e12cb6af6e276c7b782109d35a1`                                                                  |
| Integrity    | `sha512-uAB5RzOmyjNT6WnL1J8pnim/v4GESpB+xiQSu65Xe6PK+9ZSLB90cYshxvNChp0+6Soz6KnI2qie/kP7NMs6+A==`                                   |
| Node         | `v22.24.0`                                                                                                                          |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a Brentwood branch that is not yet on Brentwood main. It adds `MessagesPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
