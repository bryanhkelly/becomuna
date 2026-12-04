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
