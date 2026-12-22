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

export type MyProgramEnrollment =
  paths['/api/v1/me/program-enrollments']['get']['responses'][200]['content']['application/json']['items'][number];

const programEnrollments = defineSdkResource<
  [],
  CollectionResult<MyProgramEnrollment>
>('my-program-enrollments');

/**
 * Program enrollments of the person and the learners they support, with or
 * without a class placement, naming the learner and the opportunity.
 */
export function useMyProgramEnrollments() {
  const { client, headers, scopeKey } = useScopedSdk();
  return programEnrollments.use(scopeKey, [], (signal) =>
    iterateCollection<MyProgramEnrollment>(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/program-enrollments', {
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
