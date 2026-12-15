# Curriculum purchase recovery activation and supplier settlement handoff

This is the bounded continuation of [WS-CURRICULUM-MARKETPLACE](../../../../docs/development/work/CURRICULUM-MARKETPLACE.md) and [issue #134](https://github.com/bryanhkelly/becomuna/issues/134). The temporary verification ref targets main; neither this document nor the rehearsal allocates a canonical migration.

## Purchase recovery promotion

The read-only command has no logical-model delta. The existing Commerce service/repository and candidate list/detail routes use an organization-wide financial principal and the existing paging contract (1–99 records, plus one lookahead). Do not expose the candidate until the coordinator allocates a migration.

1. Run `python packages/database/schema/closure/stage_curriculum_purchase_readback.py /tmp/becomuna-readback-rehearsal --verify` against explicitly approved isolated loopback PostgreSQL with `BECOMUNA_DISPOSABLE=1` and `BECOMUNA_ADMIN_URL`. The staging script writes only to its new destination and exercises the compiled, fresh and upgraded catalogs with the installed function. Do not promote its temporary number.
2. After WS-00 allocation, use the exact approved current predecessor and model checksum, copy the accepted function into the allocated forward artifact, generate the wrapper/manifest with the frozen predecessor and duplicate-execution guards, and compile the schema using the canonical compiler.
3. Replace the candidate-only database and HTTP test installations with installed-migration acceptance. Retain the restricted lifecycle, exact grant, paid-state guard, actual authenticated buyer/distributor readback and pagination assertions. Register the two routes through the existing Commerce composition, remove candidate-only wiring, generate OpenAPI and SDK with the repository scripts, then use the generated SDK in the HTTP journey.
4. Run both canonical CI jobs on the same integrated revision, obtain independent acceptance and coordinated merge. Primary application and deployed Brentwood/Becomuna consumer acceptance are separate.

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
