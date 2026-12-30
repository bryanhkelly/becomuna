# Brentwood dependency evidence

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`. The application gate checks the package manifest, lock, artifact, provenance and catalog against each other.

| Evidence     | Current pin                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Package      | `@becomuna/brentwood@1.0.0-alpha.1`                                                                    |
| Source       | [`50f73295`](https://github.com/bryanhkelly/brentwood/commit/50f7329567802311f893e3b9b639709f90c79b67) |
| Verified run | None. Packed locally from a clean commit on a Brentwood branch, not main. `ciRunId` is null            |
| SHA-256      | `e9a837572785c9fa0b8da2917fb2bdb043a0feac5d0cd2911a19f4922140757e`                                     |
| Integrity    | `sha512-QQqubO7bfN7+gB1XX91G7yIPO/HAoFHknFPu/oEJlMqdMMR7FpkTYtFgdOeBvZk8tx1JeLjNJ0rf62312X0j8Q==`      |
| Node         | `v24.22.1`                                                                                             |

Pattern-layer page compositions ship from `@becomuna/brentwood/pages`. The package root re-exports `@becomuna/brentwood/core`, `@becomuna/brentwood/patterns`, `@becomuna/brentwood/domain` and `@becomuna/brentwood/analytics`. Becomuna imports those page exports and their types from `/pages`.

This pin is a local pack of a commit on the Brentwood branch `claude/great-albattani-082n0m`, one commit ahead of Brentwood main. That commit must reach Brentwood main before this pin does. It adds sharing and the name choice to `CredentialWalletPage`, and the award statement, end and signatory fields to `CredentialAdministrationPage`. It is not a Brentwood CI integration-candidate artifact, and it is not whole-system locked. Promoting it to main stays with the integration coordinator. Brentwood size budgets for the whole library, domain and analytics remain open.

## Subsequent consumer acceptance

Canonical `verify` and `browser-regression` have not run on the Becomuna revision that adopts this archive. Application release acceptance still requires those checks and review of the resulting evidence.
