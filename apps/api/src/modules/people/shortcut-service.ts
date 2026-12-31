import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireSingleMutationRow } from '../../foundation/errors.js';
import {
  savableFilters,
  type FavoriteKind,
  type SavedViewList,
} from './shortcut-filters.js';
import * as repository from './shortcut-repository.js';

function viewOf(row: repository.SavedViewRow) {
  return {
    viewId: row.id,
    list: row.list_code,
    name: row.name,
    filters: row.filters,
  };
}

function recordOf(row: repository.RecordNameRow) {
  return {
    kind: row.kind,
    id: row.id,
    organizationId: row.organization_id,
    title: row.title,
    detail: row.detail,
    favorite: row.favorite,
  };
}

/** What a person keeps to find their way back: saved views, favorites, and the
 * names of records they opened lately. All of it is private to them in the
 * workspace they are in, and none of it gives access to anything. */
export function createShortcutService(database: Database) {
  /** Runs for the signed-in person in the organization they work in. */
  function run<T>(
    credential: string,
    readOnly: boolean,
    work: (
      sql: Parameters<typeof repository.mySavedViews>[0],
      scope: Parameters<typeof repository.mySavedViews>[1],
    ) => Promise<T>,
  ) {
    return withCommandAttributionBoundary(
      database,
      credential,
      readOnly,
      (sql, principal) =>
        work(sql, {
          sessionId: principal.sessionId,
          digest: principal.digest,
          organizationId: principal.workspace.organizationId ?? null,
        }),
    );
  }

  return {
    mySavedViews(credential: string) {
      return run(credential, true, async (sql, scope) => ({
        items: (await repository.mySavedViews(sql, scope)).rows.map(viewOf),
      }));
    },

    saveMyView(
      credential: string,
      viewId: string,
      input: {
        list: SavedViewList;
        name: string;
        filters: Record<string, string>;
      },
    ) {
      if (!savableFilters(input.list, input.filters))
        throw new ApiError(
          422,
          'invalid_request',
          'Choose at least one filter this list can save.',
        );
      return run(credential, false, async (sql, scope) =>
        viewOf(
          requireSingleMutationRow(
            (await repository.saveMyView(sql, { ...scope, viewId, ...input }))
              .rows,
          ),
        ),
      );
    },

    deleteMyView(credential: string, viewId: string) {
      return run(credential, false, async (sql, scope) => ({
        viewId,
        deleted:
          (await repository.deleteMyView(sql, { ...scope, viewId })).rows[0]
            ?.deleted ?? false,
      }));
    },

    myFavorites(credential: string) {
      return run(credential, true, async (sql, scope) => ({
        items: (await repository.myFavorites(sql, scope)).rows.map(recordOf),
      }));
    },

    setMyFavorite(
      credential: string,
      kind: FavoriteKind,
      recordId: string,
      favorite: boolean,
    ) {
      return run(credential, false, async (sql, scope) => ({
        kind,
        id: recordId,
        favorite: requireSingleMutationRow(
          (
            await repository.setMyFavorite(sql, {
              ...scope,
              kind,
              recordId,
              favorite,
            })
          ).rows,
        ).favorite,
      }));
    },

    myRecordNames(
      credential: string,
      records: readonly { kind: FavoriteKind; id: string }[],
    ) {
      return run(credential, true, async (sql, scope) => ({
        items: (
          await repository.myRecordNames(sql, { ...scope, records })
        ).rows.map(recordOf),
      }));
    },
  };
}
