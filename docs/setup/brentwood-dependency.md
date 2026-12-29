# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                                 |
| Source       | [`8378f8ec`](https://github.com/bryanhkelly/brentwood/commit/8378f8eca5a1b7f9a52fdbd8263a0752cb0e7f21)                              |
| Verified run | None. This archive was packed locally from a clean commit on the Brentwood branch `claude/blissful-mayer-vfiuah`. `ciRunId` is null |
| SHA-256      | `0d04668c8fd841d16a9dc3997e6d85718236bf2bfe5d38c76c393626145d0ca2`                                                                  |
| Integrity    | `sha512-Z4FduTIlTERCCBKxIAmDEuKwMJWsgQX0W0u5TJMnnnecl1hjYQXYbpvcAKQjVClptQTyP6prz1rvstz4N1Z/qA==`                                   |
| Node         | `v22.24.0`                                                                                                                          |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a commit that is on Brentwood main. It adds `MessagesPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
