import {
  ActionDialog,
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Input,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiRequestError, createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Organization = {
  id: string;
  name: string;
  status: string;
  entityRefId: string;
};

export function OrganizationsPage() {
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [params, setParams] = useSearchParams();
  const cursor = params.get('cursor');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [intentId, setIntentId] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [commandError, setCommandError] = useState<string>();
  const canManage =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const page = useSdkQuery(
    `${scopeKey}:organizations:${cursor || 'first'}`,
    async (signal) => {
      const response = await client.GET('/api/v1/organizations', {
        headers,
        signal,
        params: { query: { limit: 25, ...(cursor ? { cursor } : {}) } },
      });
      return unwrap(response);
    },
  );
  const navigate = useNavigate();

  const columns = useMemo<DirectoryColumn<Organization>[]>(
    () => [
      {
        id: 'name',
        title: 'Organization',
        render: (item) => (
          <Link to={`/organizations/${item.id}`}>{item.name}</Link>
        ),
      },
      { id: 'status', title: 'Status', render: (item) => item.status },
      { id: 'id', title: 'Reference', render: (item) => item.entityRefId },
    ],
    [],
  );

  function updateIntent(value: string, target: 'name' | 'legalName') {
    if (target === 'name') setName(value);
    else setLegalName(value);
    setIntentId(crypto.randomUUID());
  }

  async function createOrganization() {
    if (!name.trim() || pending) return;
    setPending(true);
    setCommandError(undefined);
    try {
      const response = await client.POST('/api/v1/organizations', {
        headers,
        body: {
          id: intentId,
          name: name.trim(),
          ...(legalName.trim() ? { legalName: legalName.trim() } : {}),
        },
      });
      const created = unwrap(response);
      await page.refetch();
      setDialogOpen(false);
      await navigate(`/organizations/${created.id}`);
    } catch (error) {
      setCommandError(
        error instanceof ApiRequestError && error.body
          ? `${error.message} Reference: ${error.body.correlationId}`
          : error instanceof Error
            ? error.message
            : 'The organization was not created.',
      );
    } finally {
      setPending(false);
    }
  }

  if (!canManage) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <PageHeader title="Organizations" />
        <WorkspaceNotice tone="attention">
          Your current workspace does not authorize organization administration.
        </WorkspaceNotice>
      </PageFrame>
    );
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Administration"
        title="Organizations"
        subtitle="Authorized organizations for the current workspace."
        actions={
          <Button type="button" onClick={() => setDialogOpen(true)}>
            Create organization
          </Button>
        }
      />
      <DirectoryTable
        label="Organizations"
        caption="Authorized organization records in deterministic order."
        rows={page.data?.items || []}
        columns={columns}
        rowKey={(item) => item.id}
        loading={page.loading ? 'Loading organizations.' : false}
        {...(page.error instanceof Error ? { error: page.error.message } : {})}
        onRetry={() => void page.refetch()}
        empty={<EmptyState title="No organizations found" kind="records" />}
        pagination={
          <div className="pagination-controls">
            <Button
              type="button"
              variant="outline"
              disabled={!cursor}
              onClick={() => window.history.back()}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!page.data?.nextCursor}
              onClick={() => {
                if (page.data?.nextCursor) {
                  setParams({ cursor: page.data.nextCursor });
                }
              }}
            >
              Next
            </Button>
          </div>
        }
      />
      <ActionDialog
        open={dialogOpen}
        title="Create organization"
        description="The server will validate authorization and persist the record before this workflow continues."
        confirmLabel="Create organization"
        pending={pending}
        pendingLabel="Creating organization"
        confirmDisabled={!name.trim()}
        onClose={() => setDialogOpen(false)}
        onConfirm={() => void createOrganization()}
      >
        <div className="form-stack">
          <Field label="Name" required>
            <Input
              value={name}
              required
              autoFocus
              onChange={(event) => updateIntent(event.target.value, 'name')}
            />
          </Field>
          <Field label="Legal name">
            <Input
              value={legalName}
              onChange={(event) =>
                updateIntent(event.target.value, 'legalName')
              }
            />
          </Field>
          {commandError ? (
            <WorkspaceNotice tone="danger" announcement="assertive">
              {commandError}
            </WorkspaceNotice>
          ) : null}
        </div>
      </ActionDialog>
    </PageFrame>
  );
}
