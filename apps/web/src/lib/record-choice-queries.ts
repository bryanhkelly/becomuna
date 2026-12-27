import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { choicesPath, type RecordChoiceKind } from './record-choices.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Records of one kind, listed rather than searched. */
export function useRecordChoices(
  organizationId: string,
  kind: RecordChoiceKind,
  enabled = true,
) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:record-choice-list:${organizationId}:${kind}:${enabled}`,
    async (signal) =>
      enabled && organizationId
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(choicesPath, {
                  headers: { 'x-becomuna-organization': organizationId },
                  signal,
                  params: {
                    path: { organizationId },
                    query: { kind, limit: 99, ...(cursor ? { cursor } : {}) },
                  },
                }),
              ),
            { maxPages: 5, signal },
          )
        : { items: [], complete: true, nextCursor: null },
  );
}
