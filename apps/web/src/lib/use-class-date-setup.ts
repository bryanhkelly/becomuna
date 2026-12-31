import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { schoolCalendarRange } from './school-calendar.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The plans of the course a class uses and its sessions to come. */
export function useClassDateSetup(classId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:class:${classId}:date-setup`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/date-setup', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
}

/** Terms that are not over, for schools that use them. */
export function useOpenTerms(operationId: string | undefined, today: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:class-date-terms:${operationId ?? 'none'}:${today}`,
    async (signal) => {
      if (!operationId) return [];
      const { items } = unwrap(
        await client.GET('/api/v1/school-calendar', {
          headers,
          signal,
          params: { query: { operationId, ...schoolCalendarRange(today) } },
        }),
      );
      return items.filter(
        (item) => item.kind === 'term' && item.endsOn >= today,
      );
    },
  );
}
