import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

/** The session, its digest and the record the command is about. */
export type Scope = readonly [string, string, string];
export type Session = readonly [string, string];

export interface PublishIds {
  materialId: string;
  programId: string;
  programVersionId: string;
  offeringId: string;
  offeringVersionId: string;
  priceId: string;
}
interface SellerRow extends QueryResultRow {
  material_id: string;
  offering_version_id: string;
  title: string;
  file_name: string;
  amount: string | null;
  currency: string | null;
  sold: number;
  created_at: Date;
  withdrawn_at: Date | null;
}
interface CatalogRow extends QueryResultRow {
  material_id: string;
  title: string;
  description: string;
  seller_name: string;
  price_id: string;
  amount: string;
  currency: string;
  can_buy_for_self: boolean;
  owned: boolean;
  children: { personId: string; name: string }[];
}
interface OwnedRow extends QueryResultRow {
  entitlement_id: string;
  material_id: string;
  title: string;
  file_name: string;
  for_name: string | null;
  received_at: Date;
}
interface OrderRow extends QueryResultRow {
  order_id: string;
  line_id: string;
  offering_version_id: string;
  price_id: string;
  currency: string;
  unit_amount: string;
  quantity: number;
  state: string;
}
interface FileRow extends QueryResultRow {
  asset_id: string;
  organization_id: string;
  content_type: string;
  byte_size: number;
  sha256: string;
}
interface SaleRow extends QueryResultRow {
  order_id: string;
  title: string;
  first_downloaded_at: Date | null;
}

export function publish(
  sql: Sql,
  scope: Scope,
  ids: PublishIds,
  input: {
    operationId: string;
    assetId: string;
    title: string;
    description: string;
    fileName: string;
    amount: string;
    currency: string;
  },
) {
  return sql.query<{ material_id: string }>(
    `SELECT material_id FROM becomuna_auth.publish_material(
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      ...scope,
      input.operationId,
      ids.materialId,
      ids.programId,
      ids.programVersionId,
      ids.offeringId,
      ids.offeringVersionId,
      ids.priceId,
      input.assetId,
      input.title,
      input.description,
      input.fileName,
      input.amount,
      input.currency,
    ],
  );
}

export function withdraw(sql: Sql, scope: Scope, materialId: string) {
  return sql.query<{ material_id: string; withdrawn_at: Date }>(
    'SELECT material_id, withdrawn_at FROM becomuna_auth.withdraw_material($1,$2,$3,$4)',
    [...scope, materialId],
  );
}

export function forOrganization(
  sql: Sql,
  scope: Scope,
  limit: number,
  after: string | null,
) {
  return sql.query<SellerRow>(
    `SELECT material_id, offering_version_id, title, file_name, amount::text, currency,
       sold::integer, created_at, withdrawn_at
     FROM becomuna_auth.list_organization_materials($1,$2,$3,$4,$5)`,
    [...scope, limit, after],
  );
}

export function sales(sql: Sql, organizationId: string, limit: number) {
  return sql.query<SaleRow>(
    `SELECT order_id, title, first_downloaded_at
     FROM becomuna_auth.organization_material_sales($1,$2)`,
    [organizationId, limit],
  );
}

export function forSale(
  sql: Sql,
  session: Session,
  limit: number,
  after: string | null,
) {
  return sql.query<CatalogRow>(
    `SELECT material_id, title, description, seller_name, price_id, amount::text, currency,
       can_buy_for_self, owned, children
     FROM becomuna_auth.list_materials($1,$2,$3,$4)`,
    [...session, limit, after],
  );
}

export function purchase(
  sql: Sql,
  scope: Scope,
  input: {
    priceId: string;
    beneficiaryId: string | null;
    orderId: string;
    lineId: string;
    requestId: string;
  },
) {
  return sql.query<OrderRow>(
    `SELECT order_id, line_id, offering_version_id, price_id, currency, unit_amount::text, quantity, state
     FROM becomuna_auth.submit_material_purchase($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      ...scope,
      input.priceId,
      input.beneficiaryId,
      input.orderId,
      input.lineId,
      input.requestId,
    ],
  );
}

export function mine(
  sql: Sql,
  session: Session,
  limit: number,
  after: string | null,
) {
  return sql.query<OwnedRow>(
    `SELECT entitlement_id, material_id, title, file_name, for_name, received_at
     FROM becomuna_auth.list_my_materials($1,$2,$3,$4)`,
    [...session, limit, after],
  );
}

export function download(sql: Sql, scope: Scope) {
  return sql.query<FileRow>(
    `SELECT asset_id, organization_id, content_type, byte_size, sha256
     FROM becomuna_auth.download_material($1,$2,$3)`,
    [...scope],
  );
}
