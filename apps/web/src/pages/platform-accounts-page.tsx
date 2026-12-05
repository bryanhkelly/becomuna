import {
  EmptyState,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSession } from '../lib/session.js';

export function PlatformAccountsPage() {
  const { session, scopeKey } = useSession();
  if (!session?.workspace.capabilities.includes('administer_accounts')) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <EmptyState
          title="Platform administration unavailable"
          kind="records"
        />
      </PageFrame>
    );
  }
  return <PlatformAccountCommands key={scopeKey} />;
}

function PlatformAccountCommands() {
  const { context } = useApiContext();
  const { session } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Platform administration"
        title="Global accounts"
        subtitle="Manage account status independently of institutional role assignments."
      />
      <WorkspaceNotice tone="attention">
        Account status affects access across organizations. Institutional access
        suspension remains in People and access. A global account directory
        is not yet exposed by the canonical API.
      </WorkspaceNotice>
      <WorkspacePanel title="Set global account status">
        <OperationForm
          fields={[
            { name: 'personId', label: 'Person reference', required: true },
            {
              name: 'status',
              label: 'Account status',
              type: 'select',
              options: [
                { value: 'active', label: 'Active' },
                { value: 'disabled', label: 'Disabled' },
              ],
              required: true,
            },
            {
              name: 'confirmed',
              label: 'Confirm this change across all organizations',
              type: 'checkbox',
            },
          ]}
          submitLabel="Apply global account status"
          submitTone="danger"
          onSubmit={async (values) => {
            if (!values['confirmed']) {
              throw new Error('Confirm the global account change first.');
            }
            const personId = formText(values['personId']).trim();
            const status = formText(values['status']);
            if (status !== 'active' && status !== 'disabled') {
              throw new Error('Select a valid account status.');
            }
            if (personId === session?.actor.personId && status === 'disabled') {
              throw new Error(
                'Use another platform administrator to disable your account.',
              );
            }
            return unwrap(
              await client.POST(
                '/api/v1/account-administration/{personId}/status',
                {
                  params: { path: { personId } },
                  body: { status },
                },
              ),
            );
          }}
        />
      </WorkspacePanel>
    </PageFrame>
  );
}
