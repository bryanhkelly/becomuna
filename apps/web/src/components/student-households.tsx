import {
  Button,
  CheckboxField,
  Field,
  Inline,
  Input,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { requestId, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { phoneProblem, type OfficeCard } from '../lib/school-office.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';

type Household = OfficeCard['households'][number];
const nameOf = (person: { givenName: string; familyName: string }) =>
  `${person.givenName} ${person.familyName}`;

/** Where a student lives, and who with. Two homes are two households. */
export function StudentHouseholds({
  operationId,
  learnerId,
  learnerName,
  households,
  canEdit,
  refresh,
}: {
  operationId: string;
  learnerId: string;
  learnerName: string;
  households: readonly Household[];
  canEdit: boolean;
  refresh: readonly (() => Promise<void>)[];
}) {
  const [editing, setEditing] = useState<{ id: string; held?: Household }>();
  return (
    <Stack>
      <RecordList
        label="Household"
        headingLevel="h3"
        presentation="plain"
        empty="No household on record."
      >
        {households.map((home) => (
          <RecordRow
            key={home.householdId}
            title={home.name}
            context={
              [home.address, home.phone].filter(Boolean).join(' · ') ||
              undefined
            }
            detail={home.members.map(nameOf).join(', ')}
            {...(canEdit && !editing
              ? {
                  actions: (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Edit ${home.name}`}
                      onClick={() =>
                        setEditing({ id: home.householdId, held: home })
                      }
                    >
                      Edit
                    </Button>
                  ),
                }
              : {})}
          />
        ))}
      </RecordList>
      {editing ? (
        <HouseholdForm
          key={editing.id}
          operationId={operationId}
          learnerId={learnerId}
          householdId={editing.id}
          held={editing.held}
          initial={
            editing.held?.members ?? [
              { personId: learnerId, givenName: learnerName, familyName: '' },
            ]
          }
          refresh={refresh}
          onClose={() => setEditing(undefined)}
        />
      ) : canEdit ? (
        <Inline>
          <Button
            type="button"
            variant="outline"
            onClick={() => setEditing({ id: requestId() })}
          >
            Add household
          </Button>
        </Inline>
      ) : null}
    </Stack>
  );
}

function HouseholdForm({
  operationId,
  learnerId,
  householdId,
  held,
  initial,
  refresh,
  onClose,
}: {
  operationId: string;
  learnerId: string;
  householdId: string;
  held: Household | undefined;
  initial: readonly Household['members'][number][];
  refresh: readonly (() => Promise<void>)[];
  onClose: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const [members, setMembers] = useState(
    () => new Map(initial.map((person) => [person.personId, nameOf(person)])),
  );
  const candidates = useSdkQuery(
    `${scopeKey}:household-candidates:${operationId}:${learnerId}:${search}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-office/household-candidates', {
          headers,
          signal,
          params: {
            query: { operationId, learnerId, ...(search ? { search } : {}) },
          },
        }),
      ),
  );
  // People already chosen stay in the list, whatever is searched for.
  const people = new Map([
    ...members,
    ...(candidates.data?.items ?? []).map(
      (person) => [person.personId, nameOf(person)] as const,
    ),
  ]);
  return (
    <Stack>
      <Field label="Find another student for this household">
        <Input
          type="search"
          value={text}
          maxLength={100}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      <QueryState
        error={
          candidates.error instanceof Error
            ? candidates.error.message
            : undefined
        }
        onRetry={() => void candidates.refetch()}
      >
        <Stack gap="compact">
          {[...people].map(([personId, name]) => (
            <CheckboxField
              key={personId}
              label={`${name.trim()} lives here`}
              checked={members.has(personId)}
              onChange={(event) => {
                const next = new Map(members);
                if (event.target.checked) next.set(personId, name);
                else next.delete(personId);
                setMembers(next);
              }}
            />
          ))}
        </Stack>
      </QueryState>
      <OperationForm
        compact
        draftKey={householdId}
        fields={[
          {
            name: 'name',
            label: 'Household name',
            required: true,
            initialValue: held?.name ?? '',
          },
          {
            name: 'address',
            label: 'Home address',
            type: 'textarea',
            initialValue: held?.address ?? '',
            validate: (value) =>
              formText(value).trim().length > 300
                ? 'Use at most 300 characters.'
                : undefined,
          },
          {
            name: 'phone',
            label: 'Home phone',
            initialValue: held?.phone ?? '',
            validate: (value) =>
              formText(value).trim()
                ? phoneProblem(formText(value))
                : undefined,
          },
        ]}
        submitLabel="Save household"
        successLabel="Household saved."
        refresh={refresh}
        onSuccess={onClose}
        onSubmit={async (values) => {
          if (!members.size) throw new Error('Choose who lives here.');
          const address = formText(values['address']).trim();
          const phone = formText(values['phone']).trim();
          return unwrap(
            await client.PUT('/api/v1/school-office/households/{householdId}', {
              headers,
              params: { path: { householdId } },
              body: {
                operationId,
                name: formText(values['name']).trim(),
                ...(address ? { address } : {}),
                ...(phone ? { phone } : {}),
                memberIds: [...members.keys()],
              },
            }),
          );
        }}
      />
      <Inline>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </Inline>
    </Stack>
  );
}
