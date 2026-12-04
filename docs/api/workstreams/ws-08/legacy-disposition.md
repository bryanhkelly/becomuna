# WS-08 legacy disposition

| Requirement                             | Disposition          | Current contract                                                 |
| --------------------------------------- | -------------------- | ---------------------------------------------------------------- |
| Individual commerce and invoice balance | preserve/reimplement | Purchase, issue, allocate, refund and fulfillment operations     |
| Guardian-funded purchase                | preserve             | Explicit `purchase` guardian authority and immutable beneficiary |
| Institutional quantity purchase         | preserve             | `write_finance` scoped organization purchase                     |
| Entitlement without enrollment          | preserve             | Entitlement issuance only; WS-02 owns enrollment                 |
| Benefit reserve/consume/release/reverse | consolidate          | Canonical append-only learner benefit ledger                     |
| Funding claim/disbursement              | defer with evidence  | Existing canonical tables; no approved command contract yet      |
| Professional engagement/earning         | defer with evidence  | Reuse WS-03/WS-06; no duplicate scheduling/evidence engine       |
| Subscription/license                    | defer with evidence  | Existing model retained; lifecycle policy missing                |

No legacy controller or alternate financial ledger is copied into this module.
