# WS-08 consumer contract

Commerce mutations use the generated TypeScript SDK and the authenticated HTTP
API. Purchase and fulfillment never enroll a learner; WS-02 remains the
enrollment owner.

- Purchases pin `offeringVersionId`, `priceId`, currency, unit amount, quantity,
  buyer/payer and beneficiary in canonical order and line rows.
- `submitPersonalPurchase`, `submitGuardianPurchase`, and
  `submitInstitutionalPurchase` replay by actor and idempotency key.
- `allocatePersonalPurchasePayment` and `reconcilePersonalPurchaseRefund`
  require seller-scoped `write_finance`; buyers cannot create financial effects.
- Fulfillment returns entitlement lineage. A persisted entitlement is a legal
  access grant, not an enrollment.
- Benefit quantities and all financial amounts are decimal strings in the SDK.
- Read projections conceal unauthorized resources as 404 and paginate with
  stable UUID cursors.

Provider payment, refund and payout records are controlled synthetic or
authorized sandbox evidence. WS-08 does not perform a real charge, refund or
payout.

## Phase 02 closure operations (`0016-phase02-closure`)

- Funding: `publishFundingOpportunity`, `submitFundingApplication`, `awardFundingApplication`, `submitFundingClaim`, `reconcileFundingDisbursement`. Award creates the benefit; claim and disbursement stay append-only and idempotent. A disbursement record is a synthetic ledger fact, not provider acceptance.
- Marketplace: `requestProfessionalService`, `matchProfessionalEngagement`, `completeProfessionalEngagement`. Completion records earnings; it neither schedules a session nor creates a task.
- Subscription and license: `cancelSubscription`, `issueContentLicense`. `issueSubscription` was removed with 0222: nothing bills a subscription. `listMyFunding` reads what is left of a learner's awards. Renewal and expiry processing are not part of this contract.
- Completion policy and outcome (`publishCompletionPolicy`, `getClassCompletion`, `listClassCompletionLearners`, `recordClassCompletion`, `reverseClassCompletion`) are owned with the learning/programs consumers and execute from the same migration.

## WS-09 operational source-fact handoff

The following is a schema-grounded inventory of authoritative operational facts, not a reporting API or a metric definition. Each row identity is the named table's primary key; the listed fields describe join keys, state, timestamps and correction lineage. Use the current canonical model, verified owner commands and authorized reporting contracts. Do not read protected tables directly from a browser or general-purpose reporting endpoint.

Each fact has a database `created_at` record timestamp; use the explicit effective, occurrence, submitted, issued or decided timestamp for its business time. Preserve UTC instants and site timezone for local dates. Resolve organization/operation/site/Class through the stated owner lineage and temporal associations, not by duplicating fact rows across every affiliation. Reporting freshness, as-of history, denominator rules, permitted dimensions and disclosure decisions belong to WS-09. Raw person/contact identifiers and sensitive payloads are restricted; use aggregate/authorized projections with applicable consent and reporting grants. No real provider delivery, verified contact time, credit or cash movement may be inferred from intent or client telemetry.

