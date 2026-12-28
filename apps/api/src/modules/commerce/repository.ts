import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface InvoiceRow extends QueryResultRow {
  id: string;
  issuer_id: string;
  currency: string;
  state: string;
  issued_at: Date | null;
  total: string;
  allocated: string;
  outstanding: string;
}

export interface OrganizationInvoiceRow extends InvoiceRow {
  issuer_name: string;
  payer_organization_id: string | null;
  payer_name: string | null;
}

export interface InvoiceLineRow extends QueryResultRow {
  invoice_id: string;
  issuer_id: string;
  issuer_name: string;
  payer_person_id: string | null;
  payer_organization_id: string | null;
  currency: string;
  state: string;
  issued_at: Date | null;
  total: string;
  allocated: string;
  outstanding: string;
  line_id: string | null;
  description: string | null;
  line_amount: string | null;
  line_allocated: string | null;
  line_outstanding: string | null;
}

export function myInvoices(sql: Sql, limit: number, after: string | null) {
  return sql.query<InvoiceRow>(
    `SELECT invoice_id AS id, issuer_id, currency, state, issued_at,
            total::text, allocated::text, outstanding::text
     FROM becomuna_auth.my_invoices($1, $2)`,
    [limit, after],
  );
}

export function organizationInvoices(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<OrganizationInvoiceRow>(
    `SELECT invoice_id AS id, issuer_id, issuer_name, payer_organization_id, payer_name,
            currency, state, issued_at, total::text, allocated::text, outstanding::text
     FROM becomuna_auth.organization_invoices($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function invoiceDetail(sql: Sql, invoiceId: string) {
  return sql.query<InvoiceLineRow>(
    `SELECT invoice_id, issuer_id, issuer_name, payer_person_id, payer_organization_id,
            currency, state, issued_at, total::text, allocated::text, outstanding::text,
            line_id, description, line_amount::text, line_allocated::text, line_outstanding::text
     FROM becomuna_auth.invoice_detail($1)`,
    [invoiceId],
  );
}

export interface EntitlementRow extends QueryResultRow {
  entitlement_id: string;
  offering_version_id: string;
  title: string;
  state: string;
  valid_from: Date | null;
  valid_to: Date | null;
}

export interface BenefitBalanceRow extends QueryResultRow {
  benefit_id: string;
  unit: string;
  currency: string | null;
  authorized_quantity: string;
  remaining: string;
  valid_from: Date | null;
  valid_to: Date | null;
}

/** The database projection enforces actor ownership, not caller-supplied person IDs. */
export function myEntitlements(sql: Sql, limit: number, after: string | null) {
  return sql.query<EntitlementRow>(
    `SELECT entitlement_id, offering_version_id, title, state, valid_from, valid_to
     FROM becomuna_auth.my_entitlements($1, $2)`,
    [limit, after],
  );
}

/** Restricted to benefits owned by the authenticated actor. */
export function myBenefitBalance(sql: Sql, benefitId: string) {
  return sql.query<BenefitBalanceRow>(
    `SELECT benefit_id, unit, currency, authorized_quantity::text, remaining::text,
            valid_from, valid_to
     FROM becomuna_auth.my_benefit_balance($1)`,
    [benefitId],
  );
}

export interface PurchaseRow extends QueryResultRow {
  order_id: string;
  line_id: string;
  offering_version_id: string;
  price_id: string;
  currency: string;
  unit_amount: string;
  quantity: number;
  state: string;
}

export function submitPersonalPurchase(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    deploymentId: string;
    priceId: string;
    orderId: string;
    lineId: string;
    requestId: string;
  },
) {
  return sql.query<PurchaseRow>(
    `SELECT order_id, line_id, offering_version_id, price_id, currency,
            unit_amount::text, quantity, state
     FROM becomuna_auth.submit_personal_purchase($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.deploymentId,
      input.priceId,
      input.orderId,
      input.lineId,
      input.requestId,
    ],
  );
}

