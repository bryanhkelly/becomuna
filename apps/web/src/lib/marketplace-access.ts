import { unwrap } from './api.js';
import { marketplaceAccess, siteMarketplaceAccess } from './publisher-hub.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/**
 * What the person may do in the Marketplace where they are working. A role
 * over the organization follows its capabilities; in a site workspace the
 * server answers, because it depends on how many sites are open.
 */
export function useMarketplaceAccess() {
  const { client, organizationHeaders, scopeKey, session } = useScopedSdk();
  const workspace = session?.workspace;
  const organizationId = workspace?.organizationId ?? '';
  const site = Boolean(workspace?.siteScoped);
  const read = useSdkQuery(
    `${scopeKey}:marketplace-access:${organizationId}:${site}`,
    async (signal) =>
      site && organizationId
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/marketplace-access',
              {
                headers: organizationHeaders,
                signal,
                params: { path: { organizationId } },
              },
            ),
          )
        : null,
  );
  return {
    organizationId,
    access: site
      ? siteMarketplaceAccess(
          read.data ?? { canBrowse: false, canOrder: false, canSell: false },
        )
      : marketplaceAccess(workspace?.capabilities ?? []),
    loading: site && read.loading && !read.data,
    error: site && !read.data ? read.error : undefined,
    refetch: read.refetch,
  };
}
