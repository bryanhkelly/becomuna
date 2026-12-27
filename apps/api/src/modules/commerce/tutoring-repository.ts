import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';
import type { PublishIds, Scope, Session } from './material-repository.js';

interface SellerRow extends QueryResultRow {
  package_id: string;
  title: string;
  session_count: number;
  session_minutes: number;
  amount: string | null;
  currency: string | null;
  sold: number;
  created_at: Date;
  withdrawn_at: Date | null;
}
interface CatalogRow extends QueryResultRow {
  package_id: string;
  title: string;
  description: string;
  seller_name: string;
  session_count: number;
  session_minutes: number;
  price_id: string;
  amount: string;
  currency: string;
  can_buy_for_self: boolean;
  children: { personId: string; name: string }[];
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
interface OwnedRow extends QueryResultRow {
  learner_id: string;
  entitlement_id: string;
  title: string;
  for_name: string | null;
  session_count: number;
  session_minutes: number;
  held: number;
  planned: number;
  tutor_name: string | null;
  next_starts_at: Date | null;
}
interface ArrangeRow extends QueryResultRow {
  entitlement_id: string;
  title: string;
  learner_name: string;
  session_count: number;
  session_minutes: number;
  bought_at: Date;
  currency: string;
  tutor_id: string | null;
  tutor_name: string | null;
  sessions: {
    sessionId: string;
    startsAt: string;
    endsAt: string;
    state: string;
  }[];
}
interface TutorSessionRow extends QueryResultRow {
  session_id: string;
  event_id: string;
  title: string;
  learner_name: string;
  starts_at: Date;
  ends_at: Date;
  state: string;
}
interface SaleRow extends QueryResultRow {
  order_id: string;
  title: string;
  session_count: number;
  held: number;
}

export function publish(
  sql: Sql,
  scope: Scope,
  ids: PublishIds,
  input: {
    operationId: string;
    title: string;
    description: string;
    sessionCount: number;
    sessionMinutes: number;
    amount: string;
    currency: string;
  },
) {
  return sql.query<{ package_id: string }>(
    `SELECT package_id FROM becomuna_auth.publish_tutoring(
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
      input.title,
      input.description,
      input.sessionCount,
      input.sessionMinutes,
      input.amount,
      input.currency,
    ],
  );
}

export function withdraw(sql: Sql, scope: Scope, packageId: string) {
  return sql.query<{ package_id: string; withdrawn_at: Date }>(
    'SELECT package_id, withdrawn_at FROM becomuna_auth.withdraw_tutoring($1,$2,$3,$4)',
    [...scope, packageId],
  );
}

export function forOrganization(
  sql: Sql,
  scope: Scope,
  limit: number,
  after: string | null,
) {
  return sql.query<SellerRow>(
    `SELECT package_id, title, session_count, session_minutes, amount::text, currency,
       sold::integer, created_at, withdrawn_at
     FROM becomuna_auth.list_organization_tutoring($1,$2,$3,$4,$5)`,
    [...scope, limit, after],
  );
}

export function sales(sql: Sql, organizationId: string, limit: number) {
  return sql.query<SaleRow>(
    `SELECT order_id, title, session_count, held
     FROM becomuna_auth.organization_tutoring_sales($1,$2)`,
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
    `SELECT package_id, title, description, seller_name, session_count, session_minutes,
       price_id, amount::text, currency, can_buy_for_self, children
     FROM becomuna_auth.list_tutoring($1,$2,$3,$4)`,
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
     FROM becomuna_auth.submit_tutoring_purchase($1,$2,$3,$4,$5,$6,$7,$8)`,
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
    `SELECT entitlement_id, title, learner_id, for_name, session_count, session_minutes, held, planned,
       nullif(tutor_name, '') AS tutor_name, next_starts_at
     FROM becomuna_auth.list_my_tutoring($1,$2,$3,$4)`,
    [...session, limit, after],
  );
}

export function toArrange(
  sql: Sql,
  scope: Scope,
  limit: number,
  after: string | null,
) {
  return sql.query<ArrangeRow>(
    `SELECT entitlement_id, title, learner_name, session_count, session_minutes, bought_at,
       currency, tutor_id, nullif(tutor_name, '') AS tutor_name, sessions
     FROM becomuna_auth.list_tutoring_to_arrange($1,$2,$3,$4,$5)`,
    [...scope, limit, after],
  );
}

export function tutors(sql: Sql, scope: Scope) {
  return sql.query<{ person_id: string; name: string }>(
    'SELECT person_id, name FROM becomuna_auth.list_tutors($1,$2,$3)',
    [...scope],
  );
}

export function assign(
  sql: Sql,
  scope: Scope,
  input: {
    assignmentId: string;
    serviceId: string;
    termsId: string;
    tutorId: string;
    rate: string;
  },
) {
  return sql.query<{ assignment_id: string; tutor_id: string }>(
    'SELECT assignment_id, tutor_id FROM becomuna_auth.assign_tutor($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      ...scope,
      input.assignmentId,
      input.serviceId,
      input.termsId,
      input.tutorId,
      input.rate,
    ],
  );
}

export function schedule(
  sql: Sql,
  scope: Scope,
  input: {
    sessionId: string;
    eventId: string;
    engagementId: string;
    startsAt: string;
  },
) {
  return sql.query<{ session_id: string; starts_at: Date; ends_at: Date }>(
    `SELECT session_id, starts_at, ends_at
     FROM becomuna_auth.schedule_tutoring_session($1,$2,$3,$4,$5,$6,$7)`,
    [
      ...scope,
      input.sessionId,
      input.eventId,
      input.engagementId,
      input.startsAt,
    ],
  );
}

export function cancel(sql: Sql, scope: Scope) {
  return sql.query<{ session_id: string }>(
    'SELECT session_id FROM becomuna_auth.cancel_tutoring_session($1,$2,$3)',
    [...scope],
  );
}

export function hold(sql: Sql, scope: Scope, earningId: string) {
  return sql.query<{ session_id: string; state: string }>(
    'SELECT session_id, state FROM becomuna_auth.mark_tutoring_session_held($1,$2,$3,$4)',
    [...scope, earningId],
  );
}

export function iTutor(
  sql: Sql,
  session: Session,
  limit: number,
  after: string | null,
) {
  return sql.query<TutorSessionRow>(
    `SELECT session_id, event_id, title, learner_name, starts_at, ends_at, state
     FROM becomuna_auth.list_sessions_i_tutor($1,$2,$3,$4)`,
    [...session, limit, after],
  );
}
