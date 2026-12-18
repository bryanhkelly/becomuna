import { PersonalCalendarNewPage as PersonalCalendarNewView } from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { InviteePicker, type Invitee } from '../components/invitee-picker.js';
import { formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { viewerTimeZone } from '../lib/format.js';
import type { OperationField } from '../lib/operation-draft.js';
import { usePageForm } from '../lib/page-form.js';
import { commandState } from '../lib/page-state.js';
import {
  appointmentSlot,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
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

const fields: OperationField<
  'title' | 'start' | 'end' | 'repeat' | 'interval' | 'count'
>[] = [
  { name: 'title', label: 'Title', required: true },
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
    type: 'number',
    initialValue: '1',
    validate: (value, values) =>
      values['repeat'] === 'none' || wholeBetween(value, 1, 12)
        ? undefined
        : 'Enter a whole number from 1 to 12.',
  },
  {
    name: 'count',
    label: 'Number of appointments',
    type: 'number',
    initialValue: '10',
    validate: (value, values) =>
      values['repeat'] === 'none' || wholeBetween(value, 2, 52)
        ? undefined
        : 'Enter a whole number from 2 to 52.',
  },
];

export function PersonalCalendarNewPage() {
  const { client } = useScopedSdk();
  const { session } = useSession();
  const navigate = useNavigate();
  const operationId = session?.workspace.operationId;
  const timezone = viewerTimeZone();
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const [acknowledgedBusy, setAcknowledgedBusy] = useState('');
  const add = useSdkMutation<{ id: string }>();
  // A time chosen on the calendar's hour grid arrives as `?start=`.
  const [search] = useSearchParams();
  const slot = appointmentSlot(search.get('start'));
  const prefilled = useMemo(
    () =>
      slot
        ? fields.map((field) =>
            field.name === 'start' || field.name === 'end'
              ? { ...field, initialValue: slot[field.name] }
              : field,
          )
        : fields,
    [slot?.start, slot?.end],
  );
  const form = usePageForm(prefilled, add, slot?.start ?? '');
  const values = form.values;
  const repeat = formText(values.repeat);

  function submit() {
    if (add.pending || !operationId || !form.validate()) return;
    void add.execute(
      async (idempotencyKey) => {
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
        const key = idempotencyKey;
        if (repeat !== 'daily' && repeat !== 'weekly' && repeat !== 'monthly') {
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
      },
      {
        onAccepted: (event) =>
          void navigate(
            `/calendar/appointments/${encodeURIComponent(event.id)}`,
          ),
      },
    );
  }

  return (
    <PersonalCalendarNewView
      frameId="main-content"
      calendarHref="/calendar"
      timezone={timezone}
      personalContext={isPersonalContext(session)}
      hasOperation={Boolean(operationId)}
      invitees={
        operationId ? (
          <InviteePicker
            operationId={operationId}
            value={invitees}
            onChange={setInvitees}
          />
        ) : null
      }
      draft={{
        title: formText(values.title),
        start: formText(values.start),
        end: formText(values.end),
        repeat:
          repeat === 'daily' || repeat === 'weekly' || repeat === 'monthly'
            ? repeat
            : 'none',
        interval: formText(values.interval),
        count: formText(values.count),
      }}
      onDraftChange={(next) => form.update(next)}
      draftErrors={form.errors}
      dirty={form.dirty}
      add={commandState(add, 'Appointment added.')}
      onAdd={submit}
    />
  );
}
