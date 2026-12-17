import {
  Notice,
  NotificationPreferenceFields,
  Panel,
  type NotificationPreference,
} from '@becomuna/brentwood';
import {
  defaultOnEmailPurposes,
  iterateCollection,
  marketingEmailPurpose,
  notificationEmailPurposes,
  producedNotificationCategories,
} from '@becomuna/sdk';
import { useMemo } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

const categoryDescriptions: Record<string, string> = {
  Learning:
    'Grades, attendance, enrollment, report cards and credentials for you or a learner you support.',
  Communications: 'New messages in your Class conversations.',
  Schedule:
    'Invitations, changes, cancellations and reminders for appointments, events, class sessions and conferences. Email is on unless you turn it off.',
};

const inApp = {
  id: 'in_app',
  label: 'In the app',
  description: 'Always on, so nothing that needs you is missed.',
  mandatory: true,
} as const;
const email = { id: 'email', label: 'Email' } as const;

/**
 * Per-category channel choices. In-app notifications are always on; the email
 * choice for each category is a `communication_preferences` row for the email
 * channel and that category's purpose. A category with no saved row uses its
 * default: Schedule email is on, every other category is off.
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

  const rows = useMemo(() => {
    const purposeOf = new Map<string, string>();
    const items: NotificationPreference[] = producedNotificationCategories()
      .filter((category) => Object.hasOwn(notificationEmailPurposes, category))
      .map((category) => {
        const purpose =
          notificationEmailPurposes[
            category as keyof typeof notificationEmailPurposes
          ];
        purposeOf.set(category, purpose);
        return {
          id: category,
          label: category,
          description: categoryDescriptions[category] ?? '',
          channels: [inApp, email],
          enabled:
            (emailChoices.get(purpose)?.on ??
            defaultOnEmailPurposes.has(purpose))
              ? [inApp.id, email.id]
              : [inApp.id],
        };
      });
    purposeOf.set('marketing', marketingEmailPurpose);
    items.push({
      id: 'marketing',
      label: 'News and offers',
      description:
        'Organization announcements and offers by email. An organization also needs your marketing consent before it can send them.',
      channels: [email],
      enabled: emailChoices.get(marketingEmailPurpose)?.on ? [email.id] : [],
    });
    return { items, purposeOf };
  }, [emailChoices]);

  function change(categoryId: string, channelIds: readonly string[]) {
    const purpose = rows.purposeOf.get(categoryId);
    if (!purpose) return;
    const state = channelIds.includes(email.id) ? 'opted_in' : 'opted_out';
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
      description="In-app notifications are always on. Schedule email is on unless you turn it off; email for other categories is off until you turn it on. Marketing email also needs the organization's consent."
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
