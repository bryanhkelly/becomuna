import { Button, Notice, PageFrame, PageHeader } from '@becomuna/brentwood';
import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { InviteePicker, type Invitee } from '../components/invitee-picker.js';
import { formText, OperationForm } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { viewerTimeZone } from '../lib/format.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSession } from '../lib/session.js';

const repeatChoices = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
] as const;

function wholeBetween(value: unknown, min: number, max: number) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
}

export function PersonalCalendarNewPage() {
  const { client } = useScopedSdk();
  const { session } = useSession();
  const navigate = useNavigate();
  const operationId = session?.workspace.operationId;
  const timezone = viewerTimeZone();
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const [acknowledgedBusy, setAcknowledgedBusy] = useState('');

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal account"
        title="New appointment"
        subtitle={`A personal appointment on My Calendar. Times use your time zone, ${timezone}.`}
        actions={
          <Button asChild variant="outline">
            <RouterLink to="/me/calendar">Back to My Calendar</RouterLink>
          </Button>
        }
      />
      {!isPersonalContext(session) ? (
        <Notice tone="info">
          Switch to your own account context to add an appointment.
        </Notice>
      ) : !operationId ? (
        <Notice tone="info">
          Choose an organization operation first. Appointments belong to the
          operation you are working in.
        </Notice>
      ) : (
        <section className="page-stack">
          <InviteePicker
            operationId={operationId}
            value={invitees}
            onChange={setInvitees}
          />
          <OperationForm
            fields={[
              {
                name: 'title',
                label: 'Title',
                required: true,
              },
              {
                name: 'start',
                label: 'Start (local time)',
                type: 'datetime-local',
                required: true,
              },
              {
                name: 'end',
                label: 'End (local time)',
                type: 'datetime-local',
                required: true,
              },
              {
                name: 'repeat',
                label: 'Repeats',
                type: 'select',
                initialValue: 'none',
                options: repeatChoices,
              },
              {
                name: 'interval',
                label: 'Every',
                description:
                  'Days, weeks or months between appointments, from 1 to 12.',
                type: 'number',
                initialValue: 1,
                validate: (value, values) =>
                  values['repeat'] === 'none' || wholeBetween(value, 1, 12)
                    ? undefined
                    : 'Enter a whole number from 1 to 12.',
              },
              {
                name: 'count',
                label: 'Number of appointments',
                description:
                  'Each appointment is a separate dated entry, up to 52 within two years.',
                type: 'number',
                initialValue: 10,
                validate: (value, values) =>
                  values['repeat'] === 'none' || wholeBetween(value, 2, 52)
                    ? undefined
                    : 'Enter a whole number from 2 to 52.',
              },
            ]}
            submitLabel="Add appointment"
            successLabel="Appointment added."
            onSubmit={async (values) => {
              const body = {
                operationId,
                title: formText(values.title),
                startsAt: localDateTimeInstant(values.start),
                endsAt: localDateTimeInstant(values.end),
                timezone,
                inviteePersonIds: invitees.map((person) => person.personId),
              };
              if (invitees.length) {
                const busyKey = [
                  body.startsAt,
                  body.endsAt,
                  ...invitees.map((person) => person.personId),
                ].join('|');
                const busy = unwrap(
                  await client.GET('/api/v1/me/calendar/busy', {
                    params: {
                      query: {
                        operationId,
                        personIds: body.inviteePersonIds.join(','),
                        startsAt: body.startsAt,
                        endsAt: body.endsAt,
                      },
                    },
                  }),
                ).busyPersonIds;
                if (busy.length && acknowledgedBusy !== busyKey) {
                  setAcknowledgedBusy(busyKey);
                  const names = invitees
                    .filter((person) => busy.includes(person.personId))
                    .map((person) => person.displayName);
                  throw new Error(
                    `${names.join(', ')} already ${names.length === 1 ? 'has' : 'have'} something scheduled then. Submit again to add the appointment anyway.`,
                  );
                }
              }
              const key = formText(values.idempotencyKey);
              const repeat = formText(values.repeat);
              if (
                repeat !== 'daily' &&
                repeat !== 'weekly' &&
                repeat !== 'monthly'
              ) {
                return unwrap(
                  await client.PUT('/api/v1/me/calendar/events/{eventId}', {
                    params: { path: { eventId: key } },
                    body,
                  }),
                );
              }
              const series = unwrap(
                await client.PUT('/api/v1/me/calendar/series/{seriesId}', {
                  params: { path: { seriesId: key } },
                  body: {
                    ...body,
                    frequency: repeat,
                    interval: Number(values.interval),
                    count: Number(values.count),
                  },
                }),
              );
              const first = series.occurrences[0];
              if (!first) throw new Error('The series has no appointments.');
              return { id: first.eventId };
            }}
            onSuccess={(event) =>
              void navigate(
                `/me/calendar/events/${encodeURIComponent(event.id)}`,
              )
            }
          />
        </section>
      )}
    </PageFrame>
  );
}
