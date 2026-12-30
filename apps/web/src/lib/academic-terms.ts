import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { schoolCalendarRange } from './school-calendar.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** A program's terms from the past year on, named with their school year. */
export function useAcademicTermOptions(operationId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  const range = schoolCalendarRange();
  return useSdkQuery(
    `${scopeKey}:academic-term-options:${operationId || 'none'}:${range.from}`,
    async (signal) => {
      if (!operationId) return [];
      const { items } = unwrap(
        await client.GET('/api/v1/school-calendar', {
          headers,
          signal,
          params: { query: { operationId, ...range } },
        }),
      );
      const years = new Map(
        items
          .filter((item) => item.kind === 'year')
          .map((item) => [item.id, item.name]),
      );
      return items
        .filter((item) => item.kind === 'term')
        .map((item) => ({
          value: item.id,
          label: [years.get(item.parentId ?? ''), item.name]
            .filter(Boolean)
            .join(', '),
        }));
    },
  );
}
