# WS-COMMERCE: Payment evidence and educational commerce

## Outcome

Use the existing Commerce service, WS-08 SQL contracts and scoped SDK. Bind signed signals to trusted endpoint configuration. Reconcile provider objects before applying financial effects. Keep admission, entitlement and enrollment independent.

## Merchant of record

Becomuna is the merchant of record (owner decision, December 17). One platform provider account receives payments; seller organizations keep their invoice, allocation and fulfillment records. See [hosted checkout](../log/2026-12/2026-12-17-commerce-hosted-checkout.md).

## Acceptance

Follow the [assignment](../intake/commerce/README.md). Reconcile every consumer against the scoped API. Require persisted readback, denied access, retry and recovery evidence for applicable workflows. Keep synthetic and live evidence separate. See the [initial review](../log/2026-12/2026-12-16-commerce-recovery.md).

Connect trusted merchant resolution and durable transactional deduplication. Exercise retries, parallel delivery, cross-tenant denials and fulfillment recovery through the browser and restricted database role. No activation of deferred routes.

## Traceability

Baseline 2434e42d4b25cd4d2dafbc54e81f38ad5b9851a7. SQL names come from the Commerce repositories. Operation IDs identify the service and route in commerce or curriculum commerce. Both means the path and operation appear in OpenAPI and the generated SDK. Consumer roles describe intended use. End-to-end acceptance is open until real UI or worker calls and persistence are verified. Start with commerce-lifecycle.test.ts and curriculum-commerce-routes.test.ts. The two inactive reads await migration acceptance.

