import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { scopedResourceKey, useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Hosted-checkout sales, disputes and payouts of one selling organization.
 * Shared by key, so the Overview and Sales and payouts read them once. */
type SalesRead =
  'sales' | 'disputes' | 'account' | 'payouts' | 'supplierPayouts';
const allReads: readonly SalesRead[] = [
  'sales',
  'disputes',
  'account',
  'payouts',
  'supplierPayouts',
];

export function useOnlineSales(
  organizationId: string,
  enabled: boolean,
  reads: readonly SalesRead[] = allReads,
) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const params = { path: { organizationId } };
  const key = (name: string) =>
    scopedResourceKey(scopeKey, 'online-sales', [organizationId, name]);
  const wanted = (read: SalesRead) => enabled && reads.includes(read);
  const sales = useOptionalSdkQuery(
    wanted('sales'),
    key('online-sales'),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/purchase-payments',
              {
                headers,
                signal,
                params: {
                  ...params,
                  query: { limit: 100, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  const disputes = useOptionalSdkQuery(
    wanted('disputes'),
    key('online-disputes'),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/purchase-disputes',
              {
                headers,
                signal,
                params: {
                  ...params,
                  query: { limit: 100, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  const account = useOptionalSdkQuery(
    wanted('account'),
    key('payout-account'),
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/payout-account',
          { headers, signal, params },
        ),
      ),
  );
  const payouts = useOptionalSdkQuery(
    wanted('payouts'),
    key('seller-transfers'),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/seller-transfers',
              {
                headers,
                signal,
                params: {
                  ...params,
                  query: { limit: 100, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  const supplierPayouts = useOptionalSdkQuery(
    wanted('supplierPayouts'),
    key('supplier-transfers'),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/supplier-transfers',
              {
                headers,
                signal,
                params: {
                  ...params,
                  query: { limit: 100, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  return { sales, disputes, account, payouts, supplierPayouts };
}
