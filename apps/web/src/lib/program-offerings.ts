import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { deploymentsByOffering } from './program-detail.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Where a program's offerings run, from the bounded offering and deployment lists. */
export function useProgramDeployments(programId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:program-deployments:${programId}`,
    async (signal) => {
      const query = (cursor: string | null | undefined) => ({
        headers,
        signal,
        params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
      });
      const [offerings, deployments] = await Promise.all([
        iterateCollection(
          async (cursor) =>
            unwrap(await client.GET('/api/v1/offerings', query(cursor))),
          { maxPages: 5, signal },
        ),
        iterateCollection(
          async (cursor) =>
            unwrap(await client.GET('/api/v1/deployments', query(cursor))),
          { maxPages: 5, signal },
        ),
      ]);
      return {
        byOffering: deploymentsByOffering(
          offerings.items.filter((item) => item.programId === programId),
          deployments.items,
        ),
        complete: offerings.complete && deployments.complete,
      };
    },
  );
}
