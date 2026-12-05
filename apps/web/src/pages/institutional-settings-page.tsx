import {
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type ChannelChoice = {
  id: string;
  channel: string;
  purpose: string;
  state: string;
};

export function InstitutionalSettingsPage() {
  const { organizationId = '' } = useParams();
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const choices = useSdkQuery(
    `${scopeKey}:institutional-settings:channel-choices`,
    async (signal) => {
      const response = await client.GET('/api/v1/me/channel-choices', {
        headers,
        signal,
        params: { query: { limit: 25 } },
      });
      return unwrap(response);
    },
  );
  const columns = useMemo<DirectoryColumn<ChannelChoice>[]>(
    () => [
      { id: 'channel', title: 'Channel', render: (item) => item.channel },
      { id: 'purpose', title: 'Purpose', render: (item) => item.purpose },
      { id: 'state', title: 'State', render: (item) => item.state },
      {
        id: 'id',
        title: 'Choice ID',
        render: (item) => <code>{item.id}</code>,
      },
    ],
    [],
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional administration"
        title="Institutional settings"
        subtitle="Supported preferences and links back to the canonical institutional records."
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link to="/organizations">Organizations</Link>
            <span aria-hidden="true"> / </span>
            <Link to={`/organizations/${organizationId}`}>Organization</Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">Settings</span>
          </nav>
        }
      />
      <div className="operations-grid">
        <WorkspacePanel
          title="Communication preferences"
          description="Actual channel choices for the current actor and context."
        >
          <DirectoryTable
            label="Channel choices"
            caption="Persisted communication preferences returned by the API."
            rows={choices.data?.items || []}
            columns={columns}
            rowKey={(item) => item.id}
            loading={choices.loading ? 'Loading preferences.' : false}
            {...(choices.error instanceof Error
              ? { error: choices.error.message }
              : {})}
            onRetry={() => void choices.refetch()}
            empty={
              <EmptyState title="No channel choices found" kind="records" />
            }
          />
        </WorkspacePanel>
        <WorkspacePanel title="Set channel preference">
          <OperationForm
            fields={[
              {
                name: 'channel',
                label: 'Channel',
                type: 'select',
                options: ['email', 'phone', 'mail'].map((value) => ({
                  value,
                  label: value,
                })),
                required: true,
              },
              { name: 'purpose', label: 'Purpose', required: true },
              {
                name: 'state',
                label: 'Choice',
                type: 'select',
                options: [
                  { value: 'opted_in', label: 'Opt in' },
                  { value: 'opted_out', label: 'Opt out' },
                ],
                required: true,
              },
            ]}
            submitLabel="Save preference"
            onSubmit={async (values) => {
              const response = await client.PUT('/api/v1/me/channel-choices', {
                headers,
                body: {
                  id: crypto.randomUUID(),
                  channel: formText(values['channel']) as
                    'email' | 'phone' | 'mail',
                  purpose: formText(values['purpose']),
                  state: formText(values['state']) as 'opted_in' | 'opted_out',
                },
              });
              const result = unwrap(response);
              await choices.refetch();
              return result;
            }}
          />
        </WorkspacePanel>
      </div>
    </PageFrame>
  );
}
