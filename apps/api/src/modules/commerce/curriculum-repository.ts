import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

// Consumers of the registered SQL contract. No direct table reads.

export interface MarketplaceRow extends QueryResultRow {
  listing_id: string;
  course_id: string;
  course_version_id: string;
  title: string;
  revision: number;
  supplier_id: string;
  supplier_name: string;
  distributor_id: string;
  distributor_name: string;
  price_id: string;
  currency: string;
  unit_amount: string;
  license_valid_to: Date | null;
}

export interface AcquiredRow extends QueryResultRow {
  license_id: string;
  course_id: string;
  course_version_id: string;
  title: string;
  revision: number;
  supplier_id: string;
  supplier_name: string;
  order_id: string;
  listing_id: string;
  license_status: string;
  fulfillment_state: string;
  valid_from: Date | null;
  valid_to: Date | null;
  license_effective: boolean;
}

export interface ManagedRow extends QueryResultRow {
  listing_id: string;
  course_version_id: string;
  title: string;
  revision: number;
  supplier_id: string;
  distributor_id: string;
  price_id: string;
  currency: string;
  unit_amount: string;
  agreement_state: string;
  listing_state: string;
  withdrawn_at: Date | null;
}

export interface AgreementRow extends QueryResultRow {
  agreement_id: string;
  state: string;
}

export interface GrantRow extends QueryResultRow {
  grant_id: string;
  asset_id: string;
  grantee_id: string;
  valid_to: Date | null;
  revoked_at: Date | null;
}

export interface WithdrawalRow extends QueryResultRow {
  agreement_id: string;
  listing_state: string;
  withdrawn_at: Date | null;
}

export interface OrderRow extends QueryResultRow {
  order_id: string;
  line_id: string;
  course_version_id: string;
  price_id: string;
  currency: string;
  unit_amount: string;
  state: string;
}

export interface CurriculumPurchaseReadbackRow extends QueryResultRow {
  order_id: string;
  created_at: Date;
  buyer_organization_id: string;
  seller_organization_id: string;
  order_state: string;
  line_id: string;
  line_state: string;
  course_version_id: string;
  listing_id: string;
  title: string;
  supplier_id: string;
  offering_version_id: string;
  price_id: string;
  currency: string;
  unit_amount: string;
  listing_withdrawn_at: Date | null;
  obligation_id: string | null;
  obligation_state: string | null;
  invoice_id: string | null;
  invoice_line_id: string | null;
  invoice_state: string | null;
  invoice_line_state: string | null;
  gross_allocated: string | null;
  refunded: string | null;
  net_allocated: string | null;
  invoice_outstanding: string | null;
  fulfillment_id: string | null;
  fulfillment_state: string | null;
  license_id: string | null;
  license_status: string | null;
  valid_from: Date | null;
  valid_to: Date | null;
  license_effective: boolean;
  payment_ready: boolean;
}

export function readCurriculumPurchases(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    orderId: string | null,
    limit: number,
    after: string | null,
  ],
) {
  return sql.query<CurriculumPurchaseReadbackRow>(
    `SELECT order_id, created_at, buyer_organization_id, seller_organization_id, order_state, line_id, line_state, course_version_id, listing_id, title, supplier_id, offering_version_id, price_id, currency, unit_amount::text, listing_withdrawn_at, obligation_id, obligation_state, invoice_id, invoice_line_id, invoice_state, invoice_line_state, gross_allocated::text, refunded::text, net_allocated::text, invoice_outstanding::text, fulfillment_id, fulfillment_state, license_id, license_status, valid_from, valid_to, license_effective, payment_ready
     FROM becomuna_auth.read_curriculum_purchases($1, $2, $3, $4, $5, $6)`,
    values,
  );
}

export interface CurriculumPaymentRow extends QueryResultRow {
  payment_id: string;
  order_id: string;
  buyer_organization_id: string;
  seller_organization_id: string;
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

export function readCurriculumPurchasePayments(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    limit: number,
    after: string | null,
  ],
) {
  return sql.query<CurriculumPaymentRow>(
    `SELECT payment_id, order_id, buyer_organization_id, seller_organization_id, paid::text, currency, settled_at, refundable::text, refunds
     FROM becomuna_auth.read_curriculum_purchase_payments($1, $2, $3, $4, $5)`,
    values,
  );
}

export interface CurriculumRefundRow extends QueryResultRow {
  refund_id: string;
  payment_reference: string;
  amount: string;
  currency: string;
  minor_units: number;
  state: string;
}

export function requestCurriculumRefund(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    orderId: string,
    refundId: string,
    amount: string | null,
  ],
) {
  return sql.query<CurriculumRefundRow>(
    `SELECT refund_id, payment_reference, amount::text, currency, minor_units, state
     FROM becomuna_auth.request_curriculum_refund($1, $2, $3, $4, $5, $6)`,
    values,
  );
}

