# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`76e98164`](https://github.com/bryanhkelly/brentwood/commit/76e981648c8b133bcc685e4965204c743eba9851) |
| Verified run | None. This archive was packed locally from a clean commit on Brentwood main. `ciRunId` is null         |
| SHA-256      | `d95f3206a5774e4f332238395ba804150f2142df627b4ba819885fbd0e412591`                                     |
| Integrity    | `sha512-ObZqNxKSc/d+bqoiLsN1n8BwXwvxVfKl+hP9+9ccUuZMZvyX8AcfMyVGMUPql4drvKS3HELBaaT3Ku/mYH/u3g==`      |
| Node         | `v22.24.0`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a commit that is on Brentwood main. It adds the birth date and parent request steps and username sign-in to `AccountAccessPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
