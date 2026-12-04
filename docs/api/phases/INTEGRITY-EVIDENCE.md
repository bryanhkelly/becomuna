# Integrity closure evidence

Corrective pass after Phase 03. Existing tags are unchanged:

- `api-consolidated-v1.0` remains `32b8ba0`
- `api-functional-baseline-v1.0` remains `44751f9`

This pass adds forward migrations `0018-integrity-closure` and `0019-funding-index-alignment`. Migrations `0001`–`0017` were not edited. `0019` drops the partial funding index from `0018` so the compiled catalog matches the logical model. Duplicate settlement is still rejected inside `reconcile_funding_disbursement`.

## Corrections

| Concern                                          | Result                                                                                                                                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reserved-seat consent                            | `integrity-closure.test.ts` rejects a claim without consent, leaves the reservation `held`, binds the exact consent id on claim, and replays without a second enrollment                                                 |
| Transfer / expiry / revocation                   | Transfer reuses only a current, unexpired, granted consent for the same policy digest; expired consent is rejected. Revocation writes a successor `revoked` row and clears `is_current` on the predecessor               |
| Class completion                                 | `record_class_completion` requires a current class adoption of the published policy, evaluates verified-time and activity-completion flags, and records a superseding outcome so the prior completion stays historical   |
| Funding settlement                               | A second disbursement id against the same claim is rejected. Replaying the same disbursement id with a different payment reference is rejected. `0019` drops the unmodeled partial index; the function remains the guard |
| Campaign / CRM / survey                          | `communications-journeys.test.ts` HTTP/SDK coverage. Provider transport and WS-09 disclosure stay external                                                                                                               |
| Guides, standards, files                         | Still deferred. No teacher-guide, standards-blueprint, or PLAT-03 route exists; the requirement is retained in the WS-04 handoff                                                                                         |
| School qualification and launch-to-first-session | Community launch and a separate instructional-session suite exist. A single formal-school qualification journey that continues through the first instructional session is not in the committed suites and remains open   |
| Marketplace composition                          | Request, match, and completion remain HTTP-executed. A composed scheduling plus financial reconciliation journey is not added here                                                                                       |

## Verification

| Check                                 | Result                                                                                                          |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Disposable PostgreSQL                 | `integrity-closure.test.ts`, `phase02-closure.test.ts`, and `communications-journeys.test.ts` passed locally    |
| Isolated Neon `br-odd-paper-bezg6tnb` | Ledger includes `0018-integrity-closure` (`ce1017fcb80d…`) and `0019-funding-index-alignment` (`6d4df041957f…`) |
| Primary `becomuna_v1`                 | Not advanced. See [PRIMARY-MIGRATION-SEQUENCE.md](PRIMARY-MIGRATION-SEQUENCE.md)                                |
| Exact-head CI                         | [verify 47307449763](https://github.com/bryanhkelly/becomuna/actions/runs/47307449763) success on `325cbfb`     |

Corrective tag `api-integrity-closure-v1.0` points at the revision that records this run. `api-consolidated-v1.0` and `api-functional-baseline-v1.0` are not moved.
