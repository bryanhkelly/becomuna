# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`fb235a0f`](https://github.com/bryanhkelly/brentwood/commit/fb235a0f5b751523364c2d5dd2a04adeaf7f042d) |
| Verified run | [53042384941](https://github.com/bryanhkelly/brentwood/actions/runs/53042384941), attempt 1            |
| SHA-256      | `2cb8a12d751ada77aac8f1579507fcc5453d09fb130de9d57f760cc4a5e49141`                                     |
| Integrity    | `sha512-KeVb3efwPYRhpXDSTTvzZrRMx+ffUhno6U3R1VoSj1FobJ/auukLt+/8k1jhZ8jc8TFUmucl7dW218gNAANmAA==`      |
| Node         | `v24.24.0`                                                                                             |

Every page composition ships from `@becomuna/brentwood/pages`, including the pages that were in the domain, analytics and product layers. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports page exports and their types from `/pages`.

The Brentwood run passed its type, unit, browser, installed-package and size checks on this revision, and the product owner approved its page images on December 31.

## Verification evidence

`approved-baseline.json` must name the Brentwood CI run that verified the archive, and `promote-brentwood.mjs` asks GitHub that the run succeeded on the pinned revision. A pin without a run is refused unless it carries an `exception` with who allowed it, the date, the reason, and the archive's own `sha256` and `sourceRevision`, so an exception never covers a later archive. `npm run brentwood:check` prints an exception each time. The current pin has none.

The `candidate` job prints the verified record, including the archive's SHA-256. GitHub's artifact storage could not be reached from the session that adopted this pin, so the archive was built again from the same commit with the same Node version, a clean `npm ci`, `PROVENANCE_REVISION` set to the commit and the checkout at `/home/runner/work/brentwood/brentwood`. Its SHA-256 is the one the run printed, so it is the same file. The path matters because the packaged catalog names it.

## Subsequent consumer acceptance

Application release acceptance still requires canonical `verify` and `browser-regression` on the Becomuna revision that adopts this archive.