export function submitGuardianPurchase(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    deploymentId: string;
    priceId: string;
    beneficiaryId: string;
    orderId: string;
    lineId: string;
    requestId: string;
  },
) {
  return sql.query<PurchaseRow>(
    `SELECT order_id, line_id, offering_version_id, price_id, currency,
            unit_amount::text, quantity, state
     FROM becomuna_auth.submit_guardian_purchase($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      input.sessionId,
      input.digest,
      input.deploymentId,
      input.priceId,
      input.beneficiaryId,
      input.orderId,
      input.lineId,
      input.requestId,
    ],
  );
}

export function submitInstitutionalPurchase(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    deploymentId: string;
    priceId: string;
    quantity: number;
    orderId: string;
    lineId: string;
    requestId: string;
  },
) {
  return sql.query<PurchaseRow>(
    `SELECT order_id, line_id, offering_version_id, price_id, currency,
            unit_amount::text, quantity, state
     FROM becomuna_auth.submit_institutional_purchase(
       $1,$2,$3,$4,$5,$6,$7,$8,$9
     )`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.deploymentId,
      input.priceId,
      input.quantity,
      input.orderId,
      input.lineId,
      input.requestId,
    ],
  );
}

export interface FulfillmentRow extends QueryResultRow {
  order_id: string;
  line_id: string;
  entitlement_id: string;
  fulfillment_id: string;
  offering_version_id: string;
  state: string;
}

export function fulfillFreePersonalPurchase(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    orderId: string;
    entitlementId: string;
    fulfillmentId: string;
    requestId: string;
  },
) {
  return sql.query<FulfillmentRow>(
    `SELECT order_id, line_id, entitlement_id, fulfillment_id, offering_version_id, state
     FROM becomuna_auth.fulfill_free_personal_purchase($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.orderId,
      input.entitlementId,
      input.fulfillmentId,
      input.requestId,
    ],
  );
}

export interface PurchaseInvoiceRow extends QueryResultRow {
  order_id: string;
  invoice_id: string;
  invoice_line_id: string;
  obligation_id: string;
  currency: string;
  total: string;
  state: string;
}

export function invoicePersonalPurchase(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    orderId: string;
    invoiceId: string;
    invoiceLineId: string;
    obligationId: string;
  },
) {
  return sql.query<PurchaseInvoiceRow>(
    `SELECT order_id, invoice_id, invoice_line_id, obligation_id, currency,
            total::text, state
     FROM becomuna_auth.invoice_personal_purchase($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.orderId,
      input.invoiceId,
      input.invoiceLineId,
      input.obligationId,
    ],
  );
}

export interface AllocationRow extends QueryResultRow {
  allocation_id: string;
  invoice_line_id: string;
  amount: string;
  allocated: string;
  outstanding: string;
}

export function allocatePersonalPurchasePayment(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    orderId: string;
    paymentId: string;
    allocationId: string;
    requestId: string;
  },
) {
  return sql.query<AllocationRow>(
    `SELECT allocation_id, invoice_line_id, amount::text, allocated::text, outstanding::text
     FROM becomuna_auth.allocate_personal_purchase_payment($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.orderId,
      input.paymentId,
      input.allocationId,
      input.requestId,
    ],
  );
}

export function reconcilePersonalPurchaseRefund(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    orderId: string;
    refundId: string;
    allocationId: string;
    requestId: string;
  },
) {
  return sql.query<AllocationRow>(
    `SELECT allocation_id, invoice_line_id, amount::text, allocated::text, outstanding::text
     FROM becomuna_auth.reconcile_personal_purchase_refund($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.orderId,
      input.refundId,
      input.allocationId,
      input.requestId,
    ],
  );
}

export function fulfillPaidPersonalPurchase(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    orderId: string;
    entitlementId: string;
    fulfillmentId: string;
    requestId: string;
  },
) {
  return sql.query<FulfillmentRow>(
    `SELECT order_id, line_id, entitlement_id, fulfillment_id, offering_version_id, state
     FROM becomuna_auth.fulfill_paid_personal_purchase($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.orderId,
      input.entitlementId,
      input.fulfillmentId,
      input.requestId,
    ],
  );
}

