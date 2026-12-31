import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const limit = 50;

/** One class's recent announcements, and posting or withdrawing them. */
export function useClassAnnouncements(classId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  const announcements = useSdkQuery(
    `${scopeKey}:class-announcements:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/announcements', {
          headers,
          signal,
          params: { path: { classId }, query: { limit } },
        }),
      ),
  );
  const items = announcements.data?.items ?? [];
  return {
    announcements,
    items,
    canPost: announcements.data?.canPost === true,
    incomplete: items.length >= limit,
    post: async (body: {
      title: string;
      body: string;
      sendAt?: string;
      idempotencyKey: string;
    }) =>
      unwrap(
        await client.POST('/api/v1/classes/{classId}/announcements', {
          headers,
          params: { path: { classId } },
          body,
        }),
      ),
    withdraw: async (announcementId: string) =>
      unwrap(
        await client.POST(
          '/api/v1/class-announcements/{announcementId}/withdraw',
          { headers, params: { path: { announcementId } } },
        ),
      ),
  };
}
