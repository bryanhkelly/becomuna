import { unwrap } from './api.js';
import type {
  ProgramReach,
  ProspectPage,
  ProspectRecord,
} from './prospect-summary.js';
import { defineSdkResource } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export const prospectLists = ['open', 'new', 'due', 'all'] as const;
export type ProspectList = (typeof prospectLists)[number];

const lists = defineSdkResource<
  [string, ProspectList, string, string | null],
  ProspectPage
>('prospects');
const records = defineSdkResource<[string, string], ProspectRecord>('prospect');
const reach = defineSdkResource<
  [string, string | null, string | null],
  ProgramReach
>('program-reach');

export function useProspects(
  operationId: string,
  show: ProspectList,
  search: string,
  cursor: string | null,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return lists.use(
    scopeKey,
    [operationId, show, search, cursor],
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/operations/{operationId}/prospects', {
          headers,
          signal,
          params: {
            path: { operationId },
            query: {
              show,
              ...(search ? { search } : {}),
              ...(cursor ? { cursor } : {}),
            },
          },
        }),
      ),
  );
}

/** Reads every open list again, after a contact changed where someone stands. */
export function useRefreshProspects() {
  const { scopeKey } = useScopedSdk();
  return async () => {
    await lists.invalidateAll(scopeKey);
  };
}

export function useProspect(operationId: string, prospectId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return records.use(scopeKey, [operationId, prospectId], async (signal) =>
    unwrap(
      await client.GET(
        '/api/v1/operations/{operationId}/prospects/{prospectId}',
        { headers, signal, params: { path: { operationId, prospectId } } },
      ),
    ),
  );
}

export function useProgramReach(
  operationId: string,
  period: { from: string; to: string } | null,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return reach.use(
    scopeKey,
    [operationId, period?.from ?? null, period?.to ?? null],
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/operations/{operationId}/program-reach', {
          headers,
          signal,
          params: { path: { operationId }, query: period ?? {} },
        }),
      ),
  );
}
