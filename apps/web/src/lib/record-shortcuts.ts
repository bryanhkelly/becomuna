import { useMemo } from 'react';
import { unwrap } from './api.js';
import { isPersonalContext } from './personal-context.js';
import {
  invalidateSdkResource,
  scopedResourceKey,
  useOptionalSdkQuery,
} from './query.js';
import { useRecentDestinationScope } from './recent-destination-scope.js';
import {
  useRecentDestinations,
  type RecentRecord,
} from './recent-destinations.js';
import { recordShortcut } from './record-shortcut.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const favoritesResource = 'my-favorites';
const namesResource = 'my-record-names';

/** Live names of these records, without those the person may not open. */
function useRecordNames(records: readonly RecentRecord[], enabled: boolean) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const asked = records.map(({ kind, id }) => `${kind}.${id}`).join(',');
  return useOptionalSdkQuery(
    enabled && asked !== '' && isPersonalContext(session),
    scopedResourceKey(scopeKey, namesResource, [asked]),
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/record-names', {
          headers,
          signal,
          params: { query: { records: asked } },
        }),
      ),
  );
}

/** The person's favorites, and what they opened lately on this device. */
export function useRecordShortcuts(enabled = true) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const recent = useRecentDestinations(useRecentDestinationScope());
  const favorites = useOptionalSdkQuery(
    enabled && isPersonalContext(session),
    scopedResourceKey(scopeKey, favoritesResource),
    async (signal) =>
      unwrap(await client.GET('/api/v1/me/favorites', { headers, signal })),
  );
  const names = useRecordNames(recent, enabled);
  const marked = favorites.data?.items;
  const opened = names.data?.items;
  return useMemo(
    () => ({
      favorites: (marked ?? []).map(recordShortcut),
      recent: (opened ?? []).map(recordShortcut),
    }),
    [marked, opened],
  );
}

/** Whether one record is a favorite, and the command that changes it. The
 * record is undefined until its page has opened. */
export function useRecordFavorite(record: RecentRecord | undefined) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  // A person cannot be their own favorite.
  const own = record?.kind === 'person' && record.id === session?.personId;
  const names = useRecordNames(record && !own ? [record] : [], true);
  return {
    favorite: names.data?.items[0]?.favorite,
    set: async (favorite: boolean) => {
      if (!record) return;
      unwrap(
        await client.PUT('/api/v1/me/favorites/{kind}/{recordId}', {
          headers,
          params: { path: { kind: record.kind, recordId: record.id } },
          body: { favorite },
        }),
      );
    },
    refresh: () =>
      Promise.all([
        invalidateSdkResource(scopeKey, favoritesResource),
        invalidateSdkResource(scopeKey, namesResource),
      ]).then(() => undefined),
  };
}
