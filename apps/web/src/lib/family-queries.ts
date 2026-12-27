import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The learners the account holds a guardian relationship with. */
export function useDependents() {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:dependents`, (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/dependents', {
            headers: organizationHeaders,
            signal,
            params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { signal },
    ),
  );
}

/** What each guardian relationship covers. */
export function useGuardianAuthorities() {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:guardian-authorities`, (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/guardian-authorities', {
            headers: organizationHeaders,
            signal,
            params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { signal },
    ),
  );
}

/** Current classes of the account and its children, by name. */
export function useFamilyClasses() {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:family-classes`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/contact-sharing', { signal })),
  );
}

export function useMyCourseChanges() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:my-course-changes`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/me/course-change-requests', {
        headers,
        signal,
      }),
    ),
  );
}

export function useMyFieldTrips() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:my-field-trips`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/field-trips', { headers, signal })),
  );
}
