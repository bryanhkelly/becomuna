# Curriculum purchase recovery activation and supplier settlement handoff

This is the bounded continuation of [WS-CURRICULUM-MARKETPLACE](../../../../docs/development/work/CURRICULUM-MARKETPLACE.md) and [issue #134](https://github.com/bryanhkelly/becomuna/issues/134). The temporary verification ref targets main; the purchase readback is registered as 0131; supplier settlement is not allocated.

## Purchase recovery promotion

Done: migration `0131-curriculum-purchase-readback` installs the read-only command; the list and detail routes are registered through the existing Commerce composition and are in the generated OpenAPI and SDK. The staging script, candidate file and rehearsal overlay are removed; the curriculum scenario and the WS06 HTTP journey run against the installed function. Primary application is separate.

## Supplier settlement and post-settlement recovery: proposed next scope

The installed `partner_payables` is the shared supplier liability, with pending, approved, paid and cancelled states. It has no outgoing provider reference, settlement timestamp or recovery lineage. The incoming `payment_provider_events` records buyer payments/refunds, not outgoing transfers. Funding disbursements are award/claim scoped and must not be repurposed as supplier payouts.

Retain the original paid amount, currency, negotiated basis points, source payment and agreement. Propose shared append-only outgoing settlement evidence keyed to the payable, provider/account/external transaction/event identity, payee and amount; recovery obligations and applied recovery evidence reference the same original settlement. An approved payable is not evidence of payout. No manual state flip, negative payable, deletion or unverified provider receipt may be presented as settlement. Separate seller-authorized review from verified external receipt ingestion; never trust a browser-supplied provider fact. Provider execution, authorization and reconciliation must be separately accepted before activation.

The recovery amount is the excess of original settled compensation over current verified earned compensation, reduced only by independently verified applied recovery or an explicitly authorized, audited noncash credit. For the existing single-payment case, a 100 USD purchase at 70% yields 70 USD compensation; a 40 USD refund leaves 42 USD earned and a 28 USD recovery obligation after a 70 USD settlement. A further 60 USD refund leaves zero earned and total 70 USD recoverable, less any prior recovery. Preserve original settlement and incoming allocation history; never turn the original invoice balance into a second collection request.

### Acceptance matrix for coordinator approval

| Case                                             | Required result                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Approved but unpaid                              | No settlement fact or paid status; existing reconcile path stays available           |
| Verified outgoing receipt                        | Exact payable, currency, payee, provider/account identity; one accepted settlement   |
| Duplicate external event or retry                | Same immutable effect; mismatched replay rejected                                    |
| Pending, failed or ambiguous transfer            | No paid status; reconcile evidence before retry                                      |
| Partial refund after paid                        | Original 70 remains paid; 28 recovery separately tracked                             |
| Full refund after paid                           | Original 70 remains paid; cumulative 70 recovery less previously applied recovery    |
| Recovery receipt replay/over-recovery            | No duplicate credit; cap at outstanding; retain audit lineage                        |
| Concurrent refund and settlement                 | Serialize with existing order/invoice/payment/payable locks, reevaluate eligibility  |
| Wrong seller, supplier, buyer, site or operation | Deny unauthorized mutation/read; no cross-tenant disclosure                          |
| Multiple currencies or split-payment rounding    | Do not aggregate or invent rounding policy; explicitly approve before implementation |

The new paid-state rollback regression is a guard against destructive corrections, not proof that outgoing transfers or recovery commands exist. The proposed ledger shape, rounding and recovery/credit policy require coordination before registering additional financial writers. No live provider execution or primary mutation is authorized by this handoff.
