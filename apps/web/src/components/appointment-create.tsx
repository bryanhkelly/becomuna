import { Field, Notice, Select } from '@becomuna/brentwood';
import type { CalendarCreateForm } from '@becomuna/brentwood';
import { useEffect, useMemo, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { viewerTimeZone } from '../lib/format.js';
import type { OperationField } from '../lib/operation-draft.js';
import { usePageForm } from '../lib/page-form.js';
import { commandState } from '../lib/page-state.js';
import {
  appointmentSlot,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { InviteePicker, type Invitee } from './invitee-picker.js';
import { formText } from './operation-form.js';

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

interface Placement {
  organizationId: string;
  operationId: string;
  invitees: Invitee[];
}
const emptyPlacement: Placement = {
  organizationId: '',
  operationId: '',
  invitees: [],
};

/**
 * The new appointment form of the calendar's create drawer. An appointment
 * belongs to one organization operation: the selected workspace's, or one the
 * person chooses here without switching their workspace.
 */
export function useAppointmentCreate({
  open,
  start,
  onCreated,
  refresh,
}: {
  open: boolean;
  /** Local `YYYY-MM-DDTHH:MM` of the time chosen on the calendar. */
  start: string | null;
  /** Receives the first appointment's local start. */
  onCreated: (start: string) => void;
  /** Rereads the calendar once the appointment is saved. */
  refresh: () => Promise<void>;
}): CalendarCreateForm | undefined {
  const { client, session, scopeKey } = useScopedSdk();
  const timezone = viewerTimeZone();
  const add = useSdkMutation<{ id: string }>();
  const slot = appointmentSlot(start);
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
  // Each opening starts a fresh draft.
  const draftKey = open ? `open:${slot?.start ?? ''}` : 'closed';
  const form = usePageForm(prefilled, add, draftKey);
  const [chosen, setChosen] = useState(emptyPlacement);
  const [placementError, setPlacementError] = useState('');
  const [acknowledgedBusy, setAcknowledgedBusy] = useState('');
  useEffect(() => {
    setChosen(emptyPlacement);
    setPlacementError('');
    setAcknowledgedBusy('');
    add.reset();
  }, [draftKey]);

  const organizations = session?.organizations ?? [];
  const selectedOrganizationId = session?.workspace.organizationId ?? '';
  const organizationId =
    selectedOrganizationId ||
    chosen.organizationId ||
    (organizations.length === 1
      ? (organizations[0]?.organizationId ?? '')
      : '');
  const selectedOperationId = session?.workspace.operationId ?? '';
  // The operations this person may act in at that organization.
  const operations = useOptionalSdkQuery(
    open && Boolean(organizationId) && !selectedOperationId,
    `${scopeKey}:appointment-operations:${organizationId}`,
    async (signal) => {
      const headers = { 'x-becomuna-organization': organizationId };
      const { workspace } = unwrap(
        await client.GET('/api/v1/auth/sessions/current', { headers, signal }),
      );
      if (workspace.operationId)
        return [
          {
            id: workspace.operationId,
            name: workspace.operationName ?? 'Operation',
          },
        ];
      if (!workspace.operationIds.length) return [];
      const selectable = new Set(workspace.operationIds);
      return unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/operations', {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 99 } },
        }),
      )
        .items.filter((item) => selectable.has(item.id))
        .map((item) => ({ id: item.id, name: item.name }));
    },
  );
  const choices = operations.data ?? [];
  const operationId =
    selectedOperationId ||
    chosen.operationId ||
    (choices.length === 1 ? (choices[0]?.id ?? '') : '');
  const headers = {
    'x-becomuna-organization': organizationId,
    'x-becomuna-operation': operationId,
  };

  if (!open) return undefined;

  const values = form.values;
  const repeat = formText(values.repeat);
  const invitees = chosen.invitees;

  function choose(next: Partial<Placement>) {
    if (add.pending) return;
    setChosen((current) => ({ ...current, ...next }));
    setPlacementError('');
    add.reset();
  }

  function submit() {
    if (add.pending) return;
    const valid = form.validate();
    if (!operationId) {
      setPlacementError(
        organizationId
          ? 'Choose the operation this appointment belongs to.'
          : 'Choose the organization this appointment belongs to.',
      );
      return;
    }
    if (!valid) return;
    const startsLocal = formText(values.start);
    void add.execute(
      async (key) => {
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
            ...body.inviteePersonIds,
          ].join('|');
          const busy = unwrap(
            await client.GET('/api/v1/me/calendar/busy', {
              headers,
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
        if (repeat !== 'daily' && repeat !== 'weekly' && repeat !== 'monthly') {
          return unwrap(
            await client.PUT('/api/v1/me/calendar/events/{eventId}', {
              headers,
              params: { path: { eventId: key } },
              body,
            }),
          );
        }
        const series = unwrap(
          await client.PUT('/api/v1/me/calendar/series/{seriesId}', {
            headers,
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
      { onAccepted: () => onCreated(startsLocal), refresh: [refresh] },
    );
  }

  const chooseOrganization =
    !selectedOrganizationId && organizations.length > 1;
  const chooseOperation = !selectedOperationId && choices.length > 1;
  const placement = (
    <>
      {chooseOrganization ? (
        <Field
          label="Organization"
          description="The organization this appointment belongs to."
          required
          {...(placementError && !organizationId
            ? { error: placementError }
            : {})}
        >
          <Select
            required
            disabled={add.pending}
            value={chosen.organizationId}
            onChange={(event) =>
              choose({
                organizationId: event.target.value,
                operationId: '',
                invitees: [],
              })
            }
          >
            <option value="">Select an organization</option>
            {organizations.map((item) => (
              <option key={item.organizationId} value={item.organizationId}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {chooseOperation ? (
        <Field
          label="Operation"
          required
          {...(placementError && organizationId
            ? { error: placementError }
            : {})}
        >
          <Select
            required
            disabled={add.pending}
            value={chosen.operationId}
            onChange={(event) =>
              choose({ operationId: event.target.value, invitees: [] })
            }
          >
            <option value="">Select an operation</option>
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {operations.error ? (
        <Notice tone="danger">
          {requestErrorMessage(
            operations.error,
            'This organization could not be loaded.',
          )}
        </Notice>
      ) : operations.data && !choices.length ? (
        <Notice tone="info">
          This organization has no operation you can add appointments to.
        </Notice>
      ) : null}
    </>
  );

  return {
    kind: 'appointment',
    timezone,
    placement,
    invitees: operationId ? (
      <InviteePicker
        key={operationId}
        operationId={operationId}
        headers={headers}
        value={invitees}
        onChange={(next) => choose({ invitees: next })}
        disabled={add.pending}
      />
    ) : null,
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
      dirty: form.dirty,
      command: commandState(add, 'Appointment added.'),
      onSubmit: submit,
    },
  };
}
