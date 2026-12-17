import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  Button,
  EmptyState,
  Link,
  Notice,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  StatusBadge,
} from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useSession } from '../lib/session.js';

const responses = [
  ['accepted', 'Accept'],
  ['tentative', 'Tentative'],
  ['declined', 'Decline'],
] as const;

function responseLabel(value: string) {
  if (value === 'accepted') return 'Accepted';
  if (value === 'declined') return 'Declined';
  if (value === 'tentative') return 'Tentative';
  if (value === 'invited') return 'Invited';
  return value.replaceAll('_', ' ');
}

export function PersonalCalendarEventPage() {
  const { eventId: eventParam } = useParams();
  const eventId = eventParam ? decodeUuidPathParam(eventParam) : null;
  const { client, scopeKey } = useScopedSdk();
  const { session } = useSession();
  const appointment = useSdkQuery(
    `${scopeKey}:personal-calendar-event:${eventId ?? 'invalid'}`,
    async (signal) => {
      if (!isPersonalContext(session) || !eventId) {
        throw new Error('Appointment unavailable.');
      }
      return unwrap(
        await client.GET('/api/v1/me/calendar/events/{eventId}', {
          signal,
          params: { path: { eventId } },
        }),
      );
    },
  );
  const reply = useSdkMutation<typeof appointment.data>();
  const event = appointment.data;
  const self = event?.participants.find(
    (participant) => participant.personId === session?.actor.personId,
  );
  const open =
    event?.state === 'scheduled' &&
    Number.isFinite(Date.parse(event.endsAt)) &&
    Date.parse(event.endsAt) > Date.now();
  const canReply = self?.role === 'invitee' && open;

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal account"
        title={event?.title ?? 'Appointment'}
        subtitle="A personal appointment. This record is not a community event and it is not attendance."
        actions={
          <Button asChild variant="outline">
            <RouterLink to="/me/calendar">Back to My Calendar</RouterLink>
          </Button>
        }
      />
      {!isPersonalContext(session) ? (
        <Notice tone="info">
          Switch to your own account context to see this appointment.
        </Notice>
      ) : (
        <QueryState
          loading={
            appointment.loading ? 'Loading this appointment.' : undefined
          }
          error={
            appointment.error instanceof Error
              ? appointment.error.message
              : undefined
          }
          onRetry={() => void appointment.refetch()}
          isEmpty={!appointment.loading && !event}
          empty={<EmptyState title="Appointment unavailable" />}
        >
          {event ? (
            <section className="page-stack">
              <RecordFacts
                items={[
                  { label: 'Type', value: 'Personal appointment' },
                  {
                    label: 'Status',
                    value: event.state.replaceAll('_', ' '),
                  },
                  {
                    label: 'Organization',
                    value: (
                      <Link asChild variant="standalone">
                        <RouterLink
                          to={organizationRecordLink(event.organizationId).href}
                        >
                          {event.organizationName}
                        </RouterLink>
                      </Link>
                    ),
                  },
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
                  {
                    label: 'Your response',
                    value: self ? responseLabel(self.responseState) : 'Hidden',
                  },
                ]}
              />
              {canReply ? (
                <div className="action-row" role="group" aria-label="Reply">
                  {responses.map(([value, label]) => (
                    <Button
                      key={value}
                      type="button"
                      variant={
                        self.responseState === value ? 'secondary' : 'outline'
                      }
                      aria-pressed={self.responseState === value}
                      disabled={reply.pending}
                      onClick={() => {
                        if (!eventId) return;
                        void reply.execute(
                          async () =>
                            unwrap(
                              await client.PUT(
                                '/api/v1/me/calendar/events/{eventId}/response',
                                {
                                  params: { path: { eventId } },
                                  body: { response: value },
                                },
                              ),
                            ),
                          {
                            intent: `${eventId}:${value}`,
                            refresh: [appointment.refetch],
                          },
                        );
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              ) : null}
              {reply.error instanceof Error ? (
                <Notice tone="attention">{reply.error.message}</Notice>
              ) : null}
              {reply.refreshError instanceof Error ? (
                <Notice tone="attention">
                  The response was saved. Refresh the appointment to see the
                  current participants.
                </Notice>
              ) : null}
              <h2>Participants</h2>
              <ul className="workspace-list">
                {event.participants.map((participant) => (
                  <li key={participant.id}>
                    <strong>{participant.personName}</strong>
                    <StatusBadge>
                      {participant.role === 'organizer'
                        ? 'Organizer'
                        : 'Invitee'}
                    </StatusBadge>
                    <small>{responseLabel(participant.responseState)}</small>
                    {participant.respondedAt ? (
                      <time dateTime={participant.respondedAt}>
                        {formatDateTime(participant.respondedAt, {
                          timeZone: event.timezone,
                        })}
                      </time>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </QueryState>
      )}
    </PageFrame>
  );
}
