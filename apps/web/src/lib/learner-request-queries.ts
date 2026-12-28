import { unwrap } from './api.js';
import type { LearnerRequests, RequestFilter } from './learner-requests.js';
import { defineSdkResource } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const requests = defineSdkResource<[string, string, string], LearnerRequests>(
  'learner-requests',
);

export function useLearnerRequests(filter: RequestFilter) {
  const { client, headers, scopeKey } = useScopedSdk();
  return requests.use(
    scopeKey,
    [filter.classId ?? '', filter.operationId ?? '', filter.learnerId ?? ''],
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/learner-requests', {
          headers,
          signal,
          params: { query: filter },
        }),
      ),
  );
}