export interface FulfillmentRow extends QueryResultRow {
  order_id: string;
  line_id: string;
  license_id: string;
  fulfillment_id: string;
  course_version_id: string;
  state: string;
}

export function myMarketplaceAccess(sql: Sql, organizationId: string) {
  return sql.query<{
    can_browse: boolean;
    can_order: boolean;
    can_sell: boolean;
  }>(
    `SELECT can_browse, can_order, can_sell
     FROM becomuna_auth.my_marketplace_access($1)`,
    [organizationId],
  );
}

export function listCurriculumMarketplace(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    search: string | null,
    limit: number,
    after: string | null,
  ],
) {
  return sql.query<MarketplaceRow>(
    `SELECT listing_id, course_id, course_version_id, title, revision, supplier_id, supplier_name, distributor_id, distributor_name, price_id, currency, unit_amount::text, license_valid_to
     FROM becomuna_auth.list_curriculum_marketplace($1, $2, $3, $4, $5, $6)`,
    values,
  );
}

export function listAcquiredCurriculum(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    limit: number,
    after: string | null,
  ],
) {
  return sql.query<AcquiredRow>(
    `SELECT license_id, course_id, course_version_id, title, revision, supplier_id, supplier_name, order_id, listing_id, license_status, fulfillment_state, valid_from, valid_to, license_effective
     FROM becomuna_auth.list_acquired_curriculum($1, $2, $3, $4, $5)`,
    values,
  );
}

export function listManagedCurriculumListings(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    limit: number,
    after: string | null,
  ],
) {
  return sql.query<ManagedRow>(
    `SELECT listing_id, course_version_id, title, revision, supplier_id, distributor_id, price_id, currency, unit_amount::text, agreement_state, listing_state, withdrawn_at
     FROM becomuna_auth.list_managed_curriculum_listings($1, $2, $3, $4, $5)`,
    values,
  );
}

export function grantCurriculumDistributionRight(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    distributorId: string,
    assetId: string,
    grantId: string,
    validTo: string | null,
  ],
) {
  return sql.query<GrantRow>(
    `SELECT grant_id, asset_id, grantee_id, valid_to, revoked_at
     FROM becomuna_auth.grant_curriculum_distribution_right($1, $2, $3, $4, $5, $6, $7)`,
    values,
  );
}

export function revokeCurriculumDistributionRight(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    grantId: string,
  ],
) {
  return sql.query<GrantRow>(
    `SELECT grant_id, asset_id, grantee_id, valid_to, revoked_at
     FROM becomuna_auth.revoke_curriculum_distribution_right($1, $2, $3, $4)`,
    values,
  );
}

