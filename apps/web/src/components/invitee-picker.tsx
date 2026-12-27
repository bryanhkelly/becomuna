import {
  Button,
  Combobox,
  Field,
  StatusBadge,
  type ComboboxOption,
} from '@becomuna/brentwood';
import { useState, type FormEvent } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { typedEmail } from '../lib/event-guest-text.js';
import { useDebounced } from '../lib/use-debounced.js';

export interface Invitee {
  personId: string;
  displayName: string;
}

/** Someone invited by email address who is not in Becomuna. */
export interface ExternalInvitee {
  key: string;
  email: string;
  /** Their answer or delivery state, once the event exists. */
  status?: string;
}

/**
 * Choose invitees by name, or anyone else by typing their email address. Options come from a server-side search that only
 * returns people the invitation rule accepts: appointment invitees (people the
 * organizer shares an operation with or whose directory they read, at most 25) or organization event invitees (organizers only, at
 * most 500).
 */
export function InviteePicker({
  operationId,
  value,
  onChange,
  guests,
  onInviteEmail,
  onRemoveGuest,
  disabled = false,
}: {
  /** The organization event's operation. An appointment has none. */
  operationId?: string;
  value: readonly Invitee[];
  onChange: (next: Invitee[]) => void;
  guests: readonly ExternalInvitee[];
  onInviteEmail: (email: string) => void;
  onRemoveGuest: (key: string) => void;
  disabled?: boolean;
}) {
  const { client, scopeKey, headers } = useScopedSdk();
  const [query, setQuery] = useState('');
  const name = useDebounced(query.trim());
  const search = useSdkQuery(
    `${scopeKey}:invitee-search:${operationId ?? 'appointment'}:${name}`,
    async (signal) => {
      if (name.length < 2 || typedEmail(name)) return [];
      return operationId
        ? unwrap(
            await client.GET('/api/v1/organization-events/invitee-candidates', {
              signal,
              headers,
              params: { query: { operationId, query: name } },
            }),
          ).items
        : unwrap(
            await client.GET('/api/v1/me/calendar/invitees', {
              signal,
              params: { query: { query: name } },
            }),
          ).items;
    },
  );
  const chosen = new Set(value.map((person) => person.personId));
  // The address is offered as typed, without waiting for the name search.
  const email = typedEmail(query);
  const options: ComboboxOption[] = email
    ? guests.some((guest) => guest.email === email)
      ? []
      : [
          {
            value: email,
            label: email,
            description: 'Invite this email address',
          },
        ]
    : (search.data ?? [])
        .filter((person) => !chosen.has(person.personId))
        .map((person) => ({
          value: person.personId,
          label: person.displayName,
        }));
  const full = value.length >= (operationId ? 500 : 25);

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
          operationId
            ? `Search by name, or type anyone's email address. ${value.length} of 500 people. Invitees are told once the event is published, and about changes.`
            : `Optional. Search by name, or type anyone's email address. ${value.length} of 25 people. Invitees see the organizer and themselves, not each other.`
        }
      >
        <Combobox
          options={options}
          value=""
          onValueChange={(personId) => {
            if (email && personId === email) {
              onInviteEmail(email);
              setQuery('');
              return;
            }
            const person = options.find((option) => option.value === personId);
            if (!person || full) return;
            onChange([
              ...value,
              { personId: person.value, displayName: person.label },
            ]);
            setQuery('');
          }}
          placeholder={full ? 'Invitee limit reached' : 'Name or email address'}
          emptyMessage={
            email
              ? 'This address is already invited.'
              : name.length < 2
                ? 'Type at least two letters.'
                : search.loading
                  ? 'Searching people...'
                  : search.error
                    ? 'People could not be loaded.'
                    : 'No matching people. Type a full email address to invite someone else.'
          }
          disabled={disabled || full}
        />
      </Field>
      {value.length || guests.length ? (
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
          {guests.map((guest) => (
            <li key={guest.key}>
              <span>
                {guest.email} <StatusBadge>External</StatusBadge>
                {guest.status ? ` ${guest.status}` : ''}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                aria-label={`Remove ${guest.email}`}
                onClick={() => onRemoveGuest(guest.key)}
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
