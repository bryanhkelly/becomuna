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
import { formatDateTime } from '../lib/format.js';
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
            <EventVideo eventId={eventId} />
            <AppointmentVideo eventId={eventId} />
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
