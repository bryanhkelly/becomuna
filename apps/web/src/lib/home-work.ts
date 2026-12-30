import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { localDaysRange, type HomeTask } from './home-tasks.js';
import { useUnreadNotificationCount } from './notifications.js';
import { isPersonalContext } from './personal-context.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The person's own calendar for the days around today. */
export function useHomeCalendar(before: number, after: number) {
  const { client, session, scopeKey } = useScopedSdk();
  const range = localDaysRange(new Date(), before, after);
  const query = useOptionalSdkQuery(
    isPersonalContext(session),
    `${scopeKey}:home-calendar:${range.startsAt}:${range.endsAt}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/calendar', {
              signal,
              params: {
                query: { ...range, limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal, maxPages: 4 },
      ),
  );
  return { ...query, range };
}

/** Unread notifications, which can need anyone. */
export function usePersonalTasks() {
  const unread = useUnreadNotificationCount();
  const tasks: HomeTask[] = unread.unread
    ? [
        {
          id: 'notifications',
          title: `${unread.unread} unread notification${unread.unread === 1 ? '' : 's'}`,
          actionLabel: 'Open notifications',
          actionAllowed: true,
          href: '/notifications',
        },
      ]
    : [];
  return { tasks, reads: [unread] as const };
}

/** Field trips the person or the learners they support are invited to. */
export function useHomeFieldTrips() {
  const { client, headers, scopeKey, session } = useScopedSdk();
  return useOptionalSdkQuery(
    isPersonalContext(session),
    `${scopeKey}:home-field-trips`,
    async (signal) =>
      unwrap(await client.GET('/api/v1/me/field-trips', { headers, signal })),
  );
}
