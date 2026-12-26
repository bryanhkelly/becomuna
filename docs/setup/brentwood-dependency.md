# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                  |
| Source       | [`8011be88`](https://github.com/bryanhkelly/brentwood/commit/8011be880f2882c8ba4814cc5aa5e0ec02c6f4a3)               |
| Verified run | None. This archive was packed locally from clean Brentwood branch `cursor/calendar-day-plus-72d4`. `ciRunId` is null |
| SHA-256      | `3f9b8895aec12b995cb8eb6f8dc51d160d5e75932b6ab26aca01f206e01c28eb`                                                   |
| Integrity    | `sha512-5kkVdIvxFYQ0fhSuHYKa/akURKNkjMKE8/XL6ZDB5pQkaLwmg0etw5oGN99HFSnpEqBXKT/LDSmkmXDUW/ZNTg==`                    |
| Node         | `v24.22.1`                                                                                                           |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of the calendar day-plus change. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
