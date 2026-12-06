import {
  iterateCollection,
  type CollectionResult,
  type paths,
} from '@becomuna/sdk';
import { unwrap } from './api.js';
import { defineSdkResource } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

type Placement =
  paths['/api/v1/enrollments']['get']['responses'][200]['content']['application/json']['items'][number];
type PlacementCollection = CollectionResult<Placement>;

const placements = defineSdkResource<[], PlacementCollection>(
  'enrollment-placements',
);

export function useEnrollmentPlacements() {
  const { client, headers, scopeKey } = useScopedSdk();
  return placements.use(scopeKey, [], (signal) =>
    iterateCollection<Placement>(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/enrollments', {
            headers,
            signal,
            params: {
              query: { limit: 99, ...(cursor ? { cursor } : {}) },
            },
          }),
        ),
      { signal },
    ),
  );
}
