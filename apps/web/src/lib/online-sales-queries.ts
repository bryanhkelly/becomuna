import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Hosted-checkout sales, disputes and payouts of one selling organization.
 * Shared by key, so the Overview and Sales and payouts read them once. */
export function useOnlineSales(organizationId: string, enabled: boolean) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const params = { path: { organizationId } };
  const key = (name: string) =>
    `${scopeKey}:${name}:${organizationId}:${enabled}`;
  const sales = useSdkQuery(key('online-sales'), async (signal) =>
    enabled
      ? unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/purchase-payments',
            { headers, signal, params },
          ),
        ).items
      : [],
  );
  const disputes = useSdkQuery(key('online-disputes'), async (signal) =>
    enabled
      ? unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/purchase-disputes',
            { headers, signal, params },
          ),
        ).items
      : [],
  );
  const account = useSdkQuery(key('payout-account'), async (signal) =>
    enabled
      ? unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/payout-account',
            { headers, signal, params },
          ),
        )
      : { available: false, account: null },
  );
  const payouts = useSdkQuery(key('seller-transfers'), async (signal) =>
    enabled
      ? unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/seller-transfers',
            { headers, signal, params },
          ),
        ).items
      : [],
  );
  const supplierPayouts = useSdkQuery(
    key('supplier-transfers'),
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/supplier-transfers',
              { headers, signal, params },
            ),
          ).items
        : [],
  );
  return { sales, disputes, account, payouts, supplierPayouts };
}
