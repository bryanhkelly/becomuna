# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`97df8de0`](https://github.com/bryanhkelly/brentwood/commit/97df8de0d295327aba0c5c7155d505436b63ae76) |
| Verified run | None. This archive was packed locally from a clean commit on Brentwood main. `ciRunId` is null         |
| SHA-256      | `b3773242159eec1e6428bc4bef9630e1da574249cd1d2dae8052e111014779bb`                                     |
| Integrity    | `sha512-onrYNIoRGqSFzfcuaKeJmz1s13omgTnP8/pvEQWfpsqW/qBqpHHZWpC0yJjwRDGgq86mUKOSkKe05w+QsJ1C5g==`      |
| Node         | `v22.24.0`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a commit that is on Brentwood main. It adds the birth date and parent request steps and username sign-in to `AccountAccessPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
