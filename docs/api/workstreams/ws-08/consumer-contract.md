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
- Subscription and license: `issueSubscription`, `cancelSubscription`, `issueContentLicense`. Renewal and expiry processing are not part of this contract.
- Completion policy and outcome (`publishCompletionPolicy`, `recordClassCompletion`) are owned with the learning/programs consumers and execute from the same migration.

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
