# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                 |
| Source       | [`8a90d9de`](https://github.com/bryanhkelly/brentwood/commit/8a90d9de7cf0d9af6f48d606b55c68c6a68d2de8)              |
| Verified run | None. This archive was packed locally from clean Brentwood branch `claude/adoring-turing-94cogz`. `ciRunId` is null |
| SHA-256      | `8c1333dcc5de145c859d76ce0d0c1e6673c752ee6a44e5ddb106154fca3fcb9d`                                                  |
| Integrity    | `sha512-xBfc4vMwg49oGATUgu+6JWBWgCGjbM0J9XdzymRtFrNMhUj3D1Knd4p4e6+SAd1Dvj8C0Rt+Ocz/JQCX0f9iLw==`                   |
| Node         | `v24.22.1`                                                                                                          |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of the school operations pages on top of Brentwood main. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
