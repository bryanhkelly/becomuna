import { Panel } from '@becomuna/brentwood';
import { CalendarSubscriptionPanel } from '@becomuna/brentwood/pages';
import { unwrap } from '../lib/api.js';
import { calendarFeedAddress } from '../lib/calendar-feed.js';
import { webConfiguration } from '../lib/config.js';
import { formatDateTime } from '../lib/format.js';
import { commandState } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

/**
 * The private subscription address for external calendar apps, in Settings >
 * Calendar & scheduling. The calendar's Subscribe drawer shows the same
 * controls; both read and change `/api/v1/me/calendar/feed`.
 */
export function CalendarFeedPanel() {
  const { client, scopeKey } = useScopedSdk();
  const feed = useSdkQuery(`${scopeKey}:calendar-feed:true`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/calendar/feed', { signal })),
  );
  const createFeed = useSdkMutation<{ createdAt: string; path: string }>();
  const revokeFeed = useSdkMutation<unknown>();
  const address = createFeed.result
    ? calendarFeedAddress(createFeed.result.path, webConfiguration.apiBaseUrl)
    : undefined;
  const createFeedState = commandState(
    createFeed,
    'Subscription address created.',
  );
  const revokeFeedState = commandState(
    revokeFeed,
    'Subscription address turned off.',
  );
  return (
    <Panel
      title="Calendar subscription"
      description="See your Becomuna calendar in another calendar app."
    >
      <CalendarSubscriptionPanel
        subscription={{
          loading: feed.loading,
          ...(feed.error instanceof Error ? { error: feed.error.message } : {}),
          active: feed.data?.active === true,
          ...(feed.data?.createdAt
            ? { createdLabel: formatDateTime(feed.data.createdAt) }
            : {}),
          ...(address ? { address } : {}),
          create:
            createFeedState.kind === 'failed' &&
            createFeed.error instanceof Error
              ? { kind: 'failed', detail: createFeed.error.message }
              : createFeedState,
          revoke:
            revokeFeedState.kind === 'failed' &&
            revokeFeed.error instanceof Error
              ? { kind: 'failed', detail: revokeFeed.error.message }
              : revokeFeedState,
          onCreate: () =>
            void createFeed.execute(
              async () =>
                unwrap(await client.POST('/api/v1/me/calendar/feed', {})),
              { intent: 'calendar-feed:create', refresh: [feed.refetch] },
            ),
          onCopy: (value: string) => void navigator.clipboard?.writeText(value),
          onTurnOff: () =>
            void revokeFeed.execute(
              async () =>
                unwrap(await client.DELETE('/api/v1/me/calendar/feed', {})),
              {
                intent: 'calendar-feed:revoke',
                refresh: [feed.refetch],
                onAccepted: () => createFeed.reset(),
              },
            ),
        }}
      />
    </Panel>
  );
}
