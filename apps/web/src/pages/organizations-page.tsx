import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  ActionDialog,
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Input,
  PageFrame,
  PageHeader,
  Notice,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiRequestError, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

type Organization = {
  id: string;
  name: string;
  status: string;
  entityRefId: string;
};

export function OrganizationsPage() {
  const { client, session, headers, scopeKey, selectOrganization } =
    useScopedSdk();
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
  const canEstablish =
    session?.workspace.capabilities.includes('establish_organization') ?? false;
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
          <Link
            to={recordPath({ kind: 'organization', organizationId: item.id })}
          >
            {item.name}
          </Link>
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
    if (!canEstablish || !name.trim() || pending) return;
    setPending(true);
    setCommandError(undefined);
    try {
      const response = await client.POST('/api/v1/organizations', {
        body: {
          id: intentId,
          name: name.trim(),
          ...(legalName.trim() ? { legalName: legalName.trim() } : {}),
        },
      });
      const created = unwrap(response);
      // Creation is already accepted. A workspace-switch error must not
      // turn the accepted command into a failed creation or duplicate retry.
      try {
        await selectOrganization(created.id);
      } catch {
        // The organization detail remains a canonical, independently scoped
        // read. The user can retry the workspace switch from the shell.
      }
      setDialogOpen(false);
      setName('');
      setLegalName('');
      setIntentId(crypto.randomUUID());
      await navigate(
        recordPath({ kind: 'organization', organizationId: created.id }),
      );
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

  if (!canManage && !canEstablish) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <PageHeader title="Organizations" />
        <Notice tone="attention">
          Your current workspace does not authorize organization administration.
        </Notice>
        <p>
          You can still <Link to="/site/new">create your own site</Link> in a
          new organization you administer.
        </p>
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
          <div className="inline-actions">
            <Link to="/site/new">Create a site</Link>
            {canEstablish ? (
              <Button type="button" onClick={() => setDialogOpen(true)}>
                Create organization
              </Button>
            ) : null}
          </div>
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
            <Notice tone="danger" announcement="assertive">
              {commandError}
            </Notice>
          ) : null}
        </div>
      </ActionDialog>
    </PageFrame>
  );
}
