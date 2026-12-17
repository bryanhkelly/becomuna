import {
  Button,
  Combobox,
  Field,
  type ComboboxOption,
} from '@becomuna/brentwood';
import { useState, type FormEvent } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useDebounced } from './record-selectors.js';

export interface Invitee {
  personId: string;
  displayName: string;
}

/**
 * Choose up to 25 appointment invitees by name. Options come from the
 * server-side invitee search, which only returns people the appointment rule
 * accepts and never the organizer.
 */
export function InviteePicker({
  operationId,
  value,
  onChange,
  disabled = false,
}: {
  operationId: string;
  value: readonly Invitee[];
  onChange: (next: Invitee[]) => void;
  disabled?: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const [query, setQuery] = useState('');
  const name = useDebounced(query.trim());
  const search = useSdkQuery(
    `${scopeKey}:invitee-search:${operationId}:${name}`,
    async (signal) =>
      name.length < 2
        ? []
        : unwrap(
            await client.GET('/api/v1/me/calendar/invitees', {
              signal,
              params: { query: { operationId, query: name } },
            }),
          ).items,
  );
  const chosen = new Set(value.map((person) => person.personId));
  const options: ComboboxOption[] = (search.data ?? [])
    .filter((person) => !chosen.has(person.personId))
    .map((person) => ({ value: person.personId, label: person.displayName }));
  const full = value.length >= 25;

  return (
    <div
      className="page-stack"
      onInput={(event: FormEvent<HTMLDivElement>) => {
        const target = event.target;
        if (target instanceof HTMLInputElement) setQuery(target.value);
      }}
    >
      <Field
        label="Invitees"
        description="Search by name. Invitees see the organizer and themselves, not each other."
      >
        <Combobox
          options={options}
          value=""
          onValueChange={(personId) => {
            const person = options.find((option) => option.value === personId);
            if (!person || full) return;
            onChange([
              ...value,
              { personId: person.value, displayName: person.label },
            ]);
            setQuery('');
          }}
          placeholder={full ? 'Invitee limit reached' : 'Search people by name'}
          emptyMessage={
            name.length < 2
              ? 'Type at least two letters.'
              : search.loading
                ? 'Searching people...'
                : search.error
                  ? 'People could not be loaded.'
                  : 'No matching people in this operation.'
          }
          disabled={disabled || full}
        />
      </Field>
      {value.length ? (
        <ul className="workspace-list" aria-label="Chosen invitees">
          {value.map((person) => (
            <li key={person.personId}>
              <span>{person.displayName}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                aria-label={`Remove ${person.displayName}`}
                onClick={() =>
                  onChange(
                    value.filter((item) => item.personId !== person.personId),
                  )
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
