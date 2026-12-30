import { Field, Input, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  type PlatformAccountStatusDraft,
  PlatformAccountsPage as PlatformAccountsView,
} from '@becomuna/brentwood/pages';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import {
  choiceNote,
  listedChoices,
  type ListedChoice,
} from '../lib/listed-choices.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useDebounced } from '../lib/use-debounced.js';

const statusOptions = [
  { value: 'active', label: 'Active' },
  { value: 'disabled', label: 'Disabled' },
];

const notice =
  'Account status affects access across organizations. Institutional access suspension remains in People and access.';

export function PlatformAccountsPage() {
  const { session, scopeKey } = useSession();
  if (!session?.workspace.capabilities.includes('administer_accounts')) {
    return (
      <PlatformAccountsView
        frameId="main-content"
        available={false}
        accountStatus={{
          draft: { personId: '', status: '', confirmed: false },
          onDraftChange: () => undefined,
          command: { kind: 'idle' },
          onSubmit: () => undefined,
          statusOptions,
          choices: { personId: [] },
        }}
      />
    );
  }
  return <PlatformAccountCommands key={scopeKey} />;
}

function PlatformAccountCommands() {
  const { client, scopeKey, session } = useScopedSdk();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<ListedChoice>();
  const search = useDebounced(query.trim());
  const accounts = useSdkQuery(
    `${scopeKey}:platform:accounts:${search}`,
    async (signal) =>
      search.length < 2
        ? null
        : unwrap(
            await client.GET('/api/v1/platform/accounts', {
              signal,
              params: { query: { query: search, limit: 50 } },
            }),
          ),
  );
  const accountStatus = useAdministrationForm<PlatformAccountStatusDraft>({
    initial: { personId: '', status: '', confirmed: false },
    validate: (draft) =>
      formErrors({
        personId: requiredError(draft.personId),
        status: choiceError(draft.status, statusOptions, true),
        confirmed: undefined,
      }),
    submit: async (draft) => {
      if (!draft.confirmed) {
        throw new Error('Confirm the global account change first.');
      }
      const personId = draft.personId.trim();
      const status = draft.status;
      if (status !== 'active' && status !== 'disabled') {
        throw new Error('Select a valid account status.');
      }
      if (personId === session?.actor.personId && status === 'disabled') {
        throw new Error(
          'Use another platform administrator to disable your account.',
        );
      }
      return unwrap(
        await client.POST('/api/v1/account-administration/{personId}/status', {
          params: { path: { personId } },
          body: { status },
        }),
      );
    },
  });
  const found =
    search.length < 2
      ? choiceNote('Find the person first')
      : listedChoices(
          accounts,
          (data) =>
            (data?.items ?? []).map((account) => ({
              value: account.personId,
              label: `${account.preferredName || account.givenName} ${account.familyName}`,
              description: [
                account.email,
                account.accountStatus,
                account.organizations.map(({ name }) => name).join(', '),
              ]
                .filter(Boolean)
                .join(' · '),
            })),
          'No account matches',
        );
  const personId = accountStatus.draft.personId;
  // A chosen person stays named when a later search no longer returns them.
  const people =
    chosen?.value === personId &&
    !found.some((person) => person.value === personId)
      ? [chosen, ...found]
      : found;
  return (
    <PlatformAccountsView
      frameId="main-content"
      notice={
        <Stack>
          {notice}
          <Field
            label="Find a person"
            description="Type at least two letters of a name or email, then choose the person below."
          >
            <Input
              id="platform-account-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </Field>
        </Stack>
      }
      accountStatus={{
        ...accountStatus,
        onDraftChange: (draft) => {
          setChosen(people.find((person) => person.value === draft.personId));
          accountStatus.onDraftChange(draft);
        },
        statusOptions,
        choices: { personId: people },
      }}
    />
  );
}
