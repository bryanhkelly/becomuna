import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { enrollmentDependents } from './registration-state.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export function useEnrollmentApplicants() {
  const { client, session, organizationHeaders, scopeKey } = useScopedSdk();
  const canRepresent = Boolean(
    session?.workspace.capabilities.includes('guardian_relationship'),
  );
  const authorities = useSdkQuery(
    `${scopeKey}:enrollment:guardian-authorities`,
    async (signal) => {
      if (!canRepresent) return [];
      const result = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/guardian-authorities', {
              headers: organizationHeaders,
              signal,
              params: {
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal },
      );
      if (!result.complete) {
        throw new Error(
          'The full list of guardian authorities could not be loaded.',
        );
      }
      return result.items;
    },
  );
  const dependents = enrollmentDependents(authorities.data || [], Date.now());
  function canSelect(personId: string) {
    return Boolean(
      personId &&
      (personId === session?.actor.personId ||
        (canRepresent &&
          !authorities.loading &&
          !authorities.error &&
          dependents.some((item) => item.personId === personId))),
    );
  }
  return { authorities, dependents, canRepresent, canSelect };
}
