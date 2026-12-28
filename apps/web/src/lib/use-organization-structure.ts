import { unwrap } from './api.js';
import { organizationStructurePath } from './organization-structure.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/**
 * Undefined until read, and when it cannot be read. Callers then show every
 * level, so an unread answer never hides a choice someone needs.
 */
export function useOrganizationStructure(organizationId: string | undefined) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:organization:${organizationId ?? ''}:structure`,
    async (signal) =>
      organizationId
        ? unwrap(
            await client.GET(organizationStructurePath, {
              signal,
              headers: { 'x-becomuna-organization': organizationId },
              params: { path: { organizationId } },
            }),
          )
        : undefined,
  );
}
