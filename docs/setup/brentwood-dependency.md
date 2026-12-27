# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`6b5a95b1`](https://github.com/bryanhkelly/brentwood/commit/6b5a95b1a4280e798a9c397f08ce6056122b600d) |
| Verified run | None. This archive was packed locally from clean Brentwood main. `ciRunId` is null                     |
| SHA-256      | `36c72e7428aa3f431ee5fc4738c875d528e99cf07da1ddfec4ca1dbbb316609e`                                     |
| Integrity    | `sha512-VqIbRLyRpPlCkZHrzNo6tNEhvN+f+VIez3dQk0vQMYNgDN4t4TaBKHqZP19hlEjoQ0LGKA1ERTJaTvl9sNLKuA==`      |
| Node         | `v24.24.0`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of Brentwood main. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
