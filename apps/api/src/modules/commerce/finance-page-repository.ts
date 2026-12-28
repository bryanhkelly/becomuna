import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';
import {
  projectionPage,
  type ProjectionPageQuery,
} from '../../foundation/projection-page.js';

/** Only fixed, module-owned SQL descriptors can select a projection. */
const projection = {
  materials: {
    routine: 'organization_material_sales_page',
    time: 'order_created_at',
    id: 'order_id',
    line: true,
  },
  tutoring: {
    routine: 'organization_tutoring_sales_page',
    time: 'order_created_at',
    id: 'order_id',
    line: true,
  },
  payments: {
    routine: 'organization_purchase_payments_page',
    time: 'settled_at',
    id: 'payment_id',
    line: true,
  },
  sellerTransfers: {
    routine: 'organization_seller_transfers_page',
    time: 'created_at',
    id: 'transfer_id',
    line: false,
  },
  supplierTransfers: {
    routine: 'organization_supplier_transfers_page',
    time: 'created_at',
    id: 'transfer_id',
    line: true,
  },
} as const;

const utcTime = (field: string) =>
  `to_char(${field} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

type CursorRow = {
  cursor_at?: string | null;
  cursor_id?: string;
  cursor_line_id?: string;
};

export function financePage<Row extends QueryResultRow, Item>(
  sql: Sql,
  query: ProjectionPageQuery,
  organizationId: string,
  name: keyof typeof projection,
  legacy: () => Promise<Row[]>,
  map: (row: Row) => Item,
) {
  const p = projection[name];
  const routine = `becomuna_auth.${p.routine}`;
  const signature = `${routine}(uuid,integer,timestamptz,uuid${p.line ? ',uuid' : ''})`;
  return projectionPage<Row & CursorRow, Item>(
    sql,
    query,
    `finance:${name}:${organizationId}`,
    p.line
      ? [name === 'payments' ? 'time' : 'requiredTime', 'id', 'id']
      : ['requiredTime', 'id'],
    signature,
    async (limit, after) =>
      (
        await sql.query<Row & CursorRow>(
          `SELECT f.*, ${utcTime(`f.${p.time}`)} AS cursor_at, f.${p.id} AS cursor_id
           FROM ${routine}($1,$2,$3,$4${p.line ? ',$5' : ''}) f
           ORDER BY f.${p.time} DESC, f.${p.id}${p.line ? ', f.cursor_line_id' : ''}`,
          [organizationId, limit, ...after],
        )
      ).rows,
    legacy,
    (row) => {
      if (!row.cursor_id || (p.line && !row.cursor_line_id)) {
        throw new Error('Finance projection returned an incomplete cursor.');
      }
      return p.line
        ? [row.cursor_at ?? null, row.cursor_id, row.cursor_line_id!]
        : [row.cursor_at ?? null, row.cursor_id];
    },
    map,
  );
}

type DisputeCursorRow = {
  cursor_closed?: boolean;
  cursor_due?: string | null;
  cursor_opened?: string | null;
  cursor_id?: string;
  cursor_line_id?: string;
};

export function disputePage<Row extends QueryResultRow, Item>(
  sql: Sql,
  query: ProjectionPageQuery,
  organizationId: string,
  legacy: () => Promise<Row[]>,
  map: (row: Row) => Item,
) {
  return projectionPage<Row & DisputeCursorRow, Item>(
    sql,
    query,
    `finance:disputes:${organizationId}`,
    ['boolean', 'time', 'requiredTime', 'id', 'id'],
    'becomuna_auth.organization_purchase_disputes_page(uuid,integer,boolean,timestamptz,timestamptz,uuid,uuid)',
    async (limit, after) =>
      (
        await sql.query<Row & DisputeCursorRow>(
          `SELECT f.*, (f.closed_at IS NOT NULL) AS cursor_closed,
                  ${utcTime('f.evidence_due_by')} AS cursor_due,
                  ${utcTime('f.opened_at')} AS cursor_opened, f.dispute_id AS cursor_id
           FROM becomuna_auth.organization_purchase_disputes_page($1,$2,$3,$4,$5,$6,$7) f
           ORDER BY (f.closed_at IS NULL) DESC, f.evidence_due_by NULLS LAST, f.opened_at DESC, f.dispute_id, f.cursor_line_id`,
          [organizationId, limit, ...after],
        )
      ).rows,
    legacy,
    (row) => {
      if (
        row.cursor_closed === undefined ||
        !row.cursor_opened ||
        !row.cursor_id ||
        !row.cursor_line_id
      ) {
        throw new Error('Dispute projection returned an incomplete cursor.');
      }
      return [
        row.cursor_closed,
        row.cursor_due ?? null,
        row.cursor_opened,
        row.cursor_id,
        row.cursor_line_id,
      ];
    },
    map,
  );
}
