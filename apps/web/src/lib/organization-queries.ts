import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The organization's relationships with partners and networks. */
export function useAffiliations(organizationId: string) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:organization:${organizationId}:affiliations`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/affiliations',
              {
                headers: { 'x-becomuna-organization': organizationId },
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 10, signal },
      ),
  );
}

/** One page of invoices the organization issued or owes. */
export function useOrganizationInvoices(
  organizationId: string,
  cursor?: string,
  enabled = true,
) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:billing:${organizationId}:${cursor || 'first'}:${enabled}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/invoices',
              {
                headers: { 'x-becomuna-organization': organizationId },
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          )
        : null,
  );
}