| SQL                                  | Operation                         | HTTP                                                                                                          | OpenAPI and SDK | Intended consumer    | Acceptance |
| ------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------- | -------------------- | ---------- |
| submit_personal_purchase             | submitPersonalPurchase            | POST /api/v1/purchases                                                                                        | Both            | Buyer                | Open       |
| submit_guardian_purchase             | submitGuardianPurchase            | POST /api/v1/guardian-purchases                                                                               | Both            | Guardian             | Open       |
| submit_institutional_purchase        | submitInstitutionalPurchase       | POST /api/v1/institutional-purchases                                                                          | Both            | Institution buyer    | Open       |
| fulfill_free_personal_purchase       | fulfillFreePersonalPurchase       | POST /api/v1/purchases/{orderId}/free-fulfillment                                                             | Both            | Fulfillment worker   | Open       |
| fulfill_paid_personal_purchase       | fulfillPaidPersonalPurchase       | POST /api/v1/purchases/{orderId}/paid-fulfillment                                                             | Both            | Fulfillment worker   | Open       |
| invoice_personal_purchase            | invoicePersonalPurchase           | POST /api/v1/purchases/{orderId}/invoice                                                                      | Both            | Finance              | Open       |
| allocate_personal_purchase_payment   | allocatePersonalPurchasePayment   | POST /api/v1/purchases/{orderId}/payment-allocations                                                          | Both            | Finance              | Open       |
| reconcile_personal_purchase_refund   | reconcilePersonalPurchaseRefund   | POST /api/v1/purchases/{orderId}/refund-allocations                                                           | Both            | Finance              | Open       |
| reserve_or_release_learner_benefit   | reserveOrReleaseLearnerBenefit    | POST /api/v1/benefits/{benefitId}/reservations                                                                | Both            | Learner              | Open       |
| my_entitlements                      | listMyEntitlements                | GET /api/v1/entitlements                                                                                      | Both            | Learner              | Open       |
| my_benefit_balance                   | getMyBenefitBalance               | GET /api/v1/benefits/{benefitId}/balance                                                                      | Both            | Learner              | Open       |
| my_invoices                          | listInvoices                      | GET /api/v1/invoices                                                                                          | Both            | Payer                | Open       |
| invoice_detail                       | getInvoice                        | GET /api/v1/invoices/{invoiceId}                                                                              | Both            | Payer                | Open       |
| organization_invoices                | listOrganizationInvoices          | GET /api/v1/organizations/{organizationId}/invoices                                                           | Both            | Organization finance | Open       |
| publish_funding_opportunity          | publishFundingOpportunity         | POST /api/v1/funding-opportunities                                                                            | Both            | Funder               | Open       |
| submit_funding_application           | submitFundingApplication          | POST /api/v1/funding-applications                                                                             | Both            | Applicant            | Open       |
| award_funding_application            | awardFundingApplication           | POST /api/v1/funding-applications/{applicationId}/award                                                       | Both            | Funder               | Open       |
| submit_funding_claim                 | submitFundingClaim                | POST /api/v1/funding-claims                                                                                   | Both            | Claimant             | Open       |
| reconcile_funding_disbursement       | reconcileFundingDisbursement      | POST /api/v1/funding-claims/{claimId}/disbursements                                                           | Both            | Finance              | Open       |
| request_professional_service         | requestProfessionalService        | POST /api/v1/professional-service-requests                                                                    | Both            | Customer             | Open       |
| match_professional_engagement        | matchProfessionalEngagement       | POST /api/v1/professional-service-requests/{requestId}/engagements                                            | Both            | Staff                | Open       |
| complete_professional_engagement     | completeProfessionalEngagement    | POST /api/v1/professional-engagements/{engagementId}/completion                                               | Both            | Staff                | Open       |
| issue_subscription                   | issueSubscription                 | POST /api/v1/subscriptions                                                                                    | Both            | Billing admin        | Open       |
| cancel_subscription                  | cancelSubscription                | POST /api/v1/subscriptions/{subscriptionId}/cancellation                                                      | Both            | Billing admin        | Open       |
| issue_content_license                | issueContentLicense               | POST /api/v1/content-licenses                                                                                 | Both            | Licensing admin      | Open       |
| publish_completion_policy            | publishCompletionPolicy           | POST /api/v1/completion-policies                                                                              | Both            | Academic admin       | Open       |
| adopt_class_completion_policy        | adoptClassCompletionPolicy        | POST /api/v1/classes/{classId}/completion-policy-adoptions                                                    | Both            | Academic admin       | Open       |
| record_class_completion              | recordClassCompletion             | POST /api/v1/class-enrollments/{classEnrollmentId}/completion                                                 | Both            | Instructor           | Open       |
| read_curriculum_purchases            | listCurriculumPurchases           | Inactive                                                                                                      | Neither         | Deferred             | Open       |
| read_curriculum_purchases            | getCurriculumPurchase             | Inactive                                                                                                      | Neither         | Deferred             | Open       |
| list_curriculum_marketplace          | listCurriculumMarketplace         | GET /api/v1/organizations/{organizationId}/curriculum-marketplace                                             | Both            | Institution buyer    | Open       |
| list_acquired_curriculum             | listAcquiredCurriculum            | GET /api/v1/organizations/{organizationId}/acquired-curriculum                                                | Both            | Institution buyer    | Open       |
| list_managed_curriculum_listings     | listManagedCurriculumListings     | GET /api/v1/organizations/{organizationId}/curriculum-listings                                                | Both            | Catalog admin        | Open       |
| grant_curriculum_distribution_right  | grantCurriculumDistributionRight  | POST /api/v1/organizations/{organizationId}/curriculum-distribution-rights                                    | Both            | Catalog admin        | Open       |
| revoke_curriculum_distribution_right | revokeCurriculumDistributionRight | POST /api/v1/organizations/{organizationId}/curriculum-distribution-rights/{grantId}/revocation               | Both            | Catalog admin        | Open       |
| propose_curriculum_distribution      | proposeCurriculumDistribution     | POST /api/v1/organizations/{organizationId}/curriculum-listings                                               | Both            | Catalog admin        | Open       |
| accept_curriculum_distribution       | acceptCurriculumDistribution      | POST /api/v1/organizations/{organizationId}/curriculum-listings/{agreementId}/acceptance                      | Both            | Catalog admin        | Open       |
| withdraw_curriculum_listing          | withdrawCurriculumListing         | POST /api/v1/organizations/{organizationId}/curriculum-listings/{agreementId}/withdrawal                      | Both            | Catalog admin        | Open       |
| submit_curriculum_purchase           | submitCurriculumPurchase          | POST /api/v1/organizations/{organizationId}/curriculum-purchases                                              | Both            | Institution buyer    | Open       |
| fulfill_curriculum_purchase          | fulfillCurriculumPurchase         | POST /api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/fulfillment                        | Both            | Fulfillment worker   | Open       |
| publish_offering_price               | publishOfferingPrice              | POST /api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices                      | Both            | Catalog admin        | Open       |
| retire_offering_price                | retireOfferingPrice               | POST /api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices/{priceId}/retirement | Both            | Catalog admin        | Open       |
| list_offering_prices                 | listOfferingPrices                | GET /api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices                       | Both            | Catalog admin        | Open       |
| propose_curriculum_revenue_share     | proposeCurriculumRevenueShare     | POST /api/v1/organizations/{organizationId}/curriculum-revenue-shares                                         | Both            | Finance              | Open       |
| decide_curriculum_revenue_share      | decideCurriculumRevenueShare      | POST /api/v1/organizations/{organizationId}/curriculum-revenue-shares/{agreementId}/decision                  | Both            | Finance              | Open       |
| list_curriculum_revenue_shares       | listCurriculumRevenueShares       | GET /api/v1/organizations/{organizationId}/curriculum-revenue-shares                                          | Both            | Finance              | Open       |
| list_curriculum_supplier_payables    | listCurriculumSupplierPayables    | GET /api/v1/organizations/{organizationId}/curriculum-supplier-payables                                       | Both            | Finance              | Open       |
| accrue_curriculum_supplier_payable   | accrueCurriculumSupplierPayable   | POST /api/v1/organizations/{organizationId}/curriculum-supplier-payables/accrual                              | Both            | Finance              | Open       |
| (worker) record_provider_payment     | receiveStripePaymentEvent         | POST /api/v1/providers/stripe/webhook                                                                         | Both            | Payment worker       | Open       |
| invoice_personal_purchase            | startPersonalPurchaseCheckout     | POST /api/v1/purchases/{orderId}/checkout                                                                     | Both            | Buyer                | Open       |
| review_curriculum_supplier_payable   | reviewCurriculumSupplierPayable   | POST /api/v1/organizations/{organizationId}/curriculum-supplier-payables/{payableId}/review                   | Both            | Finance              | Open       |

Provider transport is system-only. payment-provider.test.ts and payment-worker.test.ts cover evidence checks; commerce-hosted-checkout.test.ts covers the candidate 0098 worker path. No live provider, UI or primary migration is implied.
