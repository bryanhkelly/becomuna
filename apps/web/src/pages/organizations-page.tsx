import { useAddressNames } from '../lib/use-address-name.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  EmptyState,
  OrganizationDirectoryPage as OrganizationDirectoryView,
  type OrganizationDirectoryRow,
  type PageCommandState,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiRequestError, unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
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

  useAddressNames(page.data?.items);

  function updateIntent(next: { name: string; legalName: string }) {
    setName(next.name);
    setLegalName(next.legalName);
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

  const command: PageCommandState = pending
    ? { kind: 'pending' }
    : commandError
      ? { kind: 'failed', detail: commandError }
      : { kind: 'idle' };
  const authorized = canManage || canEstablish;
  const rows: OrganizationDirectoryRow[] = authorized
    ? ((page.data?.items ?? []) as readonly Organization[]).map((item) => ({
        id: item.id,
        name: item.name,
        reference: item.entityRefId,
        status: { label: item.status, tone: 'neutral' },
        openAllowed: true,
      }))
    : [];
  const nextCursor = page.data?.nextCursor;

  return (
    <OrganizationDirectoryView
      frameId="main-content"
      {...(authorized
        ? { subtitle: 'Authorized organizations for the current workspace.' }
        : {})}
      detailColumns={['reference']}
      recordHref={(id) =>
        recordPath({ kind: 'organization', organizationId: id })
      }
      table={{
        label: 'Organizations',
        caption: 'Authorized organization records in deterministic order.',
        rows,
        state: authorized
          ? queryView(page, 'Loading organizations.')
          : {
              kind: 'restricted',
              message:
                'Your current workspace does not authorize organization administration.',
            },
        onRetry: () => void page.refetch(),
        empty: <EmptyState title="No organizations found" kind="records" />,
      }}
      {...(authorized
        ? {
            paging: {
              ...(cursor
                ? { onPreviousPage: () => window.history.back() }
                : {}),
              ...(nextCursor
                ? { onNextPage: () => setParams({ cursor: nextCursor }) }
                : {}),
            },
          }
        : {})}
      {...(canEstablish
        ? {
            create: {
              open: dialogOpen,
              onOpenChange: setDialogOpen,
              draft: { name, legalName },
              onDraftChange: updateIntent,
              command,
              onSubmit: () => void createOrganization(),
            },
          }
        : {})}
    />
  );
}
