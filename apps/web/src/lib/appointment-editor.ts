import { formText } from '../components/operation-form.js';
import { unwrap } from './api.js';
import type { OperationField } from './operation-draft.js';
import { usePageForm } from './page-form.js';
import {
  calendarTimeErrors,
  localDateTimeInput,
  localDateTimeInstant,
} from './personal-calendar.js';
import { isPersonalContext } from './personal-context.js';
import {
  invalidateSdkQuery,
  invalidateSdkResource,
  scopedResourceKey,
  useSdkQuery,
} from './query.js';
import { useSession } from './session.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useSdkMutation } from './use-sdk-mutation.js';

export type AppointmentReply = 'accepted' | 'tentative' | 'declined';

/** The reply a participant gave, as people read it. */
export function appointmentResponseLabel(value: string) {
  if (value === 'accepted') return 'Accepted';
  if (value === 'declined') return 'Declined';
  if (value === 'tentative') return 'Maybe';
  if (value === 'invited') return 'Awaiting reply';
  return value.replaceAll('_', ' ');
}

const accountCalendar = 'account-calendar';

/** The person's own calendar between two days, as the calendar page reads it. */
export const accountCalendarKey = (
  scopeKey: string,
  personal: boolean,
  from: string,
  to: string,
) => scopedResourceKey(scopeKey, accountCalendar, [personal, from, to]);

/** Rereads the calendar on screen after an appointment was added elsewhere. */
export const refreshAccountCalendar = (scopeKey: string) =>
  invalidateSdkResource(scopeKey, accountCalendar);

const appointmentKey = (scopeKey: string, eventId: string) =>
  `${scopeKey}:personal-calendar-event:${eventId}`;

/** Rereads one appointment wherever it is shown. */
export const refreshAppointment = (scopeKey: string, eventId: string) =>
  invalidateSdkQuery(appointmentKey(scopeKey, eventId));

/** One appointment of the person's own; the same read wherever it is shown. */
export function useAppointment(eventId: string | null) {
  const { client, scopeKey } = useScopedSdk();
  const personal = isPersonalContext(useSession().session);
  return useSdkQuery(
    appointmentKey(scopeKey, eventId ?? 'invalid'),
    async (signal) => {
      if (!personal || !eventId) throw new Error('Appointment unavailable.');
      return unwrap(
        await client.GET('/api/v1/me/calendar/events/{eventId}', {
          signal,
          params: { path: { eventId } },
        }),
      );
    },
  );
}

/** The repeating appointment one date belongs to, or null when it does not. */
export function useAppointmentSeries(eventId: string | null) {
  const { client, scopeKey } = useScopedSdk();
  const personal = isPersonalContext(useSession().session);
  return useSdkQuery(
    `${scopeKey}:personal-calendar-event-series:${eventId ?? 'invalid'}`,
    async (signal) => {
      if (!personal || !eventId) return null;
      const result = await client.GET(
        '/api/v1/me/calendar/events/{eventId}/series',
        { signal, params: { path: { eventId } } },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
}

/**
 * One personal appointment as the person sees it, with the commands they may
 * use on it: change, cancel and reply. The appointment page and the calendar's
 * event panel share it, so an appointment behaves the same wherever it opens.
 * `eventId` null reads nothing.
 */
export function useAppointmentEditor(eventId: string | null) {
  const { client } = useScopedSdk();
  const { session } = useSession();
  const personal = isPersonalContext(session);
  const appointment = useAppointment(eventId);
  const series = useAppointmentSeries(eventId);
  const seriesCancellation = useSdkMutation<{ cancelled: number }>();
  const reply = useSdkMutation<typeof appointment.data>();
  const cancellation = useSdkMutation<typeof appointment.data>();
  const change = useSdkMutation<unknown>();
  const event = appointment.data;
  const self = event?.participants.find(
    (participant) => participant.personId === session?.actor.personId,
  );
  const scheduled = event?.state === 'scheduled';
  // Replies and "Add to calendar" are for appointments still to come.
  const open =
    scheduled &&
    Number.isFinite(Date.parse(event.endsAt)) &&
    Date.parse(event.endsAt) > Date.now();
  const canReply = self?.role === 'invitee' && open;
  // The organizer may correct or cancel an appointment at any time, including
  // after it ended, as in other calendars.
  const canManage = Boolean(
    scheduled &&
    eventId &&
    event?.organizerPersonId === session?.actor.personId,
  );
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
      label: 'Starts',
      type: 'datetime-local',
      required: true,
      initialValue: event ? localDateTimeInput(event.startsAt) : '',
      validate: (value) =>
        calendarTimeErrors(
          value,
          undefined,
          event ? localDateTimeInput(event.startsAt) : undefined,
        ).start,
    },
    {
      name: 'end',
      label: 'Ends',
      type: 'datetime-local',
      required: true,
      initialValue: event ? localDateTimeInput(event.endsAt) : '',
      validate: (value, values) =>
        calendarTimeErrors(values['start'], value).end,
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

  function saveChange(refresh: readonly (() => Promise<void>)[] = []) {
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
      { refresh: [appointment.refetch, series.refetch, ...refresh] },
    );
  }

  function respond(
    value: AppointmentReply,
    refresh: readonly (() => Promise<void>)[] = [],
  ) {
    if (!eventId) return;
    void reply.execute(
      async () =>
        unwrap(
          await client.PUT('/api/v1/me/calendar/events/{eventId}/response', {
            params: { path: { eventId } },
            body: { response: value },
          }),
        ),
      {
        intent: `${eventId}:${value}`,
        refresh: [appointment.refetch, ...refresh],
      },
    );
  }

  function cancel(refresh: readonly (() => Promise<void>)[] = []) {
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
        refresh: [appointment.refetch, ...refresh],
      },
    );
  }

  function cancelFollowing(refresh: readonly (() => Promise<void>)[] = []) {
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
        refresh: [appointment.refetch, series.refetch, ...refresh],
      },
    );
  }

  return {
    personal,
    appointment,
    series,
    event,
    self,
    open: Boolean(open),
    canReply: Boolean(canReply),
    canManage,
    following,
    form,
    draft: {
      title: formText(form.values.title),
      start: formText(form.values.start),
      end: formText(form.values.end),
      scope:
        form.values.scope === 'following'
          ? ('following' as const)
          : ('this' as const),
    },
    change,
    saveChange,
    reply,
    respond,
    cancellation,
    cancel,
    seriesCancellation,
    cancelFollowing,
  };
}
