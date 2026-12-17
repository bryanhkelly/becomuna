import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  Notice,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

export function PersonalEventHistory() {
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

  return (
    <>
      <QueryState
        loading={events.loading ? 'Loading your event history.' : undefined}
        error={events.error instanceof Error ? events.error.message : undefined}
        onRetry={() => void events.refetch()}
        isEmpty={!events.loading && events.data?.items.length === 0}
        empty={
          <EmptyState title="No linked event registrations on this page" />
        }
      >
        <ul className="workspace-list">
          {events.data?.items.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <Link to={organizationRecordLink(item.organizationId).href}>
                {item.organizationName}
              </Link>
              <StatusBadge>
                Registration: {item.registrationState.replaceAll('_', ' ')}
              </StatusBadge>
              <small>Event: {item.eventState.replaceAll('_', ' ')}</small>
              <time dateTime={item.startsAt}>
                {formatDateTime(item.startsAt, { timeZone: item.timezone })}
              </time>
              <small>
                Ends{' '}
                <time dateTime={item.endsAt}>
                  {formatDateTime(item.endsAt, { timeZone: item.timezone })}
                </time>
              </small>
              <small>{item.timezone}</small>
            </li>
          ))}
        </ul>
      </QueryState>
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          disabled={events.loading || cursors.length === 1}
          onClick={() => setCursors((current) => current.slice(0, -1))}
        >
          Previous events
        </Button>
        <span>Page {cursors.length}</span>
        <Button
          type="button"
          variant="outline"
          disabled={events.loading || !events.data?.nextCursor}
          onClick={() => {
            const next = events.data?.nextCursor;
            if (next && !cursors.includes(next)) {
              setCursors((current) => [...current, next]);
            }
          }}
        >
          Next events
        </Button>
      </div>
    </>
  );
}

export function PersonalEventsPage() {
  const { session } = useSession();
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal account"
        title="My Events"
        subtitle="Your linked community event registrations across organizations."
      />
      {isPersonalContext(session) ? (
        <PersonalEventHistory />
      ) : (
        <Notice tone="info">
          Switch to your own account context to see your event history.
        </Notice>
      )}
    </PageFrame>
  );
}
