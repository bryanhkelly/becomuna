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
