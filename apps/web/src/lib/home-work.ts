import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import {
  assignmentTasks,
  localDaysRange,
  type HomeTask,
} from './home-tasks.js';
import type { Submission } from './learner-data.js';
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

/** Unread notifications and offered roles, which can need anyone. */
export function usePersonalTasks() {
  const { client, session, scopeKey } = useScopedSdk();
  const unread = useUnreadNotificationCount();
  const invitations = useOptionalSdkQuery(
    isPersonalContext(session),
    `${scopeKey}:pending-roles:home`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/role-invitations', {
          signal,
          params: { query: { limit: 25 } },
        }),
      ),
  );
  const tasks: HomeTask[] = [
    ...(invitations.data?.items ?? []).map((item) => ({
      id: `role:${item.assignmentId}`,
      title: `Accept your role: ${item.roleName}`,
      description: item.organizationName,
      actionLabel: 'Review invitation',
      actionAllowed: true,
      href: '/me/role-invitation',
    })),
    ...(unread.unread
      ? [
          {
            id: 'notifications',
            title: `${unread.unread} unread notification${unread.unread === 1 ? '' : 's'}`,
            actionLabel: 'Open notifications',
            actionAllowed: true,
            href: '/notifications',
          },
        ]
      : []),
  ];
  return { tasks, reads: [unread, invitations] as const };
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

/** Assignments due in the two weeks either side of today, not yet submitted. */
export function useAssignmentTasks() {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const calendar = useHomeCalendar(14, 14);
  const operationId = session?.workspace.operationId;
  const organizationId = session?.workspace.organizationId;
  const due = (calendar.data?.items ?? []).filter(
    (item) =>
      item.source === 'due' &&
      item.organizationId === organizationId &&
      (!operationId || item.operationId === operationId),
  );
  const classIds = [
    ...new Set(due.flatMap((item) => (item.sourceId ? [item.sourceId] : []))),
  ].sort();
  const history = useOptionalSdkQuery(
    classIds.length > 0,
    `${scopeKey}:home-submissions:${classIds.join(',')}`,
    async (signal) =>
      new Map(
        await Promise.all(
          classIds.map(
            async (classId) =>
              [
                classId,
                await iterateCollection<Submission>(
                  async (cursor) =>
                    unwrap(
                      await client.GET(
                        '/api/v1/classes/{classId}/my-submissions',
                        {
                          headers,
                          signal,
                          params: {
                            path: { classId },
                            query: { limit: 50, ...(cursor ? { cursor } : {}) },
                          },
                        },
                      ),
                    ),
                  { maxPages: 4, signal },
                ),
              ] as const,
          ),
        ),
      ),
  );
  const ready = !classIds.length || history.data || history.error != null;
  return {
    tasks: ready
      ? assignmentTasks(due, history.data ?? new Map(), Date.now())
      : [],
    reads: [calendar, ...(classIds.length ? [history] : [])] as const,
  };
}