export interface BenefitEntryRow extends QueryResultRow {
  entry_id: string;
  benefit_id: string;
  kind: string;
  quantity: string;
  remaining: string;
}

export function reserveOrReleaseLearnerBenefit(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    benefitId: string;
    enrollmentId: string;
    kind: 'reserve' | 'release';
    quantity: string;
    predecessorId: string | null;
    entryId: string;
    requestId: string;
  },
) {
  return sql.query<BenefitEntryRow>(
    `SELECT entry_id, benefit_id, kind, quantity::text, remaining::text
     FROM becomuna_auth.reserve_or_release_learner_benefit($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      input.sessionId,
      input.digest,
      input.benefitId,
      input.enrollmentId,
      input.kind,
      input.quantity,
      input.predecessorId,
      input.entryId,
      input.requestId,
    ],
  );
}

type Command = { sessionId: string; digest: string };

export interface FundingOpportunityRow extends QueryResultRow {
  opportunity_id: string;
  program_version_id: string;
  state: string;
}

export interface FundingApplicationRow extends QueryResultRow {
  application_id: string;
  opportunity_id: string;
  state: string;
}

export interface FundingAwardRow extends QueryResultRow {
  award_id: string;
  allocation_id: string;
  benefit_id: string;
  state: string;
}

export interface FundingClaimRow extends QueryResultRow {
  claim_id: string;
  allocation_id: string;
  state: string;
  amount: string;
}

export interface FundingDisbursementRow extends QueryResultRow {
  disbursement_id: string;
  claim_id: string;
  state: string;
  amount: string;
}

export interface ProfessionalRequestRow extends QueryResultRow {
  request_id: string;
  operation_id: string;
  state: string;
}

export interface ProfessionalEngagementRow extends QueryResultRow {
  engagement_id: string;
  request_id: string;
  state: string;
}

export interface ProfessionalCompletionRow extends QueryResultRow {
  engagement_id: string;
  earning_id: string;
  state: string;
  amount: string;
}

export interface SubscriptionRow extends QueryResultRow {
  subscription_id: string;
  state: string;
  ends_at: Date;
}

export interface ContentLicenseRow extends QueryResultRow {
  license_id: string;
  status: string;
  valid_to: Date | null;
}

export interface CompletionPolicyRow extends QueryResultRow {
  policy_id: string;
  code: string;
  revision: number;
  state: string;
}

export interface ClassCompletionRow extends QueryResultRow {
  outcome_id: string;
  class_enrollment_id: string;
  kind: string;
  policy_id: string;
}

export function publishFundingOpportunity(
  sql: Sql,
  input: Command & {
    sponsorId: string;
    programId: string;
    versionId: string;
    opportunityId: string;
    reference: string;
    title: string;
    amount: string;
    currency: string;
  },
) {
  return sql.query<FundingOpportunityRow>(
    `SELECT opportunity_id, program_version_id, state
     FROM becomuna_auth.publish_funding_opportunity($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      input.sessionId,
      input.digest,
      input.sponsorId,
      input.programId,
      input.versionId,
      input.opportunityId,
      input.reference,
      input.title,
      input.amount,
      input.currency,
    ],
  );
}