- `funding_awards`: Award commitment, not received cash; retain version and exact currency. Source fields: `id`, `program_id`, `program_version_id`, `recipient_id`, `application_id`, `amount`, `currency`, `state`, `valid_from`, `valid_to`.
- `funding_claims`: Claim against allocation and pinned budget; do not count claims as disbursements. Source fields: `id`, `allocation_id`, `award_id`, `deployment_id`, `budget_version_id`, `amount`, `currency`, `state`, `submitted_at`.
- `funding_disbursements`: Settlement grain. Exclude reversed effects according to canonical reconciliation and never infer provider receipt. Source fields: `id`, `award_id`, `claim_id`, `amount`, `currency`, `state`, `received_at`, `reconciled_by`, `reconciled_at`, `reconciliation_evidence_id`.
- `learner_benefit_entries`: Append-only reservation/consumption/reversal lineage; quantities are exact decimals, not money unless unit contract says so. Source fields: `id`, `benefit_id`, `enrollment_id`, `kind`, `quantity`, `request_key`, `occurred_at`, `predecessor_id`, `adjusted_by`, `adjustment_evidence_id`, `adjustment_direction`.
- `purchase_orders`: Purchase commitment, not payment or enrollment. Source fields: `id`, `buyer_person_id`, `buyer_organization_id`, `seller_organization_id`, `currency`, `state`, `created_at`.
- `purchase_order_lines`: Pinned offer, price, currency, quantity and beneficiary; separate buyer/payer. Source fields: `id`, `order_id`, `offering_version_id`, `price_id`, `quantity`, `unit_amount`, `currency`, `beneficiary_person_id`, `beneficiary_organization_id`, `state`.
- `purchase_fulfillments`: Actual fulfillment lineage; access grant is not a Class enrollment. Source fields: `id`, `line_id`, `entitlement_id`, `content_license_id`, `subscription_id`, `quantity`, `state`.
- `invoices`: Receivable lifecycle; balance comes from canonical allocations. Source fields: `id`, `issuer_id`, `payer_id`, `payer_person_id`, `currency`, `state`, `issued_at`.
- `payment_line_allocations`: Settled payment/refund allocation fact; no double counting payment totals and allocations. Source fields: `id`, `payment_id`, `refund_id`, `invoice_id`, `invoice_line_id`, `currency`, `amount`, `allocated_at`, `allocated_by`.
- `refunds`: Reversal linked to original payment; preserve financial lineage. Source fields: `id`, `payment_id`, `amount`, `state`, `occurred_at`.
- `professional_service_engagements`: Engagement request/delivery/evidence lineage; actual scheduling and settlement composition still require acceptance. Source fields: `id`, `service_id`, `operation_id`, `provider_person_id`, `class_staff_assignment_id`, `supervision_staff_id`, `learner_id`, `reservation_id`, `requested_by`, `state`, `evidence_id`, `request_id`.
- `professional_service_earnings`: Authorized earnings, not paid payout; reconcile via payable evidence and provider boundary. Source fields: `id`, `engagement_id`, `terms_id`, `quantity`, `amount`, `approved_by`, `payable_id`.
- `subscriptions`: Term and lifecycle, not a recurring payment count. Source fields: `id`, `payer_id`, `payer_person_id`, `price_id`, `state`, `starts_at`, `ends_at`.
- `content_licenses`: Pinned use right and temporal interval; not enrollment or delivery. Source fields: `id`, `course_version_id`, `licensee_id`, `valid_from`, `valid_to`, `status`.

Resolve sponsor, recipient, deployment, beneficiary, seller and payer separately. Preserve currency and exact amount/quantity, reversal lineage and approved actor. Do not add together currencies without an explicit metric policy or equate earnings with payouts. The composed marketplace scheduling/evidence/settlement path and provider acceptance remain open.

## Retained business scope and acceptance

The following domain requirements, stable capability references and original scenario IDs are retained from the former parallel directive. They define business scope, not an active assignment or a claim that every scenario has passed. Current source, contracts and authorized integration state govern implementation. Review discrepancies rather than silently dropping a requirement. Original directive: [historical source](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/workstreams/ws-08/DIRECTIVE.md).

| Coordination item                                       | Contract                                                                                                                                                                                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capability/gap references                               | CAP-012; G10, G11, G18; purchasing, benefits, funding, professional services                                                                                                                                                      |
| Dependencies                                            | WS-01 buyer/seller/finance scope, WS-02 offering/catalog and deployment, WS-06 task/evidence and WS-03 scheduling where applicable; free offerings not blocked by paid provider                                                   |
| Single-writer module/component ownership                | extend existing commerce module; funding/benefit/marketplace components with one financial ledger and scoped permission; exact money primitive and provider integration owner.                                                    |
| Existing operations/DB contracts to preserve or inspect | listInvoices, getInvoice, listOrganizationInvoices; my_invoices, my_entitlements, my_benefit_balance, invoice_balance; canonical purchase, allocation, refund, funding and benefit commands/invariants, inspect actual signature. |

## Owned business requirements

- Price/version and purchase line snapshot, personal/guardian/institutional buyer/payer/beneficiary/seller roles, purchase order, payment attempt/provider event, allocations, invoices issue/void/reissue, partial/full refund, receipt/reconciliation, entitlement/license/subscription/renew/cancel and fulfillment lineage. Exact decimal/currency. Paid/outstanding derived from allocations; allocated invoice cannot void until valid net reversal; void outstanding zero. Explicit finance permission, not affiliation. Preserve REF-06 and existing balance calculation.
- Sponsored learning/funding opportunity, program version, eligibility application, award/deployment/cost/budget/caps, reservations/claims, disbursement/reconciliation, benefit consume/release/reverse with predecessor lineage. Budget replacement must not reset cap. Claim approval is not payment. Distinct legal entitlement and actual enrollment; hand entitlement to WS-02.
- Professional provider qualification, service request, screen/match, availability/booking/engagement, deliverables/review, earnings/payout/reconcile, creator/publisher usage attribution and rights/commissions where retained. Use existing task/evidence and scheduling; approved engagement may staff Class or supervision through WS-03 but no unrelated learner access. Avoid separate marketplace ledger or fabricated payout policy.
- External providers only sandbox/approved synthetic testing; verify signatures, amounts, currency, beneficiary, merchant and event dedupe, out-of-order/replay as required, no real charge/payout without separate authorization. If credentials absent prove internal commands and mark external acceptance blocked.

