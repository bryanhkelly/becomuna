import {
  PersonalEventHistoryPage as PersonalEventHistoryView,
  PersonalEventsPage as PersonalEventsView,
  type PersonalEventHistoryPageProps,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** The paged registration list's props, read from `/api/v1/me/events`. */
function usePersonalEventHistory(): PersonalEventHistoryPageProps {
  const { client, session, scopeKey } = useScopedSdk();
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  const events = useSdkQuery(
    `${scopeKey}:personal-event-history:${cursor ?? 'first'}`,
    async (signal) => {
      if (!isPersonalContext(session)) {
        throw new Error('Restore your own account context.');
      }
      return unwrap(
        await client.GET('/api/v1/me/events', {
          signal,
          params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
        }),
      );
    },
  );
  const nextCursor = events.data?.nextCursor;
  return {
    history: queryView(events, 'Loading your event history.'),
    items: (events.data?.items ?? []).map((item) => ({
      id: item.id,
      title: item.title,
      organizationName: item.organizationName,
      organizationHref: organizationRecordLink(item.organizationId).href,
      registrationLabel: item.registrationState.replaceAll('_', ' '),
      eventLabel: item.eventState.replaceAll('_', ' '),
      startsAt: item.startsAt,
      startsLabel: formatDateTime(item.startsAt, { timeZone: item.timezone }),
      endsAt: item.endsAt,
      endsLabel: formatDateTime(item.endsAt, { timeZone: item.timezone }),
      timezone: item.timezone,
    })),
    onRetry: () => void events.refetch(),
    page: cursors.length,
    canGoPrevious: !events.loading && cursors.length > 1,
    canGoNext: !events.loading && Boolean(nextCursor),
    onPrevious: () => setCursors((current) => current.slice(0, -1)),
    onNext: () => {
      if (nextCursor && !cursors.includes(nextCursor)) {
        setCursors((current) => [...current, nextCursor]);
      }
    },
  };
}

/** The person's linked event registrations, also shown on My Activity. */
export function PersonalEventHistory() {
  return <PersonalEventHistoryView {...usePersonalEventHistory()} />;
}

export function PersonalEventsPage() {
  const { session } = useSession();
  return isPersonalContext(session) ? (
    <PersonalEvents />
  ) : (
    <PersonalEventsView
      frameId="main-content"
      personalContext={false}
      history={{ kind: 'ready' }}
      items={[]}
      page={1}
      canGoPrevious={false}
      canGoNext={false}
      onPrevious={() => {}}
      onNext={() => {}}
    />
  );
}

function PersonalEvents() {
  return (
    <PersonalEventsView
      frameId="main-content"
      personalContext
      {...usePersonalEventHistory()}
    />
  );
}
