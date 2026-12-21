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

const registrarApplication = defineSdkResource<
  [string, string | null],
  RegistrarApplication | null
>('admission-registrar-application');
const registrarDeploymentQueue = defineSdkResource<
  [string, string | null],
  RegistrarQueuePage | null
>('admission-registrar-deployment-queue');

/**
 * One application of the registrar queue by id, for a deep link to an
 * application that is not on the page the queue shows.
 */
export function useRegistrarAdmissionApplication(
  operationId: string,
  applicationId: string | null,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return registrarApplication.use(
    scopeKey,
    [operationId, applicationId],
    async (signal) => {
      if (!applicationId) return null;
      return unwrap(
        await client.GET(
          '/api/v1/operations/{operationId}/applications/{applicationId}',
          { headers, signal, params: { path: { operationId, applicationId } } },
        ),
      );
    },
  );
}

/**
 * The queue for one learning opportunity, for a deep link that names an
 * applicant and opportunity rather than an application.
 */
export function useRegistrarDeploymentApplications(
  operationId: string,
  deploymentId: string | null,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return registrarDeploymentQueue.use(
    scopeKey,
    [operationId, deploymentId],
    async (signal) => {
      if (!deploymentId) return null;
      return unwrap(
        await client.GET('/api/v1/operations/{operationId}/applications', {
          headers,
          signal,
          params: { path: { operationId }, query: { limit: 99, deploymentId } },
        }),
      );
    },
  );
}

type MyApplicationPage =
  paths['/api/v1/me/applications']['get']['responses'][200]['content']['application/json'];
export type MyAdmissionApplication = MyApplicationPage['items'][number];
const myApplications = defineSdkResource<
  [],
  CollectionResult<MyAdmissionApplication>
>('admission-my-applications');

/** The person's and their dependents' applications across opportunities. */
export function useMyAdmissionApplications() {
  const { client, headers, scopeKey } = useScopedSdk();
  return myApplications.use(scopeKey, [], async (signal) =>
    iterateCollection<MyAdmissionApplication>(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/applications', {
            headers,
            signal,
            params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { signal },
    ),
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
