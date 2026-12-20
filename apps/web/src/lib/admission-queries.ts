import {
  iterateCollection,
  type CollectionResult,
  type paths,
} from '@becomuna/sdk';
import { unwrap } from './api.js';
import { defineSdkResource } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

type ApplicationPage =
  paths['/api/v1/deployments/{deploymentId}/applications/people/{personId}']['get']['responses'][200]['content']['application/json'];
export type AdmissionApplication = ApplicationPage['items'][number];
type RegistrarQueuePage =
  paths['/api/v1/operations/{operationId}/applications']['get']['responses'][200]['content']['application/json'];
export type RegistrarApplication = RegistrarQueuePage['items'][number];

const applicantHistory = defineSdkResource<
  [string, string, boolean],
  CollectionResult<AdmissionApplication> | null
>('admission-applicant-history');
const registrarQueue = defineSdkResource<
  [string, string | null, boolean],
  RegistrarQueuePage | null
>('admission-registrar-queue');

export function useAdmissionHistory(
  deploymentId: string,
  personId: string,
  allowed: boolean,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return applicantHistory.use(
    scopeKey,
    [deploymentId, personId, allowed],
    async (signal) => {
      if (!allowed) return null;
      return iterateCollection<AdmissionApplication>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/deployments/{deploymentId}/applications/people/{personId}',
              {
                headers,
                signal,
                params: {
                  path: { deploymentId, personId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      );
    },
  );
}

export function useRegistrarAdmissionQueue(
  operationId: string,
  cursor: string | null,
  allowed: boolean,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return registrarQueue.use(
    scopeKey,
    [operationId, cursor, allowed],
    async (signal) => {
      if (!allowed) return null;
      return unwrap(
        await client.GET('/api/v1/operations/{operationId}/applications', {
          headers,
          signal,
          params: {
            path: { operationId },
            query: { limit: 99, ...(cursor ? { cursor } : {}) },
          },
        }),
      );
    },
  );
}

type ReviewItemPage =
  paths['/api/v1/applications/{applicationId}/review-items']['get']['responses'][200]['content']['application/json'];
export type AdmissionReviewItem = ReviewItemPage['items'][number];
type ConditionPage =
  paths['/api/v1/admission-offers/{offerId}/conditions']['get']['responses'][200]['content']['application/json'];
export type AdmissionOfferCondition = ConditionPage['items'][number];

const reviewItems = defineSdkResource<
  [string],
  CollectionResult<AdmissionReviewItem>
>('admission-review-items');
const offerConditions = defineSdkResource<
  [string],
  CollectionResult<AdmissionOfferCondition>
>('admission-offer-conditions');

/** Review items the actor may read: staff see every item, the applicant
 * and their representatives only those shared with the applicant. */
export function useAdmissionReviewItems(applicationId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return reviewItems.use(scopeKey, [applicationId], async (signal) =>
    iterateCollection<AdmissionReviewItem>(
      async (cursor) =>
        unwrap(
          await client.GET(
            '/api/v1/applications/{applicationId}/review-items',
            {
              headers,
              signal,
              params: {
                path: { applicationId },
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            },
          ),
        ),
      { signal },
    ),
  );
}

export function useAdmissionOfferConditions(offerId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return offerConditions.use(scopeKey, [offerId], async (signal) =>
    iterateCollection<AdmissionOfferCondition>(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/admission-offers/{offerId}/conditions', {
            headers,
            signal,
            params: {
              path: { offerId },
              query: { limit: 99, ...(cursor ? { cursor } : {}) },
            },
          }),
        ),
      { signal },
    ),
  );
}
