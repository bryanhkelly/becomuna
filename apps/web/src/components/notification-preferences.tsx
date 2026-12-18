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
 * category and off until turned on. Push follows the same classes on browsers
 * where the person turned it on. Each optional choice is a
 * `communication_preferences` row for the email or push channel and its
 * purpose.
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

  const choices = useMemo(() => {
    const byChannel = {
      email: new Map<string, { id: string; on: boolean }>(),
      push: new Map<string, { id: string; on: boolean }>(),
    };
    for (const choice of saved.data?.items ?? [])
      if (choice.channel === 'email' || choice.channel === 'push')
        byChannel[choice.channel].set(choice.purpose, {
          id: choice.id,
          on: choice.state === 'opted_in',
        });
    return byChannel;
  }, [saved.data]);

  const rows = useMemo(
    () => notificationPreferenceRows(choices.email, choices.push),
    [choices],
  );

  // One control changes at a time; save the channel whose state changed.
  function change(categoryId: string, channelIds: readonly string[]) {
    const purpose = rows.purposeOf.get(categoryId);
    const row = rows.items.find((item) => item.id === categoryId);
    if (!purpose || !row) return;
    const channel = (['email', 'push'] as const).find(
      (id) =>
        row.channels.some((option) => option.id === id && !option.mandatory) &&
        channelIds.includes(id) !== row.enabled.includes(id),
    );
    if (!channel) return;
    const state = channelIds.includes(channel) ? 'opted_in' : 'opted_out';
    const existing = choices[channel].get(purpose);
    void mutation.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.PUT('/api/v1/me/channel-choices', {
            body: {
              id: existing?.id ?? idempotencyKey,
              channel,
              purpose,
              state,
            },
          }),
        ),
      {
        intent: `${channel}:${purpose}:${state}`,
        refresh: [saved.refetch],
      },
    );
  }

  return (
    <Panel
      title="Notification preferences"
      description="In-app notifications are always on. Receipts, records and account email are always sent; email for things that need your attention is on unless you turn it off; email for updates and messages is off until you turn it on. Push reaches browsers where you turned it on below."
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
