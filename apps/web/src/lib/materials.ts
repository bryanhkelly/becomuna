import { iterateCollection } from '@becomuna/sdk';
import type { paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { scopedResourceKey, useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

type Items<P extends keyof paths> = paths[P] extends {
  get: {
    responses: { 200: { content: { 'application/json': { items: infer I } } } };
  };
}
  ? I extends readonly (infer T)[]
    ? T
    : never
  : never;
export type Material = Items<'/api/v1/materials'>;
export type OrganizationMaterial =
  Items<'/api/v1/organizations/{organizationId}/materials'>;

/** Where one material opens in Discover. */
export const materialPath = (materialId: string) =>
  `/discover?show=materials&material=${encodeURIComponent(materialId)}`;

const page = (cursor?: string | null) => ({
  limit: 50,
  ...(cursor ? { cursor } : {}),
});

/** Files on sale to this person. A failed read hides the choice, not the page. */
export function useMaterials() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(scopedResourceKey(scopeKey, 'materials'), (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/materials', {
            headers,
            signal,
            params: { query: page(cursor) },
          }),
        ),
      { signal },
    ),
  );
}

/** Files this person has, or bought for a child. */
export function useMyMaterials() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(scopedResourceKey(scopeKey, 'my-materials'), (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/materials', {
            headers,
            signal,
            params: { query: page(cursor) },
          }),
        ),
      { signal },
    ),
  );
}

export function useOrganizationMaterials(
  organizationId: string,
  enabled = true,
) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:organization-materials:${organizationId}:${enabled}`,
    async (signal) =>
      enabled
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/materials',
                  {
                    headers: { 'x-becomuna-organization': organizationId },
                    signal,
                    params: { path: { organizationId }, query: page(cursor) },
                  },
                ),
              ),
            { signal },
          )
        : { items: [], complete: true },
  );
}

/** Which online sales were materials, and whether each was downloaded. */
export function useMaterialSales(organizationId: string) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(
    scopedResourceKey(scopeKey, 'material-sales', [organizationId]),
    async (signal) => {
      const result = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/material-sales',
              {
                headers: { 'x-becomuna-organization': organizationId },
                signal,
                params: { path: { organizationId }, query: page(cursor) },
              },
            ),
          ),
        { signal },
      );
      return {
        items: new Map(result.items.map((item) => [item.orderId, item])),
        complete: result.complete,
      };
    },
  );
}

export interface MaterialBuyer {
  /** Blank buys for the person themself. */
  value: string;
  label: string;
}

/** Whom this person may buy a material for. The server decides again. */
export function materialBuyers(
  material: Pick<Material, 'canBuyForSelf' | 'owned' | 'children'>,
): MaterialBuyer[] {
  return [
    ...(material.canBuyForSelf && !material.owned
      ? [{ value: '', label: 'Myself' }]
      : []),
    ...material.children.map((child) => ({
      value: child.personId,
      label: child.name,
    })),
  ];
}
