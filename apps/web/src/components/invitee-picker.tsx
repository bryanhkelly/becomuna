import {
  Button,
  Combobox,
  Field,
  type ComboboxOption,
} from '@becomuna/brentwood';
import { useState, type FormEvent } from 'react';
import { unwrap, type apiHeaders } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useDebounced } from './record-selectors.js';

export interface Invitee {
  personId: string;
  displayName: string;
}

/**
 * Choose invitees by name. Options come from a server-side search that only
 * returns people the invitation rule accepts: appointment invitees (never the
 * organizer, at most 25) or organization event invitees (organizers only, at
 * most 500).
 */
export function InviteePicker({
  operationId,
  value,
  onChange,
  disabled = false,
  kind = 'appointment',
  headers,
}: {
  operationId: string;
  value: readonly Invitee[];
  onChange: (next: Invitee[]) => void;
  disabled?: boolean;
  kind?: 'appointment' | 'organization-event';
  /** The workspace to search in, when it is not the selected one. */
  headers?: ReturnType<typeof apiHeaders>;
}) {
  const { client, scopeKey, headers: workspaceHeaders } = useScopedSdk();
  const [query, setQuery] = useState('');
  const name = useDebounced(query.trim());
  const search = useSdkQuery(
    `${scopeKey}:invitee-search:${kind}:${operationId}:${name}`,
    async (signal) => {
      if (name.length < 2) return [];
      const request = {
        signal,
        headers: headers ?? workspaceHeaders,
        params: { query: { operationId, query: name } },
      };
      return kind === 'appointment'
        ? unwrap(await client.GET('/api/v1/me/calendar/invitees', request))
            .items
        : unwrap(
            await client.GET(
              '/api/v1/organization-events/invitee-candidates',
              request,
            ),
          ).items;
    },
  );
  const chosen = new Set(value.map((person) => person.personId));
  const options: ComboboxOption[] = (search.data ?? [])
    .filter((person) => !chosen.has(person.personId))
    .map((person) => ({ value: person.personId, label: person.displayName }));
  const full = value.length >= (kind === 'appointment' ? 25 : 500);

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
        description={
          kind === 'appointment'
            ? 'Search by name. Invitees see the organizer and themselves, not each other.'
            : 'Search people in this operation by name. Invitees see the event on their calendar once it is published, and are told about changes.'
        }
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
