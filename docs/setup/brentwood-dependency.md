# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`0451320e`](https://github.com/bryanhkelly/brentwood/commit/0451320ef15a66d5155ffc973946d52147722122) |
| Verified run | [53287288796](https://github.com/bryanhkelly/brentwood/actions/runs/53287288796), attempt 1            |
| SHA-256      | `80ee07b0a11b0316e435b0af9ee79e16798b5a7bd40ad7e4cee166727905744b`                                     |
| Integrity    | `sha512-qmOQ628a97s8UyQIpPYTMznI+3PM7s9+x0lL7lRNqWEom4UZGuvg7Kv4Z6Fk4ZJVIC6si+JzHzIGx9+7kk0VnQ==`      |
| Node         | `v24.24.0`                                                                                             |

Every page composition ships from `@becomuna/brentwood/pages`, including the pages that were in the domain, analytics and product layers. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports page exports and their types from `/pages`.

The Brentwood run passed its type, unit, browser, installed-package and size checks on this revision, and the product owner approved its page images on December 31. The conversation controls for Ask came after that approval; the run compared them with the approved images and no view changed. The phone month calendar shows icons without titles and the event form says Create event; the owner approved the calendar from its phone picture on January 2, and the run accepted those recorded changes.

## Verification evidence

`approved-baseline.json` must name the Brentwood CI run that verified the archive, and `promote-brentwood.mjs` asks GitHub that the run succeeded on the pinned revision. A pin without a run is refused unless it carries an `exception` with who allowed it, the date, the reason, and the archive's own `sha256` and `sourceRevision`, so an exception never covers a later archive. `npm run brentwood:check` prints an exception each time. The current pin has none.

The `candidate` job prints the verified record, including the archive's SHA-256. GitHub's artifact storage could not be reached from the session that adopted this pin, so the archive was built again from the same commit with the same Node version, a clean `npm ci`, `PROVENANCE_REVISION` set to the commit and the checkout at `/home/runner/work/brentwood/brentwood`. Its SHA-256 is the one the run printed, so it is the same file. The path matters because the packaged catalog names it.

## Subsequent consumer acceptance

Application release acceptance still requires canonical `verify` and `browser-regression` on the Becomuna revision that adopts this archive.
