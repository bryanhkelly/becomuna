# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                  |
| Source       | [`c60a2853`](https://github.com/bryanhkelly/brentwood/commit/c60a2853795a1b05fb843c716bfd330c7940f11f)               |
| Verified run | None. This archive was packed locally from clean Brentwood branch `cursor/calendar-day-plus-72d4`. `ciRunId` is null |
| SHA-256      | `b75c9820b9fe01d88f418cee455f06d3d8de455dfb8a8f01fb618249053f85c1`                                                   |
| Integrity    | `sha512-raWRa2ZtXZ9/x/BYuGDL6K/W1A/To5TGoMMkCn3X7UyYogLLFHmpi5/T+98ixcRC489x2U99J2c+EfMnuOi0KA==`                    |
| Node         | `v24.22.1`                                                                                                           |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of the calendar day-plus change. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
