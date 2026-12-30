import { unwrap } from './api.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useVisibleRefresh } from './use-visible-refresh.js';

/** Until when each learner of a class shares their record with the reader. */
export interface SharedRecords {
  until: ReadonlyMap<string, string>;
  failed: boolean;
}

/** The API lists only the reader's own shares that are in force. */
export function useSharedRecords(
  classId: string,
  active: boolean,
): SharedRecords {
  const { client, headers, scopeKey } = useScopedSdk();
  const shares = useOptionalSdkQuery(
    active,
    `${scopeKey}:class:${classId}:record-shares`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/record-shares', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
  const items = shares.data?.items ?? [];
  // Read again when a share runs out, so the roster never shows one as open.
  const nextEnd = Math.min(...items.map((item) => Date.parse(item.validTo)));
  useVisibleRefresh(
    active && Number.isFinite(nextEnd),
    shares.refetch,
    60_000,
    nextEnd,
  );
  return {
    until: new Map(items.map((item) => [item.learnerId, item.validTo])),
    failed: shares.error != null,
  };
}
