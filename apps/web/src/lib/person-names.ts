import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const empty: ReadonlyMap<string, string> = new Map();

/**
 * Display names for people, read once from the organization directory.
 * Pass the organization from `useDirectoryOrganization`: without directory
 * access there is no organization and the map is empty, so callers keep
 * showing the identifier. People beyond the loaded pages also keep it.
 */
export function usePersonNames(
  organizationId: string | undefined,
  roleCode?: string,
): ReadonlyMap<string, string> {
  const { client, scopeKey } = useScopedSdk();
  const names = useSdkQuery(
    `${scopeKey}:person-names:${organizationId ?? ''}:${roleCode ?? ''}`,
    async (signal) => {
      if (!organizationId) return empty;
      const directory = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/organizations/{organizationId}/people', {
              headers: { 'x-becomuna-organization': organizationId },
              signal,
              params: {
                path: { organizationId },
                query: {
                  limit: 99,
                  ...(roleCode ? { roleCode } : {}),
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      );
      const map = new Map<string, string>();
      for (const person of directory.items) {
        if (!map.has(person.personId))
          map.set(
            person.personId,
            `${person.givenName} ${person.familyName}`.trim(),
          );
      }
      return map;
    },
  );
  return names.data ?? empty;
}
