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