export function proposeCurriculumDistribution(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    distributorId: string,
    courseVersionId: string,
    offeringVersionId: string,
    priceId: string,
    agreementId: string,
    mandateValidTo: string | null,
    licenseValidTo: string | null,
    revenueShareAgreementId: string | null,
  ],
) {
  return sql.query<AgreementRow>(
    `SELECT agreement_id, state
     FROM becomuna_auth.propose_curriculum_distribution($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    values,
  );
}

export function acceptCurriculumDistribution(
  sql: Sql,
  values: readonly [sessionId: string, digest: string, agreementId: string],
) {
  return sql.query<AgreementRow>(
    `SELECT agreement_id, state
     FROM becomuna_auth.accept_curriculum_distribution($1, $2, $3)`,
    values,
  );
}

export function withdrawCurriculumListing(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    agreementId: string,
  ],
) {
  return sql.query<WithdrawalRow>(
    `SELECT agreement_id, listing_state, withdrawn_at
     FROM becomuna_auth.withdraw_curriculum_listing($1, $2, $3, $4)`,
    values,
  );
}

export function submitCurriculumPurchase(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    agreementId: string,
    priceId: string,
    orderId: string,
    lineId: string,
    requestId: string,
  ],
) {
  return sql.query<OrderRow>(
    `SELECT order_id, line_id, course_version_id, price_id, currency, unit_amount::text, state
     FROM becomuna_auth.submit_curriculum_purchase($1, $2, $3, $4, $5, $6, $7, $8)`,
    values,
  );
}

export function fulfillCurriculumPurchase(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    orderId: string,
    lineId: string,
    licenseId: string,
    fulfillmentId: string,
    requestId: string,
  ],
) {
  return sql.query<FulfillmentRow>(
    `SELECT order_id, line_id, license_id, fulfillment_id, course_version_id, state
     FROM becomuna_auth.fulfill_curriculum_purchase($1, $2, $3, $4, $5, $6, $7)`,
    values,
  );
}

export interface PriceRow extends QueryResultRow {
  price_id: string;
  offering_version_id: string;
  amount: string;
  currency: string;
  valid_from: Date;
  valid_to: Date | null;
}

export interface CommercialDecisionRow extends QueryResultRow {
  agreement_id: string;
  relationship_id: string;
  revision: number;
  supplier_share_bps: number;
  decision: string;
  valid_from: Date;
  valid_to: Date | null;
  decided_at: Date | null;
}

export interface CommercialShareRow extends CommercialDecisionRow {
  supplier_id: string;
  distributor_id: string;
  effective: boolean;
}

export function publishOfferingPrice(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    offeringVersionId: string,
    priceId: string,
    amount: string,
    currency: string,
    validFrom: string | null,
  ],
) {
  return sql.query<PriceRow>(
    `SELECT price_id, offering_version_id, amount::text, currency, valid_from, valid_to
     FROM becomuna_auth.publish_offering_price($1, $2, $3, $4, $5, $6, $7, $8)`,
    values,
  );
}

export function retireOfferingPrice(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    offeringVersionId: string,
    priceId: string,
    validTo: string | null,
  ],
) {
  return sql.query<PriceRow>(
    `SELECT price_id, offering_version_id, amount::text, currency, valid_from, valid_to
     FROM becomuna_auth.retire_offering_price($1, $2, $3, $4, $5, $6)`,
    values,
  );
}

export function listOfferingPrices(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    offeringVersionId: string,
    limit: number,
    after: string | null,
  ],
) {
  return sql.query<PriceRow>(
    `SELECT price_id, offering_version_id, amount::text, currency, valid_from, valid_to
     FROM becomuna_auth.list_offering_prices($1, $2, $3, $4, $5, $6)`,
    values,
  );
}

export function proposeCurriculumRevenueShare(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    relationshipId: string,
    agreementId: string,
    supplierShareBps: number,
    validTo: string | null,
  ],
) {
  return sql.query<CommercialDecisionRow>(
    `SELECT agreement_id, relationship_id, revision, supplier_share_bps, decision, valid_from, valid_to, decided_at
     FROM becomuna_auth.propose_curriculum_revenue_share($1, $2, $3, $4, $5, $6, $7)`,
    values,
  );
}

export function decideCurriculumRevenueShare(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    agreementId: string,
    decision: string,
  ],
) {
  return sql.query<CommercialDecisionRow>(
    `SELECT agreement_id, relationship_id, revision, supplier_share_bps, decision, valid_from, valid_to, decided_at
     FROM becomuna_auth.decide_curriculum_revenue_share($1, $2, $3, $4, $5)`,
    values,
  );
}

export function listCurriculumRevenueShares(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    limit: number,
    after: string | null,
  ],
) {
  return sql.query<CommercialShareRow>(
    `SELECT agreement_id, relationship_id, revision, supplier_id, distributor_id, supplier_share_bps, decision, valid_from, valid_to, decided_at, effective
     FROM becomuna_auth.list_curriculum_revenue_shares($1, $2, $3, $4, $5)`,
    values,
  );
}

export interface SupplierPayableRow extends QueryResultRow {
  payable_id: string;
  order_id: string;
  payment_id: string;
  agreement_id: string;
  supplier_id: string;
  distributor_id: string;
  course_version_id: string;
  title: string;
  currency: string;
  amount: string;
  state: string;
  net_collected: string;
  expected_amount: string;
  reconciliation_required: boolean;
}

export interface PayableAccrualRow extends QueryResultRow {
  payable_id: string;
  amount: string;
  state: string;
}

export interface PayableReviewRow extends PayableAccrualRow {
  review_id: string;
}

export function listCurriculumSupplierPayables(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    limit: number,
    after: string | null,
  ],
) {
  return sql.query<SupplierPayableRow>(
    `SELECT payable_id, order_id, payment_id, agreement_id, supplier_id, distributor_id, course_version_id, title, currency, amount::text, state, net_collected::text, expected_amount::text, reconciliation_required
     FROM becomuna_auth.list_curriculum_supplier_payables($1, $2, $3, $4, $5)`,
    values,
  );
}

export function accrueCurriculumSupplierPayable(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    orderId: string,
    paymentId: string,
    payableId: string,
  ],
) {
  return sql.query<PayableAccrualRow>(
    `SELECT payable_id, amount::text, state
     FROM becomuna_auth.accrue_curriculum_supplier_payable($1, $2, $3, $4, $5)`,
    values,
  );
}

export function reviewCurriculumSupplierPayable(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    orderId: string,
    paymentId: string,
    payableId: string,
    action: string,
    expectedAmount: string,
    requestId: string,
  ],
) {
  return sql.query<PayableReviewRow>(
    `SELECT payable_id, amount::text, state, review_id
     FROM becomuna_auth.review_curriculum_supplier_payable($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    values,
  );
}

export interface CurriculumCheckoutRow extends QueryResultRow {
  order_id: string;
  invoice_id: string;
  total: string;
  currency: string;
  minor_units: number;
}

export function startCurriculumCheckout(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    orderId: string,
  ],
) {
  return sql.query<CurriculumCheckoutRow>(
    `SELECT order_id, invoice_id, total::text, currency, minor_units
     FROM becomuna_auth.start_curriculum_checkout($1, $2, $3, $4)`,
    values,
  );
}
