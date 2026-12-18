import {
  Notice,
  NotificationPreferenceFields,
  Panel,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useMemo } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { notificationPreferenceRows } from '../lib/notification-preference-rows.js';
import { MutationNotice } from './mutation-notice.js';

/**
 * Channel choices by message class (docs/engineering/NOTIFICATION-CHANNEL-STANDARD.md).
 * In-app notifications are always on. Email for security, emergency and
 * transactional classes is always sent; email for things that need attention
 * is on unless the `alerts` choice is turned off; activity email is per
 * category and off until turned on. Each optional choice is a
 * `communication_preferences` row for the email channel and its purpose.
 */
export function NotificationPreferences() {
  const { client, scopeKey } = useScopedSdk();
  const key = `${scopeKey}:notification-preferences`;
  const saved = useSdkQuery(key, async (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/channel-choices', {
            signal,
            params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { maxPages: 10, signal },
    ),
  );
  const mutation = useSdkMutation<unknown>();

  const emailChoices = useMemo(() => {
    const byPurpose = new Map<string, { id: string; on: boolean }>();
    for (const choice of saved.data?.items ?? [])
      if (choice.channel === 'email')
        byPurpose.set(choice.purpose, {
          id: choice.id,
          on: choice.state === 'opted_in',
        });
    return byPurpose;
  }, [saved.data]);

  const rows = useMemo(
    () => notificationPreferenceRows(emailChoices),
    [emailChoices],
  );

  function change(categoryId: string, channelIds: readonly string[]) {
    const purpose = rows.purposeOf.get(categoryId);
    if (!purpose) return;
    const state = channelIds.includes('email') ? 'opted_in' : 'opted_out';
    const existing = emailChoices.get(purpose);
    void mutation.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.PUT('/api/v1/me/channel-choices', {
            body: {
              id: existing?.id ?? idempotencyKey,
              channel: 'email',
              purpose,
              state,
            },
          }),
        ),
      { intent: `${purpose}:${state}`, refresh: [saved.refetch] },
    );
  }

  return (
    <Panel
      title="Notification preferences"
      description="In-app notifications are always on. Receipts, records and account email are always sent; email for things that need your attention is on unless you turn it off; email for updates and messages is off until you turn it on."
    >
      <NotificationPreferenceFields
        items={rows.items}
        onChange={change}
        disabled={saved.loading || mutation.pending || !saved.data}
      />
      {saved.error instanceof Error ? (
        <Notice tone="danger">
          Your preferences could not be loaded: {saved.error.message}
        </Notice>
      ) : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        accepted={mutation.accepted ? 'Preference saved.' : undefined}
      />
    </Panel>
  );
}
