import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Where one of the organization's curriculum opens. */
export function curriculumPath(courseId: string) {
  return `/curriculum/${encodeURIComponent(courseId)}`;
}

/** Where new curriculum is authored. */
export const curriculumCreatePath = '/curriculum/new';

const stateLabels: Record<string, string> = {
  draft: 'Draft',
  published: 'Published',
  retired: 'Retired',
};

export function curriculumStateLabel(state: string) {
  return stateLabels[state] ?? state;
}

const stateTones = {
  draft: 'neutral',
  published: 'success',
  retired: 'attention',
} as const;

/** The card status for a curriculum lifecycle state. */
export function curriculumStatus(state: string) {
  return {
    label: curriculumStateLabel(state),
    tone: stateTones[state as keyof typeof stateTones] ?? 'neutral',
  };
}

/** The curriculum the selected organization publishes, newest work first. */
export function useOrganizationCurriculum(search: string) {
  const { client, organizationHeaders, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  const term = search.trim();
  return useSdkQuery(
    `${scopeKey}:organization-curriculum:${organizationId}:${term}`,
    async (signal) => {
      if (!organizationId) return { items: [], complete: true };
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/curriculum',
              {
                headers: organizationHeaders,
                signal,
                params: {
                  path: { organizationId },
                  query: {
                    limit: 99,
                    ...(term ? { search: term } : {}),
                    ...(cursor ? { cursor } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 4, signal },
      );
    },
  );
}

/** One of the organization's curriculum, its versions, units and adoptions. */
export function useCurriculumRecord(courseId: string) {
  const { client, organizationHeaders, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  return useSdkQuery(
    `${scopeKey}:organization-curriculum-record:${organizationId}:${courseId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/curriculum/{courseId}',
          {
            headers: organizationHeaders,
            signal,
            params: { path: { organizationId, courseId } },
          },
        ),
      ),
  );
}

/** How one of the organization's curriculum is used. */
export function useCurriculumMeasures(courseId: string) {
  const { client, organizationHeaders, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  return useSdkQuery(
    `${scopeKey}:organization-curriculum-measures:${organizationId}:${courseId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/curriculum/{courseId}/measures',
          {
            headers: organizationHeaders,
            signal,
            params: { path: { organizationId, courseId } },
          },
        ),
      ),
  );
}
