import { PersonalCalendarEventPage as PersonalCalendarEventView } from '@becomuna/brentwood/pages';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { AppointmentInvitees } from '../components/appointment-invitees.js';
import { AppointmentVideo } from '../components/appointment-video.js';
import { EventTutoring } from '../components/event-tutoring.js';
import { EventVideo } from '../components/event-video.js';
import { MeetingLinkPanel } from '../components/meeting-link-panel.js';
import {
  appointmentResponseLabel,
  useAppointmentEditor,
} from '../lib/appointment-editor.js';
import {
  calendarFileName,
  calendarOccurrence,
  downloadCalendar,
} from '../lib/calendar-download.js';
import { seriesLabel } from '../lib/calendar-series.js';
import { timeThere } from '../lib/calendar-span.js';
import { timeZoneLabel } from '../lib/calendar-time.js';
import { formatDateTime, viewerTimeZone } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { appointmentRelationKinds } from '../lib/personal-calendar.js';
import { useParams } from 'react-router-dom';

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

/** A moment on the reader's clock, with the organizer's when it differs. */
function onBothClocks(instant: string, timeZone: string) {
  const there = timeThere(instant, instant, timeZone);
  const here = formatDateTime(instant, { dateStyle: 'full' });
  return there ? `${here} (${there})` : here;
}

export function PersonalCalendarEventPage() {
  const { eventId: eventParam } = useParams();
  const eventId = eventParam ? decodeUuidPathParam(eventParam) : null;
  const editor = useAppointmentEditor(eventId);
  const { event, self, series, appointment, form } = editor;

  return (
    <PersonalCalendarEventView
      frameId="main-content"
      calendarHref="/calendar"
      personalContext={editor.personal}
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
              startsLabel: onBothClocks(event.startsAt, event.timezone),
              endsAt: event.endsAt,
              endsLabel: onBothClocks(event.endsAt, event.timezone),
              // The edit form reads the reader's own clock.
              timezone: timeZoneLabel(viewerTimeZone()),
              ...(series.data
                ? { repeatsLabel: seriesLabel(series.data) }
                : {}),
              ...(self
                ? {
                    yourResponseLabel: appointmentResponseLabel(
                      self.responseState,
                    ),
                  }
                : {}),
              participants: event.participants.map((participant) => ({
                id: participant.id,
                name: participant.personName,
                role:
                  participant.role === 'organizer' ? 'organizer' : 'invitee',
                ...(participant.responseState === 'accepted' ||
                participant.responseState === 'tentative' ||
                participant.responseState === 'declined'
                  ? { response: participant.responseState }
                  : {}),
                responseLabel: appointmentResponseLabel(
                  participant.responseState,
                ),
                ...(participant.respondedAt
                  ? {
                      respondedAt: participant.respondedAt,
                      respondedLabel: formatDateTime(participant.respondedAt),
                    }
                  : {}),
              })),
            },
          }
        : {})}
      onRetry={() => void appointment.refetch()}
      open={editor.open}
      onAddToCalendar={() => {
        if (event)
          downloadCalendar(calendarFileName(event.title), [
            calendarOccurrence(event),
          ]);
      }}
      meetingLink={
        eventId ? (
          <>
            <EventTutoring eventId={eventId} />
            <MeetingLinkPanel eventId={eventId} open={editor.open} />
            <EventVideo eventId={eventId} title={event?.title ?? 'Event'} />
            <AppointmentVideo
              eventId={eventId}
              title={event?.title ?? 'Appointment'}
            />
          </>
        ) : null
      }
      canReply={editor.canReply}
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
      reply={
        editor.reply.pending ? { kind: 'pending' } : replyState(editor.reply)
      }
      onReply={(value) => editor.respond(value)}
      canManage={editor.canManage}
      followingCount={editor.following}
      draft={editor.draft}
      onDraftChange={(next) => form.update(next)}
      draftErrors={form.errors}
      dirty={form.dirty}
      change={commandState(editor.change, 'Appointment updated.')}
      onSaveChange={() => editor.saveChange()}
      cancellation={dialogState(editor.cancellation, 'Appointment cancelled.')}
      onCancel={() => editor.cancel()}
      seriesCancellation={dialogState(
        editor.seriesCancellation,
        'Appointments cancelled.',
      )}
      onCancelFollowing={() => editor.cancelFollowing()}
      {...(editor.canManage && editor.open && event && eventId
        ? {
            invitees: (
              <AppointmentInvitees
                eventId={eventId}
                invitees={event.participants
                  .filter((participant) => participant.role === 'invitee')
                  .map((participant) => ({
                    personId: participant.personId,
                    displayName: participant.personName,
                  }))}
                refresh={async () => {
                  await appointment.refetch();
                }}
              />
            ),
          }
        : {})}
    />
  );
}
