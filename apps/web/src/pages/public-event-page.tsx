import { useAddressName } from '../lib/use-address-name.js';
import { useCanonicalAddress } from '../lib/use-canonical-address.js';
import {
  Button,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
} from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { Link, useParams } from 'react-router-dom';
import { publicApi, unwrap } from '../lib/api.js';
import {
  calendarFileName,
  calendarOccurrence,
  downloadCalendar,
} from '../lib/calendar-download.js';
import { formatDateTime } from '../lib/format.js';
import { eventPurposeLabel } from '../lib/organization-events.js';
import { normalizePublicHostname } from '../lib/public-website.js';
import { useSdkQuery } from '../lib/query.js';
import { applicationUrl } from '../lib/share.js';
import { EventRegistration } from '../components/event-registration.js';
import { ShareLinkActions } from '../components/share-actions.js';

/** Public view of one published organization event on a partner website. */
export function PublicEventPage() {
  const { hostname = '', eventId: eventParam = '' } = useParams();
  const normalized = normalizePublicHostname(hostname);
  const eventId = decodeUuidPathParam(eventParam);
  const client = publicApi();
  const query = useSdkQuery(
    `public-website-event:${normalized ?? ''}:${eventId ?? ''}`,
    async (signal) => {
      if (!normalized || !eventId) throw new Error('Event unavailable.');
      return unwrap(
        await client.GET(
          '/api/v1/public/websites/{hostname}/events/{eventId}',
          {
            params: { path: { hostname: normalized, eventId } },
            signal,
            cache: 'no-store',
          },
        ),
      );
    },
  );
  const event = query.data;
  useAddressName(eventId, event?.title);
  useCanonicalAddress(
    normalized && eventId && event
      ? `/public/websites/${normalized}/events/${eventId}`
      : undefined,
  );
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <QueryState
        loading={query.loading ? 'Loading this event.' : undefined}
        error={query.error ? 'This event is unavailable.' : undefined}
        onRetry={() => void query.refetch()}
        isEmpty={!query.loading && !event}
        empty={<EmptyState title="Event unavailable" kind="records" />}
      >
        {event ? (
          <>
            <PageHeader
              subtitle={eventPurposeLabel(event.purpose)}
              title={event.title}
              actions={
                normalized ? (
                  <Button asChild variant="outline">
                    <Link
                      to={`/public/websites/${encodeURIComponent(normalized)}`}
                    >
                      Back to website
                    </Link>
                  </Button>
                ) : undefined
              }
            />
            <section className="page-stack">
              {event.state === 'cancelled' ? (
                <Notice tone="attention">This event was cancelled.</Notice>
              ) : null}
              {event.description ? <p>{event.description}</p> : null}
              <RecordFacts
                items={[
                  {
                    label: 'Starts',
                    value: (
                      <time dateTime={event.startsAt}>
                        {formatDateTime(event.startsAt, {
                          timeZone: event.timezone,
                          dateStyle: 'full',
                        })}
                      </time>
                    ),
                  },
                  {
                    label: 'Ends',
                    value: (
                      <time dateTime={event.endsAt}>
                        {formatDateTime(event.endsAt, {
                          timeZone: event.timezone,
                          dateStyle: 'full',
                        })}
                      </time>
                    ),
                  },
                  { label: 'Time zone', value: event.timezone },
                  ...(event.siteName
                    ? [{ label: 'Location', value: event.siteName }]
                    : []),
                ]}
              />
              {event.state === 'scheduled' && eventId ? (
                <EventRegistration eventId={eventId} eventTitle={event.title} />
              ) : null}
              {event.state === 'scheduled' ? (
                <div className="action-row">
                  <Button
                    type="button"
                    onClick={() =>
                      downloadCalendar(calendarFileName(event.title), [
                        calendarOccurrence(event),
                      ])
                    }
                  >
                    Add to calendar
                  </Button>
                  {normalized && eventId ? (
                    <ShareLinkActions
                      url={applicationUrl(
                        `/public/websites/${encodeURIComponent(normalized)}/events/${eventId}`,
                      )}
                      title={event.title}
                      copyLabel="Copy event link"
                    />
                  ) : null}
                </div>
              ) : null}
            </section>
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
