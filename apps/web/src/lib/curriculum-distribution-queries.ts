import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import type {
  ManagedListing,
  RevenueShare,
  SupplierPayable,
} from './curriculum-distribution.js';
import type {
  CurriculumPayment,
  CurriculumPurchase,
} from './curriculum-purchases.js';
import { distributionPartners } from './curriculum-distribution-input.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const maxPages = 10;
/** Orders are paged by identifier, so a short read would miss recent ones. */
const orderPages = 40;
const empty = { items: [], complete: true, nextCursor: null };

/** Curriculum listings this organization supplies or distributes. Shared by
 * key, so every panel that names a listing reads the same collection. */
export function useManagedListings(organizationId: string, enabled = true) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return useSdkQuery(
    `${scopeKey}:curriculum-listings:${organizationId}:${enabled}`,
    async (signal) =>
      enabled
        ? iterateCollection<ManagedListing>(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/curriculum-listings',
                  {
                    headers,
                    signal,
                    params: {
                      path: { organizationId },
                      query: { limit: 99, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { maxPages, signal },
          )
        : empty,
  );
}

/** Supplier revenue-share revisions on either side of the relationship. */
export function useRevenueShares(organizationId: string, enabled = true) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return useSdkQuery(
    `${scopeKey}:curriculum-revenue-shares:${organizationId}:${enabled}`,
    async (signal) =>
      enabled
        ? iterateCollection<RevenueShare>(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/curriculum-revenue-shares',
                  {
                    headers,
                    signal,
                    params: {
                      path: { organizationId },
                      query: { limit: 99, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { maxPages, signal },
          )
        : empty,
  );
}

/** Supplier payables on curriculum this organization sold or supplied. */
export function useSupplierPayables(organizationId: string, enabled = true) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return useSdkQuery(
    `${scopeKey}:curriculum-supplier-payables:${organizationId}:${enabled}`,
    async (signal) =>
      enabled
        ? iterateCollection<SupplierPayable>(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/curriculum-supplier-payables',
                  {
                    headers,
                    signal,
                    params: {
                      path: { organizationId },
                      query: { limit: 99, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { maxPages, signal },
          )
        : empty,
  );
}

/** Accepted relationships from this organization to partner organizations. */
export function useDistributionPartners(
  organizationId: string,
  enabled = true,
) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return useSdkQuery(
    `${scopeKey}:distribution-partners:${organizationId}:${enabled}`,
    async (signal) => {
      if (!enabled) return [];
      const all = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/affiliations',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages, signal },
      );
      return distributionPartners(all.items, organizationId);
    },
  );
}

/** Organization names this session can read: its own organizations and the
 * suppliers and distributors named on the curriculum marketplace. */
export function useOrganizationNames(organizationId: string) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const names = useSdkQuery(
    `${scopeKey}:curriculum-partner-names:${organizationId}`,
    async (signal) => {
      const map = new Map<string, string>();
      const [own, market] = await Promise.allSettled([
        client.GET('/api/v1/organizations', {
          headers,
          signal,
          params: { query: { limit: 99 } },
        }),
        client.GET(
          '/api/v1/organizations/{organizationId}/curriculum-marketplace',
          {
            headers,
            signal,
            params: { path: { organizationId }, query: { limit: 99 } },
          },
        ),
      ]);
      if (market.status === 'fulfilled' && market.value.data)
        for (const item of market.value.data.items) {
          map.set(item.supplierId, item.supplierName);
          map.set(item.distributorId, item.distributorName);
        }
      if (own.status === 'fulfilled' && own.value.data)
        for (const item of own.value.data.items) map.set(item.id, item.name);
      return map;
    },
  );
  return names.data ?? new Map<string, string>();
}

/** Curriculum orders this organization bought or sold, newest first. */
export function useCurriculumPurchases(organizationId: string, enabled = true) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return useSdkQuery(
    `${scopeKey}:curriculum-purchases:${organizationId}:${enabled}`,
    async (signal) => {
      if (!enabled) return empty;
      const all = await iterateCollection<CurriculumPurchase>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/curriculum-purchases',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: orderPages, signal },
      );
      return {
        ...all,
        items: [...all.items].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        ),
      };
    },
  );
}

/** Online payments of this organization's curriculum orders, bought or sold,
 * with their refunds. Finance reads them. */
export function useCurriculumPayments(organizationId: string, enabled = true) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return useSdkQuery(
    `${scopeKey}:curriculum-purchase-payments:${organizationId}:${enabled}`,
    async (signal) =>
      enabled
        ? iterateCollection<CurriculumPayment>(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/curriculum-purchase-payments',
                  {
                    headers,
                    signal,
                    params: {
                      path: { organizationId },
                      query: { limit: 99, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { maxPages: orderPages, signal },
          )
        : empty,
  );
}

/** Curriculum licenses this organization holds. */
export function useHeldLicenses(organizationId: string) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return useSdkQuery(
    `${scopeKey}:acquired-curriculum:${organizationId}`,
    async (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/acquired-curriculum',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages, signal },
      ),
  );
}

/** Curriculum the organization owns, with the version it has published. */
export function usePublishedCurriculum(organizationId: string) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return useSdkQuery(
    `${scopeKey}:published-curriculum:${organizationId}`,
    async (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/curriculum',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages, signal },
      ),
  );
}
