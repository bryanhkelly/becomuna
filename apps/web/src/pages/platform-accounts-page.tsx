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
import { useSession } from '../lib/session.js';

const statusOptions = [
  { value: 'active', label: 'Active' },
  { value: 'disabled', label: 'Disabled' },
];

const notice =
  'Account status affects access across organizations. Institutional access suspension remains in People and access. A global account directory is not yet exposed by the canonical API.';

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
        }}
      />
    );
  }
  return <PlatformAccountCommands key={scopeKey} />;
}

function PlatformAccountCommands() {
  const { client, session } = useScopedSdk();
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
  return (
    <PlatformAccountsView
      frameId="main-content"
      notice={notice}
      accountStatus={{ ...accountStatus, statusOptions }}
    />
  );
}
