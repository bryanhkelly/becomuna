import type { CalendarCreateForm } from '@becomuna/brentwood/pages';
import { useEffect, useMemo, useRef, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { refreshAppointment } from '../lib/appointment-editor.js';
import { timeZoneLabel } from '../lib/calendar-time.js';
import { viewerTimeZone } from '../lib/format.js';
import type { OperationField } from '../lib/operation-draft.js';
import { usePageForm } from '../lib/page-form.js';
import { commandState } from '../lib/page-state.js';
import {
  appointmentSlot,
  calendarTimeErrors,
  localDateTimeInstant,
  type AppointmentRelation,
  type ProposedAppointment,
} from '../lib/personal-calendar.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { InviteePicker, type Invitee } from './invitee-picker.js';
import { formText } from './operation-form.js';
import { RelationPicker } from './relation-picker.js';
import { wholeBetween } from '../lib/whole-number.js';

const repeatChoices = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
] as const;

const fields: OperationField<
  'title' | 'start' | 'end' | 'repeat' | 'interval' | 'count'
>[] = [
  { name: 'title', label: 'Title', required: true },
  {
    name: 'start',
    label: 'Start (local time)',
    type: 'datetime-local',
    required: true,
    validate: (value) => calendarTimeErrors(value).start,
  },
  {
    name: 'end',
    label: 'End (local time)',
    type: 'datetime-local',
    required: true,
    validate: (value, values) => calendarTimeErrors(values['start'], value).end,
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

/**
 * The new appointment form of the calendar's create drawer. An appointment
 * belongs to the person. Inviting people and relating it to an organization,
 * program or class are optional.
 */
export function useAppointmentCreate({
  open,
  start,
  proposed,
  onCreated,
  refresh,
}: {
  open: boolean;
  /** Local `YYYY-MM-DDTHH:MM` of the time chosen on the calendar. */
  start: string | null;
  /** The rest of an appointment proposed elsewhere, with its own id. */
  proposed?: ProposedAppointment | undefined;
  /** Receives the first appointment's local start. */
  onCreated: (start: string) => void;
  /** Rereads the calendar once the appointment is saved. */
  refresh: () => Promise<void>;
}): CalendarCreateForm | undefined {
  const { client, scopeKey } = useScopedSdk();
  const timezone = viewerTimeZone();
  const add = useSdkMutation<{ id: string }>();
  const slot = appointmentSlot(start);
  const { eventId, title, end = slot?.end } = proposed ?? {};
  const prefilled = useMemo(() => {
    const given: Partial<Record<string, string | undefined>> = {
      title,
      start: slot?.start,
      end: slot && end,
    };
    return fields.map((field) => {
      const initialValue = given[field.name];
      return initialValue === undefined ? field : { ...field, initialValue };
    });
  }, [title, slot?.start, slot && end]);
  // Each opening starts a fresh draft.
  const draftKey = open
    ? `open:${slot?.start ?? ''}:${eventId ?? ''}`
    : 'closed';
  const form = usePageForm(prefilled, add, draftKey);
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const [guestEmails, setGuestEmails] = useState<string[]>([]);
  // Set once the appointment is saved, so a retry only invites who is left.
  const saved = useRef<{ id: string; body: string } | null>(null);
  const [related, setRelated] = useState<AppointmentRelation | null>(null);
  const [acknowledgedBusy, setAcknowledgedBusy] = useState('');
  useEffect(() => {
    setInvitees([]);
    setGuestEmails([]);
    saved.current = null;
    setRelated(null);
    setAcknowledgedBusy('');
    add.reset();
  }, [draftKey]);

  if (!open) return undefined;

  const values = form.values;
  const repeat = formText(values.repeat);

  function submit() {
    if (add.pending || !form.validate()) return;
    const startsLocal = formText(values.start);
    void add.execute(
      async (key) => {
        const body = {
          title: formText(values.title),
          startsAt: localDateTimeInstant(values.start),
          endsAt: localDateTimeInstant(values.end),
          timezone,
          inviteePersonIds: invitees.map((person) => person.personId),
          ...(related
            ? { relatedTo: { kind: related.kind, id: related.id } }
            : {}),
        };
        const repeats =
          repeat === 'daily' || repeat === 'weekly' || repeat === 'monthly';
        if (repeats && guestEmails.length)
          throw new Error(
            'People outside Becomuna cannot be invited to a repeating appointment yet. Remove their email addresses, then invite them from each appointment.',
          );
        const payload = JSON.stringify(body);
        if (saved.current && saved.current.body !== payload)
          throw new Error(
            'This appointment is already saved. Close this form and open the appointment to change it.',
          );
        if (invitees.length && !saved.current) {
          const busyKey = [
            body.startsAt,
            body.endsAt,
            ...body.inviteePersonIds,
          ].join('|');
          const busy = unwrap(
            await client.GET('/api/v1/me/calendar/busy', {
              params: {
                query: {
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
        if (!repeats) {
          if (!saved.current) {
            const created = unwrap(
              await client.PUT('/api/v1/me/calendar/events/{eventId}', {
                params: { path: { eventId: eventId ?? key } },
                body,
              }),
            );
            saved.current = { id: created.id, body: payload };
          }
          const { id } = saved.current;
          for (const email of guestEmails) {
            try {
              unwrap(
                await client.POST('/api/v1/calendar-events/{eventId}/guests', {
                  params: { path: { eventId: id } },
                  body: { email },
                }),
              );
            } catch (error) {
              throw new Error(
                `The appointment was added, but ${email} was not invited. ${error instanceof Error ? error.message : 'Try again.'}`,
              );
            }
          }
          return { id };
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
        onAccepted: () => onCreated(startsLocal),
        refresh: [
          refresh,
          ...(eventId ? [() => refreshAppointment(scopeKey, eventId)] : []),
        ],
      },
    );
  }

  return {
    kind: 'appointment',
    timezone: timeZoneLabel(timezone),
    invitees: (
      <InviteePicker
        value={invitees}
        onChange={(next) => {
          setInvitees(next);
          add.reset();
        }}
        guests={guestEmails.map((email) => ({ key: email, email }))}
        onInviteEmail={(email) => {
          setGuestEmails((current) =>
            current.includes(email) ? current : [...current, email],
          );
          add.reset();
        }}
        onRemoveGuest={(email) => {
          setGuestEmails((current) => current.filter((item) => item !== email));
          add.reset();
        }}
        disabled={add.pending}
      />
    ),
    related: (
      <RelationPicker
        value={related}
        onChange={(next) => {
          setRelated(next);
          add.reset();
        }}
        disabled={add.pending}
      />
    ),
    form: {
      draft: {
        title: formText(values.title),
        start: formText(values.start),
        end: formText(values.end),
        repeat:
          repeat === 'daily' || repeat === 'weekly' || repeat === 'monthly'
            ? repeat
            : 'none',
        interval: formText(values.interval),
        count: formText(values.count),
      },
      onDraftChange: (next) => form.update(next),
      errors: form.errors,
      dirty:
        form.dirty ||
        invitees.length > 0 ||
        guestEmails.length > 0 ||
        related !== null,
      command: commandState(add, 'Appointment added.'),
      onSubmit: submit,
    },
  };
}