export function submitFundingApplication(
  sql: Sql,
  input: Command & {
    opportunityId: string;
    applicationId: string;
    applicantId: string;
    amount: string;
    currency: string;
  },
) {
  return sql.query<FundingApplicationRow>(
    `SELECT application_id, opportunity_id, state
     FROM becomuna_auth.submit_funding_application($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.opportunityId,
      input.applicationId,
      input.applicantId,
      input.amount,
      input.currency,
    ],
  );
}

export function awardFundingApplication(
  sql: Sql,
  input: Command & {
    applicationId: string;
    awardId: string;
    allocationId: string;
    deploymentId: string;
    amount: string;
    benefitId: string;
    learnerId: string;
    quantity: string;
    unit: string;
  },
) {
  return sql.query<FundingAwardRow>(
    `SELECT award_id, allocation_id, benefit_id, state
     FROM becomuna_auth.award_funding_application($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      input.sessionId,
      input.digest,
      input.applicationId,
      input.awardId,
      input.allocationId,
      input.deploymentId,
      input.amount,
      input.benefitId,
      input.learnerId,
      input.quantity,
      input.unit,
    ],
  );
}

export function submitFundingClaim(
  sql: Sql,
  input: Command & {
    allocationId: string;
    claimId: string;
    amount: string;
    budgetId: string;
    requestId: string;
  },
) {
  return sql.query<FundingClaimRow>(
    `SELECT claim_id, allocation_id, state, amount::text
     FROM becomuna_auth.submit_funding_claim($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.allocationId,
      input.claimId,
      input.amount,
      input.budgetId,
      input.requestId,
    ],
  );
}

export function reconcileFundingDisbursement(
  sql: Sql,
  input: Command & {
    claimId: string;
    disbursementId: string;
    amount: string;
    reference: string;
  },
) {
  return sql.query<FundingDisbursementRow>(
    `SELECT disbursement_id, claim_id, state, amount::text
     FROM becomuna_auth.reconcile_funding_disbursement($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.claimId,
      input.disbursementId,
      input.amount,
      input.reference,
    ],
  );
}

export function requestProfessionalService(
  sql: Sql,
  input: Command & {
    requestId: string;
    operationId: string;
    deploymentId: string;
    learnerId: string;
    capabilityId: string;
    summary: string;
  },
) {
  return sql.query<ProfessionalRequestRow>(
    `SELECT request_id, operation_id, state
     FROM becomuna_auth.request_professional_service($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      input.sessionId,
      input.digest,
      input.requestId,
      input.operationId,
      input.deploymentId,
      input.learnerId,
      input.capabilityId,
      input.summary,
    ],
  );
}

export function matchProfessionalEngagement(
  sql: Sql,
  input: Command & {
    requestId: string;
    engagementId: string;
    offeringId: string;
    providerId: string;
    ownerId: string;
    termsId: string;
    rate: string;
    currency: string;
  },
) {
  return sql.query<ProfessionalEngagementRow>(
    `SELECT engagement_id, request_id, state
     FROM becomuna_auth.match_professional_engagement($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      input.sessionId,
      input.digest,
      input.requestId,
      input.engagementId,
      input.offeringId,
      input.providerId,
      input.ownerId,
      input.termsId,
      input.rate,
      input.currency,
    ],
  );
}

export function completeProfessionalEngagement(
  sql: Sql,
  input: Command & {
    engagementId: string;
    earningId: string;
    quantity: string;
    amount: string;
    evidenceId: string | null;
  },
) {
  return sql.query<ProfessionalCompletionRow>(
    `SELECT engagement_id, earning_id, state, amount::text
     FROM becomuna_auth.complete_professional_engagement($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.engagementId,
      input.earningId,
      input.quantity,
      input.amount,
      input.evidenceId,
    ],
  );
}

export function cancelSubscription(
  sql: Sql,
  input: Command & { subscriptionId: string },
) {
  return sql.query<SubscriptionRow>(
    `SELECT subscription_id, state, ends_at
     FROM becomuna_auth.cancel_subscription($1,$2,$3)`,
    [input.sessionId, input.digest, input.subscriptionId],
  );
}

export function issueContentLicense(
  sql: Sql,
  input: Command & {
    licenseId: string;
    courseVersionId: string;
    licenseeId: string;
    validFrom: Date;
    validTo: Date | null;
  },
) {
  return sql.query<ContentLicenseRow>(
    `SELECT license_id, status, valid_to
     FROM becomuna_auth.issue_content_license($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.licenseId,
      input.courseVersionId,
      input.licenseeId,
      input.validFrom,
      input.validTo,
    ],
  );
}

