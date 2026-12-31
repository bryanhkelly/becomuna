import type { Sql } from '../../foundation/database.js';
import type { FavoriteKind, SavedViewList } from './shortcut-filters.js';

type Scope = {
  sessionId: string;
  digest: string;
  /** The organization the person is working in, or none in their own space. */
  organizationId: string | null;
};

export type SavedViewRow = {
  id: string;
  list_code: SavedViewList;
  name: string;
  filters: Record<string, string>;
};

export type RecordNameRow = {
  kind: FavoriteKind;
  id: string;
  organization_id: string;
  title: string;
  detail: string | null;
  favorite: boolean;
};

/** The views the signed-in person saved here. */
export function mySavedViews(sql: Sql, scope: Scope) {
  return sql.query<SavedViewRow>(
    'SELECT id, list_code, name, filters FROM becomuna_auth.my_saved_views($1, $2, $3)',
    [scope.sessionId, scope.digest, scope.organizationId],
  );
}

/** Saves, renames or changes one of the signed-in person's views. */
export function saveMyView(
  sql: Sql,
  input: Scope & {
    viewId: string;
    list: SavedViewList;
    name: string;
    filters: Record<string, string>;
  },
) {
  return sql.query<SavedViewRow>(
    `SELECT id, list_code, name, filters
     FROM becomuna_auth.save_my_view($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.viewId,
      input.list,
      input.name,
      JSON.stringify(input.filters),
    ],
  );
}

/** Removes one of the signed-in person's views. */
export function deleteMyView(
  sql: Sql,
  input: { sessionId: string; digest: string; viewId: string },
) {
  return sql.query<{ deleted: boolean }>(
    'SELECT becomuna_auth.delete_my_view($1, $2, $3) AS deleted',
    [input.sessionId, input.digest, input.viewId],
  );
}

const nameColumns = 'kind, id, organization_id, title, detail, favorite';

/** The signed-in person's favorites that they may still open, newest first. */
export function myFavorites(sql: Sql, scope: Scope) {
  return sql.query<RecordNameRow>(
    `SELECT ${nameColumns} FROM becomuna_auth.my_record_favorites($1, $2, $3)`,
    [scope.sessionId, scope.digest, scope.organizationId],
  );
}

/** Marks or unmarks one favorite. */
export function setMyFavorite(
  sql: Sql,
  input: Scope & { kind: FavoriteKind; recordId: string; favorite: boolean },
) {
  return sql.query<{ favorite: boolean }>(
    'SELECT becomuna_auth.set_record_favorite($1, $2, $3, $4, $5, $6) AS favorite',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.kind,
      input.recordId,
      input.favorite,
    ],
  );
}

/** Names the records the signed-in person may open, in the order asked. */
export function myRecordNames(
  sql: Sql,
  input: Scope & { records: readonly { kind: FavoriteKind; id: string }[] },
) {
  return sql.query<RecordNameRow>(
    `SELECT ${nameColumns}
     FROM becomuna_auth.my_record_names($1, $2, $3, $4::text[], $5::uuid[])`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.records.map((record) => record.kind),
      input.records.map((record) => record.id),
    ],
  );
}
