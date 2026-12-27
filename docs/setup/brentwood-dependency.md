# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                     |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                             |
| Source       | [`d570a394`](https://github.com/bryanhkelly/brentwood/commit/d570a3941da9645c8185f5dacad4b337c63e1881)          |
| Verified run | None. This archive was packed locally from clean Brentwood branch `claude/kind-gauss-p8oe8j`. `ciRunId` is null |
| SHA-256      | `7461aee48f085fb206d7ccab92c37eef33992453a2bc880fba9c812bdb286e0f`                                              |
| Integrity    | `sha512-PUjQJNzDXcOcoGHBwWYUE9o/iaU+OSp2k/vMhR+awuUVbRTU7CEXhhcY3g4pwqmeUaIaKbi++3oYVvMHPSlxqg==`               |
| Node         | `v22.24.0`                                                                                                      |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of the school operations pages on top of Brentwood main. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
