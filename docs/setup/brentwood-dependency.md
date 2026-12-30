# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`d4d7a8d4`](https://github.com/bryanhkelly/brentwood/commit/d4d7a8d48da5420a0b6738d15175df4c1d51926b) |
| Verified run | [52857234443](https://github.com/bryanhkelly/brentwood/actions/runs/52857234443), attempt 1            |
| SHA-256      | `e26437c2c7d97457815c7ad87077343a32db2c9b5c67d8edc364105db943286f`                                     |
| Integrity    | `sha512-oLhj8U9kS8Mq2lzJaEE3zQvPVmtSHQd2471VDtXd3mVKiH++hWoZhAYUmcUEgg0UCtrqR0WQQ6chAJW+8Ku9Sw==`      |
| Node         | `v24.24.0`                                                                                             |

Every page composition ships from `@becomuna/brentwood/pages`, including the pages that were in the domain, analytics and product layers. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports page exports and their types from `/pages`.

The Brentwood run passed its type, unit, browser, installed-package and size checks on this revision, and the product owner approved its page images on December 30.

## Verification evidence

`approved-baseline.json` must name the Brentwood CI run that verified the archive, and `promote-brentwood.mjs` asks GitHub that the run succeeded on the pinned revision. A pin without a run is refused unless it carries an `exception` with who allowed it, the date, the reason, and the archive's own `sha256` and `sourceRevision`, so an exception never covers a later archive. `npm run brentwood:check` prints an exception each time. The current pin has none.

The `candidate` job prints the verified record, including the archive's SHA-256. GitHub's artifact storage could not be reached from the session that adopted this pin, so the archive was built again from the same commit with the same Node version, a clean `npm ci`, `PROVENANCE_REVISION` set to the commit and the checkout at `/home/runner/work/brentwood/brentwood`. Its SHA-256 is the one the run printed, so it is the same file. The path matters because the packaged catalog names it.

## Subsequent consumer acceptance

Application release acceptance still requires canonical `verify` and `browser-regression` on the Becomuna revision that adopts this archive.
