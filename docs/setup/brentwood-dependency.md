# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`6a02152f`](https://github.com/bryanhkelly/brentwood/commit/6a02152fadecc3d753633b6a764c05858ddff4ba) |
| Verified run | None. This archive was packed locally from a clean commit on Brentwood main. `ciRunId` is null         |
| SHA-256      | `39f5c00961671c698a033fe5730e2c2f3210934072256c41ffac00cf4620c674`                                     |
| Integrity    | `sha512-Y2LfNv2BgFTrE6fPViikJ/QthVUVFszU6mGsxTrnfNuivJpZUbRPifBPq9b24orauFfjy0583nJ4LtV8h5dCCg==`      |
| Node         | `v24.24.0`                                                                                             |

Every page composition ships from `@becomuna/brentwood/pages`, including the pages that were in the domain, analytics and product layers. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports page exports and their types from `/pages`.

This pin is a local pack of a commit on Brentwood main. Beyond the page move it carries plain-language page copy, record fields that choose by name instead of asking for a reference, the `formatDate` helpers, one status vocabulary and an icon for each destination. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Brentwood size budgets for the whole library and the domain layer remain open; analytics is within its budget.

## Verification evidence

`approved-baseline.json` must name the Brentwood CI run that verified the archive, and `promote-brentwood.mjs` asks GitHub that the run succeeded on the pinned revision. A pin without a run is refused unless it carries an `exception` with who allowed it, the date, the reason, and the archive's own `sha256` and `sourceRevision`, so an exception never covers a later archive. `npm run brentwood:check` prints an exception each time. The current pin has one: the product owner paused detailed checks on December 30 while work in flight was landed. Replace it with a pin from Brentwood's `integration-candidate` artifact, which its CI publishes only when its required checks pass, and remove the exception.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
