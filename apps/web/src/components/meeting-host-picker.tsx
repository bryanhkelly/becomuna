import { Combobox, Field, type ComboboxOption } from '@becomuna/brentwood';
import { useState, type FormEvent } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useDebounced } from '../lib/use-debounced.js';

export interface MeetingHost {
  personId: string;
  displayName: string;
}

/**
 * Choose who hosts an organization event's online meeting: a person taking
 * part in the event's operation, found by name. The host runs the meeting
 * like an organizer and is who "Record only the host" records. Without a
 * choice the organizer who creates the event hosts.
 */
export function MeetingHostPicker({
  operationId,
  value,
  onChange,
  disabled = false,
  description = 'Optional. Search people in this operation by name. The host runs the online meeting and is who a host-only recording records. You host when nobody is chosen.',
}: {
  operationId: string;
  value: MeetingHost | null;
  onChange: (next: MeetingHost) => void;
  disabled?: boolean;
  description?: string;
}) {
  const { client, scopeKey, headers } = useScopedSdk();
  const [query, setQuery] = useState('');
  const name = useDebounced(query.trim());
  const search = useSdkQuery(
    `${scopeKey}:meeting-host-search:${operationId}:${name}`,
    async (signal) => {
      if (name.length < 2) return [];
      return unwrap(
        await client.GET('/api/v1/organization-events/invitee-candidates', {
          signal,
          headers,
          params: { query: { operationId, query: name } },
        }),
      ).items;
    },
  );
  const options: ComboboxOption[] = [
    ...(value ? [{ value: value.personId, label: value.displayName }] : []),
    ...(search.data ?? [])
      .filter((person) => person.personId !== value?.personId)
      .map((person) => ({ value: person.personId, label: person.displayName })),
  ];

  return (
    <div
      onInput={(event: FormEvent<HTMLDivElement>) => {
        const target = event.target;
        if (target instanceof HTMLInputElement) setQuery(target.value);
      }}
    >
      <Field label="Meeting host" description={description}>
        <Combobox
          options={options}
          value={value?.personId ?? ''}
          onValueChange={(personId) => {
            const person = options.find((option) => option.value === personId);
            if (!person) return;
            onChange({ personId: person.value, displayName: person.label });
            setQuery('');
          }}
          placeholder="Search people by name"
          emptyMessage={
            name.length < 2
              ? 'Type at least two letters.'
              : search.loading
                ? 'Searching people...'
                : search.error
                  ? 'People could not be loaded.'
                  : 'No matching people.'
          }
          disabled={disabled}
        />
      </Field>
    </div>
  );
}
