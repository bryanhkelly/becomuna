import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface WorkspaceItemRow extends QueryResultRow {
  section: string;
  item_id: string;
  title: string;
  state: string;
  effective_at: Date | null;
  details: Record<string, unknown>;
}

export interface HighlightRow extends QueryResultRow {
  highlight_id: string;
  title: string;
  link: string | null;
  media_ref: string | null;
  position: number;
  effective_from: Date | null;
  effective_to: Date | null;
}

export function workspaceItems(sql: Sql, operationId: string | null) {
  return sql.query<WorkspaceItemRow>(
    `SELECT section, item_id, title, state, effective_at, details
     FROM becomuna_auth.actor_workspace_items($1)
     ORDER BY section, effective_at NULLS LAST, item_id`,
    [operationId],
  );
}

export function dashboardHighlights(sql: Sql) {
  return sql.query<HighlightRow>(
    `SELECT highlight_id, title, link, media_ref, sort_position AS position,
            effective_from, effective_to
     FROM becomuna_auth.actor_dashboard_highlights()`,
  );
}

export interface PersonalClassParticipationRow extends QueryResultRow {
  class_enrollment_id: string;
  class_id: string;
  title: string;
  enrollment_state: string;
  credit_mode: string;
  delivery_mode: string;
  operation_id: string;
  deployment_id: string;
  starts_at: Date | null;
  ends_at: Date | null;
}

export function personalClassParticipation(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<PersonalClassParticipationRow>(
    `SELECT class_enrollment_id, class_id, title, enrollment_state, credit_mode,
            delivery_mode, operation_id, deployment_id, starts_at, ends_at
     FROM becomuna_auth.my_classes($1, $2)`,
    [limit, after],
  );
}

export interface PersonalEventRow extends QueryResultRow {
  registration_id: string;
  event_id: string;
  calendar_event_id: string;
  title: string;
  registration_state: string;
  event_state: string;
  organization_id: string;
  organization_name: string;
  operation_id: string;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
}

export function personalEvents(sql: Sql, limit: number, after: string | null) {
  return sql.query<PersonalEventRow>(
    `SELECT registration_id, event_id, calendar_event_id, title,
            registration_state, event_state, organization_id,
            organization_name, operation_id, starts_at, ends_at, timezone
     FROM becomuna_auth.my_event_participation($1, $2)`,
    [limit, after],
  );
}

export interface PersonalCalendarRow extends QueryResultRow {
  event_id: string;
  title: string;
  source_kind: 'learning' | 'event';
  event_state: string;
  organization_id: string;
  organization_name: string;
  operation_id: string;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
}

export function personalCalendar(
  sql: Sql,
  start: string,
  end: string,
  limit: number,
  after: string | null,
) {
  return sql.query<PersonalCalendarRow>(
    `SELECT event_id, title, source_kind, event_state,
            organization_id, organization_name, operation_id,
            starts_at, ends_at, timezone
     FROM becomuna_auth.my_calendar_range($1, $2, $3, $4)`,
    [start, end, limit, after],
  );
}
