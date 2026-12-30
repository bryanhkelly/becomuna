# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`5e1d6b31`](https://github.com/bryanhkelly/brentwood/commit/5e1d6b31cce116176253633816e575c3ad2ed4b2) |
| Verified run | None. This archive was packed locally from a clean commit on Brentwood main. `ciRunId` is null         |
| SHA-256      | `1d914cb1868abc0ec0ef954ae1ff16b58b57d295903fca11cb994c4f55d4630f`                                     |
| Integrity    | `sha512-QCICXaKzKFY1+4d+IpUb9NfHgyItRXeahKDFE5OUAAflExyBi3ajJ3z3kvp2zXjbNEcL4cHYb0Mf95f4vrw1aA==`      |
| Node         | `v22.24.0`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a commit that is on Brentwood main. It adds the birth date and parent request steps and username sign-in to `AccountAccessPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