export function publishCompletionPolicy(
  sql: Sql,
  input: Command & {
    ownerId: string;
    policyId: string;
    code: string;
    revision: number;
    requiresCourse: boolean;
    requiresTime: boolean;
    minimumMinutes: number | null;
    rules: Record<string, unknown>;
  },
) {
  return sql.query<CompletionPolicyRow>(
    `SELECT policy_id, code, revision, state
     FROM becomuna_auth.publish_completion_policy($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      input.sessionId,
      input.digest,
      input.ownerId,
      input.policyId,
      input.code,
      input.revision,
      input.requiresCourse,
      input.requiresTime,
      input.minimumMinutes,
      JSON.stringify(input.rules),
    ],
  );
}

export type ClassCompletionAdoptionRow = {
  adoption_id: string;
  class_id: string;
  policy_id: string;
  valid_from: Date;
};

export function adoptClassCompletionPolicy(
  sql: Sql,
  input: Command & {
    adoptionId: string;
    classId: string;
    policyId: string;
    validFrom: Date | null;
  },
) {
  return sql.query<ClassCompletionAdoptionRow>(
    `SELECT adoption_id, class_id, policy_id, valid_from
     FROM becomuna_auth.adopt_class_completion_policy($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.adoptionId,
      input.classId,
      input.policyId,
      input.validFrom,
    ],
  );
}

export interface CompletionPolicyRuleRow extends QueryResultRow {
  policy_id: string;
  code: string;
  revision: number;
  requires_course_completion: boolean;
  minimum_verified_minutes: number | null;
  requires_final_grade: boolean;
}

export interface ClassCompletionSettingsRow extends QueryResultRow {
  authority: 'manage' | 'record';
  policy_id: string | null;
  code: string;
  revision: number;
  requires_course_completion: boolean;
  minimum_verified_minutes: number | null;
  requires_final_grade: boolean;
  has_final_checkpoint: boolean;
}

export function classCompletionSettings(sql: Sql, classId: string) {
  return sql.query<ClassCompletionSettingsRow>(
    `SELECT authority, policy_id, code, revision, requires_course_completion,
            minimum_verified_minutes, requires_final_grade, has_final_checkpoint
     FROM becomuna_auth.class_completion_settings($1)`,
    [classId],
  );
}

export function classCompletionPolicyOptions(sql: Sql, classId: string) {
  return sql.query<CompletionPolicyRuleRow>(
    `SELECT policy_id, code, revision, requires_course_completion,
            minimum_verified_minutes, requires_final_grade
     FROM becomuna_auth.class_completion_policy_options($1)`,
    [classId],
  );
}

export interface ClassCompletionLearnerRow extends QueryResultRow {
  class_enrollment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  state: string;
  activity_count: number | null;
  completed_activity_count: number | null;
  verified_minutes: string | null;
  final_grade_recorded: boolean | null;
  missing: string[] | null;
  outcome_id: string | null;
  completed_at: Date | null;
  award_active: boolean;
  reversed_at: Date | null;
  reversal_reason: string | null;
}

export function classCompletionLearners(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ClassCompletionLearnerRow>(
    `SELECT class_enrollment_id, person_id, given_name, family_name, state,
            activity_count, completed_activity_count, verified_minutes::text,
            final_grade_recorded, missing, outcome_id, completed_at,
            award_active, reversed_at, reversal_reason
     FROM becomuna_auth.class_completion_learners($1,$2,$3)`,
    [classId, limit, after],
  );
}

