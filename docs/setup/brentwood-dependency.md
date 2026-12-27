# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                     |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                             |
| Source       | [`53eca048`](https://github.com/bryanhkelly/brentwood/commit/53eca04866534495a8ab7cc6e996511f57667c39)          |
| Verified run | None. This archive was packed locally from clean Brentwood branch `claude/kind-gauss-p8oe8j`. `ciRunId` is null |
| SHA-256      | `1eec61dde71c07bf39147e9dd75efaf464b2de3bb20c8ee6ddf3d3d55ba1a566`                                              |
| Integrity    | `sha512-OG+iTv21ycUbUwv6RVXarylg9AOMruAxQ6O4ckBnwrEvKMLTLpm6xneksLQHhPNUSg8tqj3hrxupGDxgE18Y0Q==`               |
| Node         | `v22.24.0`                                                                                                      |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of the school operations pages on top of Brentwood main. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
