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
