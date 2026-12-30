import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The school's codes for why a student left. */
export function useExitCodes(operationId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:exit-codes:${operationId}`, async (signal) =>
    operationId
      ? unwrap(
          await client.GET('/api/v1/school-office/exit-codes', {
            headers,
            signal,
            params: { query: { operationId } },
          }),
        ).items
      : [],
  );
}
