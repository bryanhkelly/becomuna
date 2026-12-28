import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import type {
  LearnerRequest,
  LearnerRequests,
  RequestFilter,
} from './learner-requests.js';
import { defineSdkResource } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const requests = defineSdkResource<
  [string, string, string],
  {
    schools: LearnerRequests['schools'];
    items: LearnerRequest[];
    complete: boolean;
  }
>('learner-requests');

export function useLearnerRequests(filter: RequestFilter) {
  const { client, headers, scopeKey } = useScopedSdk();
  return requests.use(
    scopeKey,
    [filter.classId ?? '', filter.operationId ?? '', filter.learnerId ?? ''],
    async (signal) => {
      let schools: LearnerRequests['schools'] = [];
      const collection = await iterateCollection(
        async (cursor) => {
          const page = unwrap(
            await client.GET('/api/v1/learner-requests', {
              headers,
              signal,
              params: {
                query: { ...filter, limit: 100, ...(cursor ? { cursor } : {}) },
              },
            }),
          );
          if (!cursor) schools = page.schools;
          return page;
        },
        { signal },
      );
      return {
        schools,
        items: collection.items,
        complete: collection.complete,
      };
    },
  );
}
