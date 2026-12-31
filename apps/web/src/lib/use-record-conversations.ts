import { unwrap } from './api.js';
import type { MessageRecordRef } from './message-records.js';
import { canUseMessages } from './private-messages.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The conversations about a record that the reader takes part in. */
export function useRecordConversations(record: MessageRecordRef) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const enabled = canUseMessages(session);
  return useSdkQuery(
    `${scopeKey}:record-conversations:${enabled}:${record.kind}:${record.id}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(
              '/api/v1/me/message-records/{kind}/{recordId}/conversations',
              {
                headers,
                signal,
                params: { path: { kind: record.kind, recordId: record.id } },
              },
            ),
          )
        : null,
  );
}
