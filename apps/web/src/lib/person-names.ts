import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useDirectoryOrganization } from './directory-organization.js';
import { personHref } from './person-record.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const empty: ReadonlyMap<string, string> = new Map();

/**
 * Display names for people, read once from the organization directory.
 * Pass the organization from `useDirectoryOrganization`: without directory
 * access there is no organization and the map is empty, so callers keep
 * showing the identifier. People beyond the loaded pages also keep it.
 */
export function usePersonNames(
  organizationId: string | undefined,
  roleCode?: string,
): ReadonlyMap<string, string> {
  const { client, scopeKey } = useScopedSdk();
  const names = useSdkQuery(
    `${scopeKey}:person-names:${organizationId ?? ''}:${roleCode ?? ''}`,
    async (signal) => {
      if (!organizationId) return empty;
      const read = (state?: 'former') =>
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET(
                '/api/v1/organizations/{organizationId}/person-directory',
                {
                  headers: { 'x-becomuna-organization': organizationId },
                  signal,
                  params: {
                    path: { organizationId },
                    query: {
                      limit: 99,
                      ...(roleCode ? { roleCode } : {}),
                      ...(state ? { state } : {}),
                      ...(cursor ? { cursor } : {}),
                    },
                  },
                },
              ),
            ),
          { maxPages: 10, signal },
        );
      // Attendance and records keep naming learners who have left.
      const [current, former] = await Promise.all([read(), read('former')]);
      const map = new Map<string, string>();
      for (const person of [...current.items, ...former.items]) {
        if (!map.has(person.personId))
          map.set(
            person.personId,
            `${person.givenName} ${person.familyName}`.trim(),
          );
      }
      return map;
    },
  );
  return names.data ?? empty;
}

/**
 * The organization to open someone's page in, or undefined when the viewer
 * has no page to open: it opens for people with a role in the organization and
 * for learners it enrolled, when the viewer may see them.
 */
export function usePersonPageOrganization(): (
  personId: string,
) => string | undefined {
  const organizationId = useDirectoryOrganization();
  const names = usePersonNames(organizationId);
  return (personId) => (names.has(personId) ? organizationId : undefined);
}

/** The people the viewer's classes, sessions, family and work connect them to. */
export function useMyPeople() {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:me:people`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/people', { signal })),
  );
}

export function usePersonHref(): (personId: string) => string | undefined {
  const recordOrganization = usePersonPageOrganization();
  const people = useMyPeople();
  return (personId) =>
    personHref({
      personId,
      recordOrganizationId: recordOrganization(personId),
      inMyPeople: Boolean(
        people.data?.circles.some((circle) =>
          circle.people.some((person) => person.personId === personId),
        ),
      ),
    });
}