### Retained inventory from the prior complete API directive

The following original requirements remain in scope subject to the ownership boundaries above; where they overlap another workstream, consume its public contract instead of rebuilding it. Treat actual retained legacy evidence and approved canonical model as the authority for specific policies.

**Original phase I**

- Catalog offerings/price versions, purchase order and lines, buyer/payer/beneficiary and seller scopes, individual/guardian/institutional purchase, quantity and fulfillment lineage, payment intent/attempt, provider events, allocations, invoices draft/issue/void, balance derived from allocations, partial/full refund, retry/reconciliation, obligations, receipts, subscriptions, content licenses, entitlements, cancellation and renewal under actual product terms. Void allocated invoices only after valid net allocation reversal; voided line outstanding balance is zero. No stored paid/overdue state if derived. Organization financial views require `read_finance` or other explicit scoped authority.
- Sponsored learning/funding: opportunity/program version, application, eligibility, award and deployment/cost scope, approved budget/caps, allocations, claim/expense evidence, reservations/consumption/release/reversal, benefit ledger, disbursement and reconciliation, reporting. Budget version replacement must not reset caps. A funding claim is not itself a payment. Maintain exact decimal/currency and predecessor lineage.
- Professional services: provider/profile/qualification, service request, screening/matching, engagement/availability, booking/assignment, delivery, deliverables, evidence/review, earnings/payout/reconciliation; curriculum publisher and creator usage/right/commission attribution where retained. A professional engagement may fill Class staff or supervision duty without granting unrelated learner data. Use existing work/task and entitlement models, no parallel marketplace financial ledger.
- Execute individual, parent-funded and institutional purchases; partial payment, refund and retry, pinned fulfillment and correct entitlement, subscription/license lifecycle where supported; sponsored benefit contention; funded claim and disbursement proof; professional engagement from approved request through completion/earnings. No real money movement in development. If provider credentials or payout policy are absent, implement internal authorized contracts and sandbox tests, clearly separate external acceptance. Do not ship a real charge/payout endpoint without provider signature, authorization and reconciliation evidence.

## Required executed SDK journeys

The following are minimum ordinary business journeys, not exhaustive endpoint lists. Use real synthetic roles and real persistence. Preserve previously verified references and map every missing retained verb to a test.

- **API-E2E-10 / WS08-01**: individual purchase, guardian-funded purchase for learner, institutional quantity order; pinned offer/price and actual fulfillment/entitlement, partial payment, allocation, refund/reversal and safe event retry. Verify invoice totals/outstanding exactly, void while allocated denied, after reversal valid void/reissue, duplicate event no double pay, buyer/finance view only. Preserve REF-06.

- **API-E2E-11 / WS08-02**: funding opportunity eligibility -> award -> scoped deployment/cost reservation -> claim -> explicit disbursement receipt/reconcile; benefit reserve/consume/release/reverse; concurrent cap and cost reservation one winner, budget version change no cap reset. Verify balances and lineage, reject unrelated site/learner and over-allocation. No real money.

- **API-E2E-12 / WS08-03**: qualified provider request, approved match, schedule/engage, delivery/evidence/review and earning; explicit sandbox payout/reconcile where approved, verify no unrelated learner access and no duplicate earning, deny unqualified provider. Coordinate actual staff assignment with WS-03.

- **WS08-04**: subscription/license renewal/cancellation and entitlement expiration, historical fulfillment remains pinned, no implicit learner enrollment. Provider webhook/test receipt signature and duplicate correlation; distinguish unapproved integration from internal accepted state.

## Downstream handoff and boundaries

Expose approved price/entitlement/benefit contract to WS-02/06, financial and funding evidence to WS-09, payment/booking notification intent to WS-07, qualified engagement assignment to WS-03. No reporting-specific ledger or direct enrollment. Preserve organization-finance scopes.
