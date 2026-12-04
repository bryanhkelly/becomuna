# WS-08 legacy disposition

| Requirement                             | Disposition            | Current contract                                                                                                                  |
| --------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Individual commerce and invoice balance | preserve/reimplement   | Purchase, issue, allocate, refund and fulfillment operations                                                                      |
| Guardian-funded purchase                | preserve               | Explicit `purchase` guardian authority and immutable beneficiary                                                                  |
| Institutional quantity purchase         | preserve               | `write_finance` scoped organization purchase                                                                                      |
| Entitlement without enrollment          | preserve               | Entitlement issuance only; WS-02 owns enrollment                                                                                  |
| Benefit reserve/consume/release/reverse | consolidate            | Canonical append-only learner benefit ledger                                                                                      |
| Funding claim/disbursement              | implemented (internal) | Opportunity, application, award, claim and disbursement operations in `0016-phase02-closure`; live payout remains external        |
| Professional engagement/earning         | implemented (internal) | Request, match and completion operations in `0016-phase02-closure`; no duplicate scheduling/evidence engine                       |
| Subscription/license                    | partly implemented     | Subscription issue/cancel and license issue in `0016-phase02-closure`; renewal, expiry and course-rights consumer remain deferred |

No legacy controller or alternate financial ledger is copied into this module.
