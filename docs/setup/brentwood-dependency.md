# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`5c32c177`](https://github.com/bryanhkelly/brentwood/commit/5c32c1771ff5dce70f663c91fb09d7241be85355) |
| Verified run | None. This archive was packed locally from clean Brentwood `main`. `ciRunId` is null                   |
| SHA-256      | `d67a7edf75cadd6c4a879581b5ddf22aea713133bd9ef6eb1defbfc251815d5a`                                     |
| Integrity    | `sha512-zPoEZy3S3E57Z4APMMEXN8EU0J5Q3KbByhiBj4kPdIy4kR7KMmkuBcNCeJitluRFEwcjBaqUlBmbZ5wEAQvwuw==`      |
| Node         | `v24.24.0`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is an owner-directed local pack. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Brentwood size budgets for the whole library, domain and analytics remain open on that revision.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
