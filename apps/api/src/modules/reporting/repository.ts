import type { OrganizationCommand } from '../../foundation/context.js';
import type { Sql } from '../../foundation/database.js';

export type ReportingActor = OrganizationCommand;

export interface CaptureInput {
  scopeId: string | null;
  metricVersionId: string;
  start: string;
  end: string;
  grantIds: string[];
  currency: string | null;
  predecessorId: string | null;
  filters: Record<string, string>;
}

export interface CoverageInput {
  observationId: string;
  scopeId: string;
  state: 'partial' | 'complete';
  coveredThrough: string;
  evidenceVersionId: string;
  evidenceDigest: string;
  predecessorId: string | null;
}

const actorArgs = (actor: ReportingActor) => [
  actor.sessionId,
  actor.digest,
  actor.organizationId,
];

export function participationByLocation(
  sql: Sql,
  organizationId: string,
  start: string,
  end: string,
) {
  return sql.query<{
    site_id: string | null;
    site_name: string | null;
    joined: string;
    completed: string;
    waiting: string;
    home: string;
  }>(
    `SELECT site_id, site_name, joined, completed, waiting, home
     FROM becomuna_auth.participation_by_location(
       $1, $2::date::timestamp AT TIME ZONE 'UTC', $3::date::timestamp AT TIME ZONE 'UTC')`,
    [organizationId, start, end],
  );
}

export function capture(sql: Sql, actor: ReportingActor, input: CaptureInput) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.reporting_capture($1,$2,$3,$4,$5,$6::date,$7::date,$8::uuid[],$9,$10,$11::jsonb) AS id`,
    [
      ...actorArgs(actor),
      input.scopeId,
      input.metricVersionId,
      input.start,
      input.end,
      input.grantIds,
      input.currency,
      input.predecessorId,
      JSON.stringify(input.filters),
    ],
  );
}

export function proposeCoverage(
  sql: Sql,
  actor: ReportingActor,
  input: CoverageInput,
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.reporting_propose_coverage($1,$2,$3,$4,$5,$6,$7::timestamptz,$8,$9,$10) AS id`,
    [
      ...actorArgs(actor),
      input.observationId,
      input.scopeId,
      input.state,
      input.coveredThrough,
      input.evidenceVersionId,
      input.evidenceDigest,
      input.predecessorId,
    ],
  );
}

export function decideCoverage(
  sql: Sql,
  actor: ReportingActor,
  id: string,
  decision: 'approved' | 'rejected',
) {
  return sql.query<{ id: string | null }>(
    `SELECT becomuna_auth.reporting_decide_coverage($1,$2,$3,$4,$5) AS id`,
    [...actorArgs(actor), id, decision],
  );
}

export function prepareReview(sql: Sql, actor: ReportingActor, id: string) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.reporting_prepare_review($1,$2,$3,$4) AS id`,
    [...actorArgs(actor), id],
  );
}

export function decideReview(
  sql: Sql,
  actor: ReportingActor,
  id: string,
  decision: 'approved' | 'rejected',
) {
  return sql.query(
    `SELECT becomuna_auth.reporting_decide_review($1,$2,$3,$4,$5)`,
    [...actorArgs(actor), id, decision],
  );
}

export function revokeReview(sql: Sql, actor: ReportingActor, id: string) {
  return sql.query(
    `SELECT becomuna_auth.reporting_revoke_review($1,$2,$3,$4)`,
    [...actorArgs(actor), id],
  );
}

export function reviewStatus(sql: Sql, actor: ReportingActor, id: string) {
  return sql.query<{ state: string }>(
    `SELECT becomuna_auth.reporting_review_status($1,$2,$3,$4) AS state`,
    [...actorArgs(actor), id],
  );
}

export interface MetricCatalogRow {
  metric_version_id: string;
  metric_code: string;
  revision: number;
  domain: string;
  unit: string;
  grain: string;
  aggregation: string;
  population: string;
  time_basis: string;
  history_kind: string;
}

export function metricCatalog(sql: Sql, actor: ReportingActor) {
  return sql.query<MetricCatalogRow>(
    'SELECT * FROM becomuna_auth.reporting_metric_catalog($1,$2,$3)',
    actorArgs(actor),
  );
}

export function grantOptions(
  sql: Sql,
  actor: ReportingActor,
  metricVersionId: string,
  after: string | null,
  limit: number,
) {
  return sql.query<{ grant_id: string; scope_id: string }>(
    'SELECT * FROM becomuna_auth.reporting_grant_options($1,$2,$3,$4,$5,$6)',
    [...actorArgs(actor), metricVersionId, after, limit],
  );
}

export interface ObservationStatusRow {
  observation_id: string;
  metric_version_id: string;
  scope_id: string;
  period_start: string;
  period_end_exclusive: string;
  captured_at: Date;
  review_id: string | null;
  review_state: string;
  disclosure_state: string;
}

export function observationStatus(
  sql: Sql,
  actor: ReportingActor,
  observationId: string,
) {
  return sql.query<ObservationStatusRow>(
    `SELECT observation_id, metric_version_id, scope_id,
       period_start::text, period_end_exclusive::text, captured_at,
       review_id, review_state, disclosure_state
       FROM becomuna_auth.reporting_observation_status($1,$2,$3,$4)`,
    [...actorArgs(actor), observationId],
  );
}

export interface ExecutiveScorecardRow {
  metric_code: string;
  metric_version_id: string;
  unit: string;
  population: string;
  observation_id: string | null;
  value_text: string | null;
  state: string;
  captured_at: Date | null;
}

export function executiveScorecard(
  sql: Sql,
  actor: ReportingActor,
  start: string,
  end: string,
  currency: string,
) {
  return sql.query<ExecutiveScorecardRow>(
    'SELECT * FROM becomuna_auth.reporting_executive_scorecard($1,$2,$3,$4::date,$5::date,$6)',
    [...actorArgs(actor), start, end, currency],
  );
}
