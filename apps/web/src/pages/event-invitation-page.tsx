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
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { publicApi, unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import {
  calendarFileName,
  calendarOccurrence,
  downloadCalendar,
} from '../lib/calendar-download.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const replies = [
  { value: 'accepted', label: 'Accept', saved: 'You accepted.' },
  { value: 'tentative', label: 'Maybe', saved: 'You answered maybe.' },
  { value: 'declined', label: 'Decline', saved: 'You declined.' },
] as const;

/**
 * Public page behind the link in an invitation email. The guest needs no
 * account. Opening it changes nothing; only a button answers, so link
 * scanners cannot.
 */
export function EventInvitationPage() {
  const { token: tokenParam = '' } = useParams();
  const token = decodeUuidPathParam(tokenParam);
  const query = useSdkQuery(
    `event-invitation:${token ?? 'invalid'}`,
    async (signal) => {
      if (!token) return null;
      const result = await publicApi().GET(
        '/api/v1/public/event-invitations/{token}',
        { params: { path: { token } }, signal, cache: 'no-store' },
      );
      return result.response.status === 404 ? null : unwrap(result);
    },
  );
  const reply = useSdkMutation<unknown>();
  const [changing, setChanging] = useState(false);
  const event = query.data;
  const answer = replies.find((item) => item.value === event?.responseState);

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <QueryState
        loading={query.loading ? 'Loading this invitation.' : undefined}
        error={query.error ? 'This invitation could not be loaded.' : undefined}
        onRetry={() => void query.refetch()}
        isEmpty={!query.loading && !event}
        empty={
          <EmptyState
            title="This invitation is no longer available"
            kind="records"
          />
        }
      >
        {event && token ? (
          <>
            <PageHeader
              subtitle={
                event.organizerName
                  ? `${event.organizerName} invited you`
                  : 'You are invited'
              }
              title={event.title}
            />
            <section className="page-stack">
              {event.state === 'cancelled' ? (
                <Notice tone="attention">This event was cancelled.</Notice>
              ) : !event.canRespond ? (
                <Notice tone="info">This event has ended.</Notice>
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
                  ...(event.locationName
                    ? [{ label: 'Location', value: event.locationName }]
                    : []),
                  ...(event.organizationName
                    ? [{ label: 'Organization', value: event.organizationName }]
                    : []),
                  ...(event.meetingUrl
                    ? [
                        {
                          label: 'Online meeting',
                          value: (
                            <a
                              href={event.meetingUrl}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              Join the meeting
                            </a>
                          ),
                        },
                      ]
                    : []),
                ]}
              />
              {reply.error ? (
                <Notice tone="danger" announcement="assertive">
                  {requestErrorMessage(
                    reply.error,
                    'Your answer was not saved. Try again.',
                  )}
                </Notice>
              ) : null}
              {answer && !changing ? (
                <Notice tone="success" announcement="polite">
                  {answer.saved}
                </Notice>
              ) : null}
              {event.canRespond ? (
                <div className="action-row">
                  {answer && !changing ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setChanging(true)}
                    >
                      Change your answer
                    </Button>
                  ) : (
                    replies.map((item) => (
                      <Button
                        key={item.value}
                        type="button"
                        variant={
                          item.value === 'accepted' ? undefined : 'outline'
                        }
                        disabled={reply.pending}
                        onClick={() =>
                          void reply.execute(
                            async () =>
                              unwrap(
                                await publicApi().PUT(
                                  '/api/v1/public/event-invitations/{token}/response',
                                  {
                                    params: { path: { token } },
                                    body: { response: item.value },
                                  },
                                ),
                              ),
                            {
                              intent: item.value,
                              refresh: [query.refetch],
                              onAccepted: () => setChanging(false),
                            },
                          )
                        }
                      >
                        {item.label}
                      </Button>
                    ))
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      downloadCalendar(calendarFileName(event.title), [
                        calendarOccurrence({ ...event, id: event.eventId }),
                      ])
                    }
                  >
                    Add to calendar
                  </Button>
                </div>
              ) : null}
              <p>
                <Link to={`/unsubscribe/invitations/${token}`}>
                  Stop invitation email
                </Link>
              </p>
            </section>
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