export function reverseClassCompletion(
  sql: Sql,
  input: Command & {
    classEnrollmentId: string;
    outcomeId: string;
    reversalId: string;
    reason: string;
  },
) {
  return sql.query<{
    reversal_id: string;
    class_enrollment_id: string;
    state: string;
  }>(
    `SELECT reversal_id, class_enrollment_id, state
     FROM becomuna_auth.reverse_class_completion($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.classEnrollmentId,
      input.outcomeId,
      input.reversalId,
      input.reason,
    ],
  );
}

export function recordClassCompletion(
  sql: Sql,
  input: Command & {
    classEnrollmentId: string;
    outcomeId: string;
    policyId: string;
    result: Record<string, unknown>;
  },
) {
  return sql.query<ClassCompletionRow>(
    `SELECT outcome_id, class_enrollment_id, kind, policy_id
     FROM becomuna_auth.record_class_completion($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.classEnrollmentId,
      input.outcomeId,
      input.policyId,
      JSON.stringify(input.result),
    ],
  );
}

export interface DeploymentPriceRow extends QueryResultRow {
  price_id: string;
  amount: string;
  currency: string;
  valid_to: Date | null;
}

export function deploymentPurchasePrices(sql: Sql, deploymentId: string) {
  return sql.query<DeploymentPriceRow>(
    `SELECT price_id, amount::text, currency, valid_to
     FROM becomuna_auth.deployment_purchase_prices($1)`,
    [deploymentId],
  );
}

export function deploymentHasOpenSeat(sql: Sql, deploymentId: string) {
  return sql.query<{ open: boolean }>(
    'SELECT becomuna_auth.deployment_has_open_seat($1) AS open',
    [deploymentId],
  );
}

export function purchaseOrderHasOpenSeat(sql: Sql, orderId: string) {
  return sql.query<{ open: boolean | null }>(
    'SELECT becomuna_auth.purchase_order_has_open_seat($1) AS open',
    [orderId],
  );
}

export function canManagePayouts(sql: Sql, organizationId: string) {
  return sql.query<{ allowed: boolean }>(
    'SELECT becomuna_auth.can_manage_payouts($1) AS allowed',
    [organizationId],
  );
}

export interface PayoutAccountRow extends QueryResultRow {
  account_id: string;
  external_id: string;
  state: string;
  payouts_enabled: boolean;
  fee_basis_points: number;
  updated_at: Date;
}

export function organizationPayoutAccount(
  sql: Sql,
  organizationId: string,
  scope: { provider: string; account: string },
) {
  return sql.query<PayoutAccountRow>(
    `SELECT account_id, external_id, state, payouts_enabled, fee_basis_points, updated_at
     FROM becomuna_auth.organization_payout_account($1,$2,$3)`,
    [organizationId, scope.provider, scope.account],
  );
}

