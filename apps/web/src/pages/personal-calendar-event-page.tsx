import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  ActionDialog,
  Button,
  EmptyState,
  Link,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  QueryState,
  RecordFacts,
  StatusBadge,
} from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { formText, OperationForm } from '../components/operation-form.js';
import { MeetingLinkPanel } from '../components/meeting-link-panel.js';
import { unwrap } from '../lib/api.js';
import {
  calendarFileName,
  calendarOccurrence,
  downloadCalendar,
} from '../lib/calendar-download.js';
import { isPersonalContext } from '../lib/personal-context.js';
import {
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { seriesLabel } from '../lib/calendar-series.js';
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
  const series = useSdkQuery(
    `${scopeKey}:personal-calendar-event-series:${eventId ?? 'invalid'}`,
    async (signal) => {
      if (!isPersonalContext(session) || !eventId) return null;
      const result = await client.GET(
        '/api/v1/me/calendar/events/{eventId}/series',
        { signal, params: { path: { eventId } } },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const seriesCancellation = useSdkMutation<{ cancelled: number }>();
  const [confirmSeriesCancel, setConfirmSeriesCancel] = useState(false);
  const reply = useSdkMutation<typeof appointment.data>();
  const cancellation = useSdkMutation<typeof appointment.data>();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const event = appointment.data;
  const self = event?.participants.find(
    (participant) => participant.personId === session?.actor.personId,
  );
  const open =
    event?.state === 'scheduled' &&
    Number.isFinite(Date.parse(event.endsAt)) &&
    Date.parse(event.endsAt) > Date.now();
  const canReply = self?.role === 'invitee' && open;
  const canManage =
    open && event?.organizerPersonId === session?.actor.personId;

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
                  ...(series.data
                    ? [
                        {
                          label: 'Repeats',
                          value: seriesLabel(series.data),
                        },
                      ]
                    : []),
                  {
                    label: 'Your response',
                    value: self ? responseLabel(self.responseState) : 'Hidden',
                  },
                ]}
              />
              {open ? (
                <div className="action-row">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      downloadCalendar(calendarFileName(event.title), [
                        calendarOccurrence(event),
                      ])
                    }
                  >
                    Add to calendar
                  </Button>
                </div>
              ) : null}
              {eventId ? (
                <MeetingLinkPanel eventId={eventId} open={open} />
              ) : null}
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
              {canManage && eventId ? (
                <Panel
                  title="Change appointment"
                  description="Times are in your local time. Moving the time asks invitees to answer again."
                >
                  <OperationForm
                    draftKey={`${eventId}:${event.startsAt}:${event.endsAt}:${event.title}`}
                    fields={[
                      {
                        name: 'title',
                        label: 'Title',
                        required: true,
                        initialValue: event.title,
                      },
                      {
                        name: 'start',
                        label: 'Start (local time)',
                        type: 'datetime-local',
                        required: true,
                        initialValue: localDateTimeInput(event.startsAt),
                      },
                      {
                        name: 'end',
                        label: 'End (local time)',
                        type: 'datetime-local',
                        required: true,
                        initialValue: localDateTimeInput(event.endsAt),
                      },
                      ...(series.data && series.data.scheduledFollowing > 1
                        ? [
                            {
                              name: 'scope',
                              label: 'Apply to',
                              description:
                                'Later appointments keep their place in the pattern at the new time.',
                              type: 'select' as const,
                              initialValue: 'this',
                              options: [
                                { value: 'this', label: 'This appointment' },
                                {
                                  value: 'following',
                                  label: `This and following (${series.data.scheduledFollowing})`,
                                },
                              ],
                            },
                          ]
                        : []),
                    ]}
                    submitLabel="Save changes"
                    successLabel="Appointment updated."
                    refresh={[appointment.refetch, series.refetch]}
                    onSubmit={async (values) =>
                      values['scope'] === 'following'
                        ? unwrap(
                            await client.POST(
                              '/api/v1/me/calendar/events/{eventId}/series-change',
                              {
                                params: { path: { eventId } },
                                body: {
                                  title: formText(values['title']),
                                  startsAt: localDateTimeInstant(
                                    values['start'],
                                  ),
                                  endsAt: localDateTimeInstant(values['end']),
                                },
                              },
                            ),
                          )
                        : unwrap(
                            await client.POST(
                              '/api/v1/me/calendar/events/{eventId}/change',
                              {
                                params: { path: { eventId } },
                                body: {
                                  expectedStartsAt: event.startsAt,
                                  expectedEndsAt: event.endsAt,
                                  title: formText(values['title']),
                                  startsAt: localDateTimeInstant(
                                    values['start'],
                                  ),
                                  endsAt: localDateTimeInstant(values['end']),
                                },
                              },
                            ),
                          )
                    }
                  />
                  <div className="action-row">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={cancellation.pending}
                      onClick={() => setConfirmCancel(true)}
                    >
                      Cancel appointment
                    </Button>
                    {series.data && series.data.scheduledFollowing > 1 ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={seriesCancellation.pending}
                        onClick={() => setConfirmSeriesCancel(true)}
                      >
                        Cancel this and following
                      </Button>
                    ) : null}
                  </div>
                </Panel>
              ) : null}
              <ActionDialog
                open={confirmCancel}
                title="Cancel this appointment?"
                description="The appointment stays on each participant's calendar as cancelled."
                confirmLabel="Cancel appointment"
                destructive
                pending={cancellation.pending}
                onConfirm={() => {
                  if (!eventId) return;
                  void cancellation.execute(
                    async () =>
                      unwrap(
                        await client.POST(
                          '/api/v1/me/calendar/events/{eventId}/cancellation',
                          { params: { path: { eventId } } },
                        ),
                      ),
                    {
                      intent: `${eventId}:cancel`,
                      refresh: [appointment.refetch],
                      onAccepted: () => setConfirmCancel(false),
                    },
                  );
                }}
                onClose={() => setConfirmCancel(false)}
              >
                {cancellation.error instanceof Error ? (
                  <Notice tone="danger">{cancellation.error.message}</Notice>
                ) : null}
              </ActionDialog>
              <ActionDialog
                open={confirmSeriesCancel}
                title="Cancel this and following appointments?"
                description={`${series.data?.scheduledFollowing ?? 0} scheduled appointments from this one onward are cancelled. Earlier appointments are unchanged.`}
                confirmLabel="Cancel appointments"
                destructive
                pending={seriesCancellation.pending}
                onConfirm={() => {
                  if (!eventId) return;
                  void seriesCancellation.execute(
                    async () =>
                      unwrap(
                        await client.POST(
                          '/api/v1/me/calendar/events/{eventId}/series-cancellation',
                          { params: { path: { eventId } } },
                        ),
                      ),
                    {
                      intent: `${eventId}:cancel-following`,
                      refresh: [appointment.refetch, series.refetch],
                      onAccepted: () => setConfirmSeriesCancel(false),
                    },
                  );
                }}
                onClose={() => setConfirmSeriesCancel(false)}
              >
                {seriesCancellation.error instanceof Error ? (
                  <Notice tone="danger">
                    {seriesCancellation.error.message}
                  </Notice>
                ) : null}
              </ActionDialog>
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
