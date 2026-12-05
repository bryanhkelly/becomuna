import { iterateCollection } from '@becomuna/sdk';
import { useMemo } from 'react';
import { createApi, unwrap } from './api.js';
import { useApiContext } from './api-context.js';
import { useSdkQuery } from './query.js';
import { enrollmentDependents } from './registration-state.js';
import { useSession } from './session.js';

export function useEnrollmentApplicants() {
  const { context } = useApiContext();
  const { session, organizationHeaders, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
                query: { limit: 100, ...(cursor ? { cursor } : {}) },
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
