import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { recordPath } from './record-routes.js';
import { groupOfferingsByProgram } from './program-offering-groups.js';

/** Where one program opens. */
export function programPath(programId: string) {
  return recordPath({ kind: 'program', programId });
}

const programStates = {
  draft: { label: 'Draft', tone: 'neutral' },
  active: { label: 'Active', tone: 'success' },
  published: { label: 'Published', tone: 'success' },
  retired: { label: 'Retired', tone: 'attention' },
} as const;

/** The card status for a program lifecycle state. */
export function programStatus(status: string) {
  return (
    programStates[status as keyof typeof programStates] ?? {
      label: status,
      tone: 'neutral' as const,
    }
  );
}

/**
 * The programs the selected organization publishes, with their offerings.
 * The overview combines bounded collections; individual programs have their own read.
 */
export function useOrganizationPrograms() {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  return useSdkQuery(
    `${scopeKey}:organization-programs:${organizationId}`,
    async (signal) => {
      const [programs, offerings] = await Promise.all([
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET('/api/v1/programs', {
                headers,
                signal,
                params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
              }),
            ),
          { maxPages: 5, signal },
        ),
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET('/api/v1/offerings', {
                headers,
                signal,
                params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
              }),
            ),
          { maxPages: 5, signal },
        ),
      ]);
      const own = programs.items.filter(
        (program) => !organizationId || program.publisherId === organizationId,
      );
      const grouped = groupOfferingsByProgram(offerings.items);
      return {
        items: own.map((program) => ({
          ...program,
          offerings: grouped.get(program.id) ?? [],
        })),
        complete: programs.complete && offerings.complete,
        offeringsComplete: offerings.complete,
      };
    },
  );
}

export type OrganizationProgram = NonNullable<
  ReturnType<typeof useOrganizationPrograms>['data']
>['items'][number];

/** One of the organization's programs with its Classes and measures. */
export function useOrganizationProgram(programId: string) {
  const { client, organizationHeaders, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  return useSdkQuery(
    `${scopeKey}:organization-program:${organizationId}:${programId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/programs/{programId}',
          {
            headers: organizationHeaders,
            signal,
            params: { path: { organizationId, programId } },
          },
        ),
      ),
  );
}
