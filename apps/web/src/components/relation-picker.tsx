import {
  Button,
  Combobox,
  Field,
  type ComboboxOption,
} from '@becomuna/brentwood';
import { useState, type FormEvent } from 'react';
import { unwrap } from '../lib/api.js';
import {
  appointmentRelationLabel,
  type AppointmentRelation,
} from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useDebounced } from '../lib/use-debounced.js';

const nothing: ComboboxOption = { value: '', label: 'Nothing' };

/**
 * Optionally relate an appointment to an organization, program or class the
 * person takes part in. Options come from a server-side search. The relation
 * is a label for the participants; it shares the appointment with nobody.
 */
export function RelationPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: AppointmentRelation | null;
  onChange: (next: AppointmentRelation | null) => void;
  disabled?: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const [open, setOpen] = useState(Boolean(value));
  const [query, setQuery] = useState('');
  const name = useDebounced(query.trim());
  const search = useSdkQuery(
    `${scopeKey}:appointment-relations:${name}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/calendar/relations', {
          signal,
          params: { query: name ? { query: name } : {} },
        }),
      ).items,
  );
  const items = search.data ?? [];
  const keyOf = (item: AppointmentRelation) => `${item.kind}:${item.id}`;
  const found = items.map((item) => ({
    value: keyOf(item),
    label: appointmentRelationLabel(item),
    ...(item.kind === 'organization'
      ? {}
      : { description: item.organizationName }),
  }));
  const options: ComboboxOption[] = [
    ...(value ? [nothing] : []),
    ...(value && !found.some((option) => option.value === keyOf(value))
      ? [{ value: keyOf(value), label: appointmentRelationLabel(value) }]
      : []),
    ...found,
  ];
  if (value) {
    return (
      <Field
        label="Related to"
        description="Optional. An organization, program or class. Only people in the appointment see it."
      >
        <div className="page-stack">
          <span>{appointmentRelationLabel(value)}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
          >
            Remove
          </Button>
        </div>
      </Field>
    );
  }
  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        Related to
      </Button>
    );
  }
  return (
    <div
      onInput={(event: FormEvent<HTMLDivElement>) => {
        if (event.target instanceof HTMLInputElement)
          setQuery(event.target.value);
      }}
    >
      <Field
        label="Related to"
        description="Optional. An organization, program or class. Only people in the appointment see it."
      >
        <Combobox
          options={options}
          value={value ? keyOf(value) : ''}
          onValueChange={(key) => {
            const item = items.find((candidate) => keyOf(candidate) === key);
            if (item)
              onChange({ kind: item.kind, id: item.id, label: item.label });
            else if (!key) onChange(null);
            setQuery('');
          }}
          placeholder="Search organizations, programs and classes"
          emptyMessage={
            search.loading
              ? 'Searching...'
              : search.error
                ? 'The list could not be loaded.'
                : 'Nothing found.'
          }
          disabled={disabled}
        />
      </Field>
    </div>
  );
}