export function recordSellerPayoutAccount(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    provider: string;
    account: string;
    reference: string;
    feeBasisPoints: number;
    accountId: string;
  },
) {
  return sql.query<{ account_id: string; external_id: string; state: string }>(
    `SELECT account_id, external_id, state
     FROM becomuna_auth.record_seller_payout_account($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.provider,
      input.account,
      input.reference,
      input.feeBasisPoints,
      input.accountId,
    ],
  );
}

export interface SellerTransferRow extends QueryResultRow {
  transfer_id: string;
  order_id: string;
  payment_reference: string;
  transfer_reference: string;
  gross: string;
  fee: string;
  net: string;
  reversed: string;
  currency: string;
  created_at: Date;
  supplier_share: string;
}

export function organizationSellerTransfers(
  sql: Sql,
  organizationId: string,
  limit: number,
) {
  return sql.query<SellerTransferRow>(
    `SELECT transfer_id, order_id, payment_reference, transfer_reference,
            gross::text, fee::text, net::text, reversed::text, currency, created_at,
            supplier_share::text
     FROM becomuna_auth.organization_seller_transfers($1,$2)`,
    [organizationId, limit],
  );
}

export interface SupplierTransferRow extends QueryResultRow {
  transfer_id: string;
  order_id: string;
  payable_id: string;
  distributor_id: string;
  course_version_id: string;
  title: string;
  transfer_reference: string;
  amount: string;
  reversed: string;
  currency: string;
  created_at: Date;
}

export function organizationSupplierTransfers(
  sql: Sql,
  organizationId: string,
  limit: number,
) {
  return sql.query<SupplierTransferRow>(
    `SELECT transfer_id, order_id, payable_id, distributor_id, course_version_id,
            title, transfer_reference, amount::text, reversed::text, currency, created_at
     FROM becomuna_auth.organization_supplier_transfers($1,$2)`,
    [organizationId, limit],
  );
}

export interface RefundRequestRow extends QueryResultRow {
  refund_id: string;
  payment_reference: string;
  amount: string;
  currency: string;
  minor_units: number;
  state: string;
  replayed: boolean;
}

export function requestPersonalPurchaseRefund(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    orderId: string;
    refundId: string;
    amount: string | null;
  },
) {
  return sql.query<RefundRequestRow>(
    `SELECT refund_id, payment_reference, amount::text, currency, minor_units, state, replayed
     FROM becomuna_auth.request_personal_purchase_refund($1,$2,$3,$4,$5::numeric)`,
    [
      input.sessionId,
      input.digest,
      input.orderId,
      input.refundId,
      input.amount,
    ],
  );
}

export function abandonPersonalPurchaseRefund(
  sql: Sql,
  input: { sessionId: string; digest: string; refundId: string },
) {
  return sql.query(
    'SELECT becomuna_auth.abandon_personal_purchase_refund($1,$2,$3)',
    [input.sessionId, input.digest, input.refundId],
  );
}

export interface PurchasePaymentRow extends QueryResultRow {
  order_id: string;
  invoice_id: string;
  buyer_person_id: string;
  line_state: string;
  payment_id: string;
  payment_reference: string;
  paid: string;
  currency: string;
  settled_at: Date | null;
  refundable: string;
  refunds: {
    refundId: string;
    amount: string;
    state: string;
    occurredAt: string;
    reconciled: string;
  }[];
}

export function organizationPurchasePayments(
  sql: Sql,
  organizationId: string,
  limit: number,
) {
  return sql.query<PurchasePaymentRow>(
    `SELECT order_id, invoice_id, buyer_person_id, line_state, payment_id,
            payment_reference, paid::text, currency, settled_at,
            refundable::text, refunds
     FROM becomuna_auth.organization_purchase_payments($1,$2)`,
    [organizationId, limit],
  );
}

export interface PurchaseDisputeRow extends QueryResultRow {
  dispute_id: string;
  order_id: string;
  payment_id: string;
  payment_reference: string;
  amount: string;
  currency: string;
  reason: string;
  state: string;
  evidence_due_by: Date | null;
  opened_at: Date;
  closed_at: Date | null;
  updated_at: Date;
}

export function organizationPurchaseDisputes(
  sql: Sql,
  organizationId: string,
  limit: number,
) {
  return sql.query<PurchaseDisputeRow>(
    `SELECT dispute_id, order_id, payment_id, payment_reference, amount::text,
            currency, reason, state, evidence_due_by, opened_at, closed_at,
            updated_at
     FROM becomuna_auth.organization_purchase_disputes($1,$2)`,
    [organizationId, limit],
  );
}

export function myFunding(
  sql: Sql,
  command: Command,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    benefit_id: string;
    learner_id: string;
    for_name: string | null;
    sponsor_name: string;
    program_name: string | null;
    unit: string;
    currency: string | null;
    quantity: string;
    remaining: string;
    valid_to: Date | null;
  }>(
    `SELECT benefit_id, learner_id, for_name, sponsor_name, program_name, unit, currency,
       quantity, remaining, valid_to
     FROM becomuna_auth.list_my_funding($1,$2,$3,$4)`,
    [command.sessionId, command.digest, limit, after],
  );
}
