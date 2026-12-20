import { PersonalCalendarEventPage as PersonalCalendarEventView } from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { MeetingLinkPanel } from '../components/meeting-link-panel.js';
import { formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import {
  calendarFileName,
  calendarOccurrence,
  downloadCalendar,
} from '../lib/calendar-download.js';
import { seriesLabel } from '../lib/calendar-series.js';
import { formatDateTime } from '../lib/format.js';
import type { OperationField } from '../lib/operation-draft.js';
import { usePageForm } from '../lib/page-form.js';
import { commandState, queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import {
  appointmentRelationKinds,
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useParams } from 'react-router-dom';

function responseLabel(value: string) {
  if (value === 'accepted') return 'Accepted';
  if (value === 'declined') return 'Declined';
  if (value === 'tentative') return 'Tentative';
  if (value === 'invited') return 'Invited';
  return value.replaceAll('_', ' ');
}

/** The view shows these messages as they were; it adds nothing on success. */
function replyState(reply: { error: unknown; refreshError: unknown }) {
  if (reply.error instanceof Error)
    return { kind: 'failed' as const, detail: reply.error.message };
  if (reply.refreshError instanceof Error)
    return {
      kind: 'accepted' as const,
      detail:
        'The response was saved. Refresh the appointment to see the current participants.',
    };
  return { kind: 'idle' as const };
}

/** Failures keep the raw server message, as the confirmation dialogs showed it. */
function dialogState(
  mutation: Parameters<typeof commandState>[0],
  accepted: string,
) {
  const state = commandState(mutation, accepted);
  return state.kind === 'failed' && mutation.error instanceof Error
    ? { kind: 'failed' as const, detail: mutation.error.message }
    : state;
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
  const reply = useSdkMutation<typeof appointment.data>();
  const cancellation = useSdkMutation<typeof appointment.data>();
  const change = useSdkMutation<unknown>();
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
  const following = series.data?.scheduledFollowing ?? 0;

  const fields: OperationField<'title' | 'start' | 'end' | 'scope'>[] = [
    {
      name: 'title',
      label: 'Title',
      required: true,
      initialValue: event?.title ?? '',
    },
    {
      name: 'start',
      label: 'Start (local time)',
      type: 'datetime-local',
      required: true,
      initialValue: event ? localDateTimeInput(event.startsAt) : '',
    },
    {
      name: 'end',
      label: 'End (local time)',
      type: 'datetime-local',
      required: true,
      initialValue: event ? localDateTimeInput(event.endsAt) : '',
    },
    {
      // Offered only when the series has later appointments; otherwise 'this'.
      name: 'scope',
      label: 'Apply to',
      type: 'select',
      initialValue: 'this',
      options: [
        { value: 'this', label: 'This appointment' },
        { value: 'following', label: 'This and following' },
      ],
    },
  ];
  const form = usePageForm(
    fields,
    change,
    event
      ? `${eventId}:${event.startsAt}:${event.endsAt}:${event.title}`
      : 'loading',
  );

  function saveChange() {
    if (change.pending || !event || !eventId || !form.validate()) return;
    const values = form.values;
    void change.execute(
      async () =>
        values['scope'] === 'following'
          ? unwrap(
              await client.POST(
                '/api/v1/me/calendar/events/{eventId}/series-change',
                {
                  params: { path: { eventId } },
                  body: {
                    title: formText(values['title']),
                    startsAt: localDateTimeInstant(values['start']),
                    endsAt: localDateTimeInstant(values['end']),
                  },
                },
              ),
            )
          : unwrap(
              await client.POST('/api/v1/me/calendar/events/{eventId}/change', {
                params: { path: { eventId } },
                body: {
                  expectedStartsAt: event.startsAt,
                  expectedEndsAt: event.endsAt,
                  title: formText(values['title']),
                  startsAt: localDateTimeInstant(values['start']),
                  endsAt: localDateTimeInstant(values['end']),
                },
              }),
            ),
      { refresh: [appointment.refetch, series.refetch] },
    );
  }

  return (
    <PersonalCalendarEventView
      frameId="main-content"
      calendarHref="/calendar"
      personalContext={isPersonalContext(session)}
      appointment={queryView(appointment, 'Loading this appointment.')}
      {...(event
        ? {
            event: {
              title: event.title,
              statusLabel: event.state.replaceAll('_', ' '),
              ...(event.organizationName
                ? { organizationName: event.organizationName }
                : {}),
              ...(event.organizationId
                ? {
                    organizationHref: organizationRecordLink(
                      event.organizationId,
                    ).href,
                  }
                : {}),
              ...(event.relatedTo && event.relatedTo.kind !== 'organization'
                ? {
                    related: {
                      kindLabel: appointmentRelationKinds[event.relatedTo.kind],
                      label: event.relatedTo.label,
                    },
                  }
                : {}),
              startsAt: event.startsAt,
              startsLabel: formatDateTime(event.startsAt, {
                timeZone: event.timezone,
                dateStyle: 'full',
              }),
              endsAt: event.endsAt,
              endsLabel: formatDateTime(event.endsAt, {
                timeZone: event.timezone,
                dateStyle: 'full',
              }),
              timezone: event.timezone,
              ...(series.data
                ? { repeatsLabel: seriesLabel(series.data) }
                : {}),
              ...(self
                ? { yourResponseLabel: responseLabel(self.responseState) }
                : {}),
              participants: event.participants.map((participant) => ({
                id: participant.id,
                name: participant.personName,
                role:
                  participant.role === 'organizer' ? 'organizer' : 'invitee',
                responseLabel: responseLabel(participant.responseState),
                ...(participant.respondedAt
                  ? {
                      respondedAt: participant.respondedAt,
                      respondedLabel: formatDateTime(participant.respondedAt, {
                        timeZone: event.timezone,
                      }),
                    }
                  : {}),
              })),
            },
          }
        : {})}
      onRetry={() => void appointment.refetch()}
      open={open}
      onAddToCalendar={() => {
        if (event)
          downloadCalendar(calendarFileName(event.title), [
            calendarOccurrence(event),
          ]);
      }}
      meetingLink={
        eventId ? <MeetingLinkPanel eventId={eventId} open={open} /> : null
      }
      canReply={canReply}
      {...(self
        ? {
            currentResponse:
              self.responseState === 'accepted' ||
              self.responseState === 'tentative' ||
              self.responseState === 'declined'
                ? self.responseState
                : 'invited',
          }
        : {})}
      reply={reply.pending ? { kind: 'pending' } : replyState(reply)}
      onReply={(value) => {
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
      canManage={Boolean(canManage && eventId)}
      followingCount={following}
      draft={{
        title: formText(form.values.title),
        start: formText(form.values.start),
        end: formText(form.values.end),
        scope: form.values.scope === 'following' ? 'following' : 'this',
      }}
      onDraftChange={(next) => form.update(next)}
      draftErrors={form.errors}
      dirty={form.dirty}
      change={commandState(change, 'Appointment updated.')}
      onSaveChange={saveChange}
      cancellation={dialogState(cancellation, 'Appointment cancelled.')}
      onCancel={() => {
        if (!eventId) return;
        void cancellation.execute(
          async () =>
            unwrap(
              await client.POST(
                '/api/v1/me/calendar/events/{eventId}/cancellation',
                { params: { path: { eventId } } },
              ),
            ),
          { intent: `${eventId}:cancel`, refresh: [appointment.refetch] },
        );
      }}
      seriesCancellation={dialogState(
        seriesCancellation,
        'Appointments cancelled.',
      )}
      onCancelFollowing={() => {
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
          },
        );
      }}
    />
  );
}
