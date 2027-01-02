import { timeZoneLabel } from '../lib/calendar-time.js';
import { useAddressName } from '../lib/use-address-name.js';
import {
  ActionDialog,
  Button,
  Notice,
  Panel,
  RecordList,
  RecordRow,
} from '@becomuna/brentwood';
import { EventProfilePage } from '@becomuna/brentwood/pages';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { guestStatus } from '../lib/event-guest-text.js';
import { useEventGuests } from '../lib/event-guests.js';
import { InviteePicker, type Invitee } from '../components/invitee-picker.js';
import { MeetingHostPicker } from '../components/meeting-host-picker.js';
import { MutationNotice } from '../components/mutation-notice.js';
import { formText, OperationForm } from '../components/operation-form.js';
import {
  EventOnlineMeeting,
  EventOnlineSettings,
  eventOnlineLabel,
  eventVideoAudience,
} from '../components/event-online.js';
import {
  EventOnlineNotice,
  useEventMeeting,
} from '../components/event-video.js';
import { EventVideoParticipantList } from '../components/event-video-participant-list.js';
import { useEventOnline } from '../lib/use-event-online.js';
import { useMeetingRecording } from '../lib/use-meeting-recording.js';
import {
  EventRecordingList,
  eventVideoRecording,
} from '../components/event-recording.js';
import { unwrap } from '../lib/api.js';
import { seriesLabel } from '../lib/calendar-series.js';
import {
  calendarFileName,
  calendarOccurrence,
  downloadCalendar,
} from '../lib/calendar-download.js';
import {
  formatDateTime,
  formatDateTimeRange,
  viewerTimeZone,
} from '../lib/format.js';
import {
  eventPurposeLabel,
  eventStatus,
  eventVisibilities,
  eventVisibilityLabel,
} from '../lib/organization-events.js';
import {
  calendarTimeErrors,
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { isAccessRefusal, requestErrorMessage } from '../lib/api-error.js';
import { FavoriteButton } from '../components/favorite-button.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { useUrlChoice } from '../lib/url-state.js';

const eventTabs = [
  'overview',
  'agenda',
  'hosts',
  'registrations',
  'resources',
  'updates',
  'online',
] as const;

type Visibility = 'public' | 'members' | 'invited';

function inviteeAnswer(state: string | null): string {
  if (state === 'accepted') return 'accepted';
  if (state === 'declined') return 'declined';
  if (state === 'tentative') return 'maybe';
  return 'no answer yet';
}

export function OrganizationEventPage() {
  const { eventId: eventParam } = useParams();
  const eventId = eventParam ? decodeUuidPathParam(eventParam) : null;
  const { client, scopeKey } = useScopedSdk();
  const [tab, selectTab] = useUrlChoice('view', eventTabs, 'overview');
  const setTab = (id: string) =>
    selectTab(eventTabs.find((item) => item === id) ?? 'overview');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const query = useSdkQuery(
    `${scopeKey}:organization-event:${eventId ?? 'invalid'}`,
    async (signal) => {
      if (!eventId) throw new Error('Event unavailable.');
      return unwrap(
        await client.GET('/api/v1/organization-events/{eventId}', {
          signal,
          params: { path: { eventId } },
        }),
      );
    },
  );
  const rooms = useSdkQuery(
    `${scopeKey}:organization-event-rooms:${eventId ?? ''}:${query.data?.startsAt ?? ''}:${query.data?.endsAt ?? ''}`,
    async (signal) => {
      const current = query.data;
      if (!eventId || !current) return [];
      return unwrap(
        await client.GET('/api/v1/organization-events/rooms', {
          signal,
          params: {
            query: {
              operationId: current.operationId,
              startsAt: current.startsAt,
              endsAt: current.endsAt,
              eventId,
            },
          },
        }),
      ).items;
    },
  );
  const invitees = useSdkQuery(
    `${scopeKey}:organization-event-invitees:${eventId ?? 'invalid'}`,
    async (signal) => {
      if (!eventId) return [];
      return unwrap(
        await client.GET('/api/v1/organization-events/{eventId}/invitees', {
          signal,
          params: { path: { eventId } },
        }),
      ).items;
    },
  );
  const registrations = useSdkQuery(
    `${scopeKey}:organization-event-registrations:${eventId ?? 'invalid'}`,
    async (signal) => {
      if (!eventId) return [];
      return unwrap(
        await client.GET(
          '/api/v1/organization-events/{eventId}/registrations',
          {
            signal,
            params: { path: { eventId } },
          },
        ),
      ).items;
    },
  );
  const invitation = useSdkMutation<unknown>();
  const guests = useEventGuests(eventId, invitees.refetch);
  function changeInvitees(next: Invitee[]) {
    if (!eventId) return;
    const current = invitees.data ?? [];
    const added = next.find(
      (person) => !current.some((item) => item.personId === person.personId),
    );
    const removed = current.find(
      (item) => !next.some((person) => person.personId === item.personId),
    );
    const target = added ?? removed;
    if (!target) return;
    const path = { params: { path: { eventId, personId: target.personId } } };
    void invitation.execute(
      async () =>
        unwrap(
          added
            ? await client.PUT(
                '/api/v1/organization-events/{eventId}/invitees/{personId}',
                path,
              )
            : await client.DELETE(
                '/api/v1/organization-events/{eventId}/invitees/{personId}',
                path,
              ),
        ),
      {
        intent: `${eventId}:${added ? 'invite' : 'remove'}:${target.personId}`,
        refresh: [invitees.refetch],
      },
    );
  }
  const currentRoom = rooms.data?.find(
    (room) => room.spaceId === query.data?.spaceId,
  );
  const publication = useSdkMutation<typeof query.data>();
  const cancellation = useSdkMutation<typeof query.data>();
  const seriesCancellation = useSdkMutation<{ cancelled: number }>();
  const [confirmSeriesCancel, setConfirmSeriesCancel] = useState(false);
  const series = useSdkQuery(
    `${scopeKey}:organization-event-series:${eventId ?? 'invalid'}`,
    async (signal) => {
      if (!eventId) return null;
      const result = await client.GET(
        '/api/v1/organization-events/{eventId}/series',
        { signal, params: { path: { eventId } } },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const event = query.data;
  useAddressName(eventId, event?.title);
  const shortcut =
    event && eventId ? { kind: 'event' as const, id: eventId } : undefined;
  useRecordRecentDestination(useRecentDestinationScope(), shortcut);
  const open =
    event?.state === 'scheduled' && Date.parse(event.endsAt) > Date.now();
  const online = useEventOnline(event?.calendarEventId ?? null);
  const meeting = useEventMeeting(event?.title ?? 'Event', online);
  const recording = useMeetingRecording(
    event?.calendarEventId
      ? { kind: 'event', eventId: event.calendarEventId }
      : null,
    online.mode === 'native',
    Boolean(online.video?.canManage),
  );
  // Organizers configure the online meeting until the event ends.
  const configuresOnline =
    open && Boolean(online.video?.canManage || online.link?.canEdit);
  // Who hosts the online meeting; organizers change it on the Online tab.
  const host = useSdkQuery(
    `${scopeKey}:organization-event-meeting-host:${eventId ?? 'invalid'}:${configuresOnline ? 'on' : 'off'}`,
    async (signal) => {
      if (!eventId || !configuresOnline) return null;
      const result = await client.GET(
        '/api/v1/organization-events/{eventId}/meeting-host',
        { signal, params: { path: { eventId } } },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const hostChange = useSdkMutation<unknown>();
  const start = event ? new Date(event.startsAt) : undefined;

  const state = query.loading
    ? ({ kind: 'loading' } as const)
    : query.error instanceof Error || !event
      ? ({
          kind: isAccessRefusal(query.error) ? 'restricted' : 'error',
          message:
            query.error == null
              ? 'Event unavailable.'
              : requestErrorMessage(query.error, 'Event unavailable.'),
        } as const)
      : ({
          kind: 'ready',
          record: {
            name: event.title,
            subtitle: eventPurposeLabel(event.purpose),
            ...(start
              ? {
                  date: {
                    month: new Intl.DateTimeFormat(undefined, {
                      month: 'short',
                      timeZone: event.timezone,
                    }).format(start),
                    day: new Intl.DateTimeFormat(undefined, {
                      day: 'numeric',
                      timeZone: event.timezone,
                    }).format(start),
                  },
                }
              : {}),
            status: eventStatus(event),
            ...(event.description ? { description: event.description } : {}),
            facts: [
              {
                label: 'Starts',
                value: formatDateTime(event.startsAt, {
                  timeZone: event.timezone,
                  dateStyle: 'full',
                }),
              },
              {
                label: 'Ends',
                value: formatDateTime(event.endsAt, {
                  timeZone: event.timezone,
                  dateStyle: 'full',
                }),
              },
              { label: 'Time zone', value: timeZoneLabel(event.timezone) },
              // Saved as the event's zone, read in the organizer's own.
              ...(event.timezone === viewerTimeZone()
                ? []
                : [
                    {
                      label: 'Your time',
                      value: formatDateTimeRange(event.startsAt, event.endsAt),
                    },
                  ]),
              ...(series.data
                ? [
                    {
                      label: 'Repeats',
                      value: seriesLabel(series.data, 'event'),
                    },
                  ]
                : []),
              {
                label: 'Who can see it',
                value: eventVisibilityLabel(event.visibility),
              },
              {
                label: 'Invitees',
                value: invitees.data
                  ? `${invitees.data.length + guests.guests.length} invited, ${
                      [...invitees.data, ...guests.guests].filter(
                        (invitee) => invitee.responseState === 'accepted',
                      ).length
                    } accepted`
                  : 'Loading',
              },
              {
                label: 'Room',
                value: event.spaceId
                  ? currentRoom
                    ? `${currentRoom.name}, ${currentRoom.siteName}`
                    : 'Reserved'
                  : online.mode === 'none'
                    ? 'No room'
                    : 'None, online only',
              },
              { label: 'Online', value: eventOnlineLabel(online.mode) },
            ],
          },
        } as const);

  const actions = (
    <>
      <Button asChild variant="outline">
        <RouterLink to="/calendar">Calendar</RouterLink>
      </Button>
      <FavoriteButton record={shortcut} />
      {event && open && event.publicationState === 'draft' ? (
        <Button
          type="button"
          disabled={publication.pending}
          onClick={() => {
            if (!eventId) return;
            void publication.execute(
              async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/organization-events/{eventId}/publication',
                    {
                      params: { path: { eventId } },
                      body: { expectedRevision: event.revision },
                    },
                  ),
                ),
              {
                intent: `${eventId}:publish:${event.revision}`,
                refresh: [query.refetch],
              },
            );
          }}
        >
          Publish
        </Button>
      ) : null}
      {event && open && event.publicationState === 'published' ? (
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
      ) : null}
      {event && open ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => setConfirmCancel(true)}
        >
          Cancel event
        </Button>
      ) : null}
    </>
  );

  const overviewContent =
    event && eventId ? (
      <>
        {publication.error instanceof Error ? (
          <Notice tone="attention">{publication.error.message}</Notice>
        ) : null}
        <EventOnlineMeeting
          mode={online.mode}
          video={online.video}
          link={online.link}
          open={open}
          pending={online.change.pending}
          requestCredential={online.requestCredential}
          meeting={meeting}
          onRequestAdmission={online.requestAdmission}
          {...(configuresOnline ? { onSetUp: () => setTab('online') } : {})}
          recording={eventVideoRecording(recording)}
          notice={<EventOnlineNotice online={online} />}
        />
        {open ? (
          <>
            <Panel
              title="Edit details"
              description="Changes apply to the current version of the event."
            >
              <OperationForm
                draftKey={`${eventId}:details:${event.revision}`}
                fields={[
                  {
                    name: 'title',
                    label: 'Title',
                    required: true,
                    initialValue: event.title,
                  },
                  {
                    name: 'visibility',
                    label: 'Who can see it',
                    type: 'select',
                    required: true,
                    initialValue: event.visibility,
                    options: eventVisibilities.map(([value, label]) => ({
                      value,
                      label,
                    })),
                  },
                  {
                    name: 'description',
                    label: 'Description',
                    type: 'textarea',
                    initialValue: event.description ?? '',
                  },
                ]}
                submitLabel="Save details"
                successLabel="Event updated."
                refresh={[query.refetch]}
                onSubmit={async (values) => {
                  const description = formText(values.description).trim();
                  return unwrap(
                    await client.POST(
                      '/api/v1/organization-events/{eventId}/revision',
                      {
                        params: { path: { eventId } },
                        body: {
                          expectedRevision: event.revision,
                          title: formText(values.title),
                          description: description || null,
                          visibility: formText(values.visibility) as Visibility,
                        },
                      },
                    ),
                  );
                }}
              />
            </Panel>
            <Panel
              title="Invitees"
              description={
                event.publicationState === 'published'
                  ? 'Each new invitee is told now. People outside Becomuna get an email they can answer without an account.'
                  : 'Invitees are notified when you publish the event.'
              }
            >
              {invitees.error instanceof Error ? (
                <Notice tone="attention">{invitees.error.message}</Notice>
              ) : null}
              {invitation.error instanceof Error ? (
                <Notice tone="danger">{invitation.error.message}</Notice>
              ) : null}
              {guests.error instanceof Error ? (
                <Notice tone="danger">{guests.error.message}</Notice>
              ) : null}
              <InviteePicker
                operationId={event.operationId}
                value={(invitees.data ?? []).map((person) => ({
                  personId: person.personId,
                  displayName: `${person.displayName} (${inviteeAnswer(person.responseState)})`,
                }))}
                onChange={changeInvitees}
                guests={guests.guests.map((guest) => ({
                  key: guest.id,
                  email: guest.email,
                  status: guestStatus(guest),
                }))}
                onInviteEmail={guests.invite}
                onRemoveGuest={guests.remove}
                disabled={
                  invitees.loading || invitation.pending || guests.pending
                }
              />
            </Panel>
            <Panel
              title="Registrations"
              description="People who registered for this event. Invitations stay in the invitee list."
            >
              {registrations.error instanceof Error ? (
                <Notice tone="attention">{registrations.error.message}</Notice>
              ) : null}
              <RecordList
                label="Registrations"
                empty="No one has registered yet."
              >
                {(registrations.data ?? []).map((person) => (
                  <RecordRow
                    key={person.participantId}
                    title={person.displayName}
                    detail="Registered"
                  />
                ))}
              </RecordList>
            </Panel>
            <Panel
              title="Room"
              description="Rooms that are free for the event's current times."
            >
              {rooms.error instanceof Error ? (
                <Notice tone="attention">{rooms.error.message}</Notice>
              ) : null}
              <OperationForm
                draftKey={`${eventId}:room:${event.spaceId ?? ''}:${event.startsAt}:${event.endsAt}:${rooms.data?.length ?? 0}`}
                fields={[
                  {
                    name: 'space',
                    label: 'Room',
                    type: 'select',
                    initialValue: event.spaceId ?? '',
                    options: [
                      { value: '', label: 'No room' },
                      ...(rooms.data ?? [])
                        .filter(
                          (room) =>
                            (!event.siteId || room.siteId === event.siteId) &&
                            (room.available || room.spaceId === event.spaceId),
                        )
                        .map((room) => ({
                          value: room.spaceId,
                          label: `${room.name}, ${room.siteName}${room.capacity ? ` (${room.capacity} people)` : ''}`,
                        })),
                    ],
                  },
                ]}
                submitLabel="Save room"
                successLabel="Room updated."
                refresh={[query.refetch, rooms.refetch]}
                onSubmit={async (values) => {
                  const space = formText(values.space);
                  return unwrap(
                    await client.POST(
                      '/api/v1/organization-events/{eventId}/reschedule',
                      {
                        params: { path: { eventId } },
                        body: {
                          expectedStart: event.startsAt,
                          expectedEnd: event.endsAt,
                          startsAt: event.startsAt,
                          endsAt: event.endsAt,
                          spaceId: space || null,
                        },
                      },
                    ),
                  );
                }}
              />
            </Panel>
            <Panel
              title="Reschedule"
              description={`Times are in ${timeZoneLabel(event.timezone)}, the event's own. A reserved room moves with the event when it is free.`}
            >
              <OperationForm
                draftKey={`${eventId}:times:${event.startsAt}:${event.endsAt}`}
                fields={[
                  {
                    name: 'start',
                    label: 'Start',
                    type: 'datetime-local',
                    required: true,
                    initialValue: localDateTimeInput(
                      event.startsAt,
                      event.timezone,
                    ),
                    validate: (value) =>
                      calendarTimeErrors(
                        value,
                        undefined,
                        localDateTimeInput(event.startsAt, event.timezone),
                        event.timezone,
                      ).start,
                  },
                  {
                    name: 'end',
                    label: 'End',
                    type: 'datetime-local',
                    required: true,
                    initialValue: localDateTimeInput(
                      event.endsAt,
                      event.timezone,
                    ),
                    validate: (value, values) =>
                      calendarTimeErrors(
                        values['start'],
                        value,
                        undefined,
                        event.timezone,
                      ).end,
                  },
                ]}
                submitLabel="Reschedule"
                successLabel="Event rescheduled."
                refresh={[query.refetch, rooms.refetch]}
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/organization-events/{eventId}/reschedule',
                      {
                        params: { path: { eventId } },
                        body: {
                          expectedStart: event.startsAt,
                          expectedEnd: event.endsAt,
                          startsAt: localDateTimeInstant(
                            values.start,
                            event.timezone,
                          ),
                          endsAt: localDateTimeInstant(
                            values.end,
                            event.timezone,
                          ),
                          spaceId: event.spaceId ?? null,
                        },
                      },
                    ),
                  )
                }
              />
            </Panel>
            {series.data && series.data.scheduledFollowing > 1 ? (
              <Panel
                title="This and following"
                description={`Applies to this event and the ${series.data.scheduledFollowing - 1} later scheduled events in the series. Each keeps its place in the pattern at the new time, in ${timeZoneLabel(event.timezone)}.`}
              >
                <OperationForm
                  draftKey={`${eventId}:series:${event.revision}:${event.startsAt}`}
                  fields={[
                    {
                      name: 'title',
                      label: 'Title',
                      required: true,
                      initialValue: event.title,
                    },
                    {
                      name: 'description',
                      label: 'Description',
                      type: 'textarea',
                      initialValue: event.description ?? '',
                    },
                    {
                      name: 'start',
                      label: 'Start',
                      type: 'datetime-local',
                      required: true,
                      initialValue: localDateTimeInput(
                        event.startsAt,
                        event.timezone,
                      ),
                      validate: (value) =>
                        calendarTimeErrors(
                          value,
                          undefined,
                          localDateTimeInput(event.startsAt, event.timezone),
                          event.timezone,
                        ).start,
                    },
                    {
                      name: 'end',
                      label: 'End',
                      type: 'datetime-local',
                      required: true,
                      initialValue: localDateTimeInput(
                        event.endsAt,
                        event.timezone,
                      ),
                      validate: (value, values) =>
                        calendarTimeErrors(
                          values['start'],
                          value,
                          undefined,
                          event.timezone,
                        ).end,
                    },
                  ]}
                  submitLabel="Change this and following"
                  successLabel="Events changed."
                  refresh={[query.refetch, series.refetch, rooms.refetch]}
                  onSubmit={async (values) => {
                    const description = formText(values['description']).trim();
                    return unwrap(
                      await client.POST(
                        '/api/v1/organization-events/{eventId}/series-change',
                        {
                          params: { path: { eventId } },
                          body: {
                            title: formText(values['title']),
                            description: description || null,
                            startsAt: localDateTimeInstant(
                              values['start'],
                              event.timezone,
                            ),
                            endsAt: localDateTimeInstant(
                              values['end'],
                              event.timezone,
                            ),
                          },
                        },
                      ),
                    );
                  }}
                />
                <div className="action-row">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={seriesCancellation.pending}
                    onClick={() => setConfirmSeriesCancel(true)}
                  >
                    Cancel this and following
                  </Button>
                </div>
              </Panel>
            ) : null}
          </>
        ) : null}
        <ActionDialog
          open={confirmSeriesCancel}
          title="Cancel this and following events?"
          description="This event and every later scheduled event in the series are cancelled, and reserved rooms are released."
          confirmLabel="Cancel events"
          destructive
          pending={seriesCancellation.pending}
          onConfirm={() => {
            void seriesCancellation.execute(
              async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/organization-events/{eventId}/series-cancellation',
                    { params: { path: { eventId } } },
                  ),
                ),
              {
                intent: `${eventId}:series-cancel`,
                refresh: [query.refetch, series.refetch],
                onAccepted: () => setConfirmSeriesCancel(false),
              },
            );
          }}
          onClose={() => setConfirmSeriesCancel(false)}
        >
          {seriesCancellation.error instanceof Error ? (
            <Notice tone="danger">{seriesCancellation.error.message}</Notice>
          ) : null}
        </ActionDialog>
        <ActionDialog
          open={confirmCancel}
          title="Cancel this event?"
          description="The event leaves every calendar and any reserved room is released."
          confirmLabel="Cancel event"
          destructive
          pending={cancellation.pending}
          onConfirm={() => {
            void cancellation.execute(
              async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/organization-events/{eventId}/cancellation',
                    {
                      params: { path: { eventId } },
                      body: { expectedRevision: event.revision },
                    },
                  ),
                ),
              {
                intent: `${eventId}:cancel:${event.revision}`,
                refresh: [query.refetch],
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
      </>
    ) : undefined;

  return (
    <EventProfilePage
      state={state}
      selectedTab={tab}
      onTabChange={setTab}
      actions={actions}
      overviewContent={overviewContent}
      {...(event && configuresOnline
        ? {
            additionalTabs: [
              {
                id: 'online',
                label: 'Online',
                content: (
                  <EventOnlineSettings
                    mode={online.mode}
                    video={online.video}
                    link={online.link}
                    audience={eventVideoAudience(event.visibility)}
                    pending={online.change.pending}
                    onChoose={online.choose}
                    onSetAdmission={online.setAdmission}
                    recording={eventVideoRecording(recording)}
                    recordings={
                      recording.recordings ? (
                        <EventRecordingList
                          recordings={recording.recordings}
                          pending={recording.change.pending}
                          onDownload={recording.download}
                        />
                      ) : null
                    }
                    participants={
                      online.participants ? (
                        <EventVideoParticipantList
                          participants={online.participants}
                          pending={online.change.pending}
                          onDecide={online.decide}
                          onMute={online.mute}
                          onAttendance={online.attendance}
                        />
                      ) : null
                    }
                    meetingHost={
                      <>
                        {host.data && event ? (
                          <MeetingHostPicker
                            operationId={event.operationId}
                            value={host.data}
                            disabled={hostChange.pending}
                            description="The host runs the online meeting like an organizer and is who a host-only recording records. Search people who take part by name."
                            onChange={(next) => {
                              if (
                                !eventId ||
                                next.personId === host.data?.personId
                              )
                                return;
                              void hostChange.execute(
                                async () =>
                                  unwrap(
                                    await client.PUT(
                                      '/api/v1/organization-events/{eventId}/meeting-host',
                                      {
                                        params: { path: { eventId } },
                                        body: { personId: next.personId },
                                      },
                                    ),
                                  ),
                                {
                                  intent: `${eventId}:meeting-host:${next.personId}`,
                                  refresh: [host.refetch, recording.refresh],
                                },
                              );
                            }}
                          />
                        ) : null}
                        <MutationNotice
                          error={hostChange.error}
                          refreshError={hostChange.refreshError}
                          accepted={null}
                        />
                      </>
                    }
                    notice={<EventOnlineNotice online={online} />}
                  />
                ),
              },
            ],
          }
        : {})}
      onRetry={() => void query.refetch()}
    />
  );
}
