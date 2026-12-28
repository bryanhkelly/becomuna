# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                                 |
| Source       | [`4f9339a1`](https://github.com/bryanhkelly/brentwood/commit/4f9339a180500e7df8f72eaaeb60da48bc334d03)                              |
| Verified run | None. This archive was packed locally from a clean commit on the Brentwood branch `claude/blissful-mayer-vfiuah`. `ciRunId` is null |
| SHA-256      | `f6683774bb699a6df26eaabbe1892bd7de4a493a9d9fc9ccea224db21332f228`                                                                  |
| Integrity    | `sha512-7p9OdOLlf4oG7WfDpXLXHU5f65jPfuUlU3KivEg7+qV/YhaGc+oE4FJxl2+u0kDKBnNaSiZnJGLvUx3DA9eo3w==`                                   |
| Node         | `v22.24.0`                                                                                                                          |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a Brentwood branch that is not yet on Brentwood main. It adds `MessagesPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
