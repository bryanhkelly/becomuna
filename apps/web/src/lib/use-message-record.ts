import { apiHeaders, unwrap } from './api.js';
import type { MessageRecordRef } from './message-records.js';
import { canUseMessages } from './private-messages.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The record, and whom the reader may write to about it. */
export function useMessageRecord(record: MessageRecordRef | undefined) {
  const { client, context, scopeKey, session } = useScopedSdk();
  const enabled = Boolean(record) && canUseMessages(session);
  return useSdkQuery(
    `${scopeKey}:message-record:${enabled}:${record?.kind ?? ''}:${record?.id ?? ''}`,
    async (signal) =>
      record && enabled
        ? unwrap(
            await client.GET('/api/v1/me/message-records/{kind}/{recordId}', {
              headers: apiHeaders(context),
              signal,
              params: { path: { kind: record.kind, recordId: record.id } },
            }),
          )
        : null,
  );
}
