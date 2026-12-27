# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                              |
| Source       | [`8549c217`](https://github.com/bryanhkelly/brentwood/commit/8549c2170e70c2736f06032063b09bacde53155d)                           |
| Verified run | None. This archive was packed locally from a clean Brentwood branch revision that is one commit ahead of main. `ciRunId` is null |
| SHA-256      | `794aa256ba2b735adca889c9e9a42717f8ecaa44b660f96e62b43d5702805b4d`                                                               |
| Integrity    | `sha512-4ku97b0IW6uPFyI6tDAoBuT+xAlcbF2AskpxKE0X0rfWCzL17OMcCG7kwah0fK5F3yRivzxvffjjo+7a5xrU3g==`                                |
| Node         | `v24.24.0`                                                                                                                       |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of the Brentwood branch `claude/enrollment-page-wording`, which must reach Brentwood main before this pin reaches Becomuna main. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
