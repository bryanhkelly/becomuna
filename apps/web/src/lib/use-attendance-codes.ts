import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The school's codes. Marking still works by state when they cannot load. */
export function useAttendanceCodes(operationId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:attendance-codes:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-office/attendance-codes', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ).items,
  );
}
