import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Inline,
  Input,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { GoLinkCreateForm } from '../components/go-link-create-form.js';
import { unwrap } from '../lib/api.js';
import { goLinkActions, type GoLinkAction as Action } from '../lib/go-links.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordPath } from '../lib/record-routes.js';

type GoLink =
  paths['/api/v1/organizations/{organizationId}/go-links']['get']['responses'][200]['content']['application/json']['items'][number];

const stateLabels: Record<string, string> = {
  active: 'Active',
  paused: 'Paused',
  disabled: 'Revoked',
};

const actionLabels: Record<Action, string> = {
  pause: 'Pause',
  resume: 'Resume',
  revoke: 'Revoke',
};

export function GoLinksPage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const searchId = useId();
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const workspace = session?.workspace;
  const canManage =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    workspace.capabilities.includes('manage_organization');
  const query = search.trim();
  const links = useSdkQuery(
    `${scopeKey}:go-links:${organizationId}:${query}`,
    async (signal) =>
      canManage
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/go-links',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(query ? { search: query } : {}) },
                },
              },
            ),
          )
        : { items: [], nextCursor: null },
  );

  const transition = async (link: GoLink, action: Action) => {
    setPending(link.id);
    setActionError(undefined);
    try {
      unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/go-links/{linkId}/transitions',
          {
            headers,
            params: { path: { organizationId, linkId: link.id } },
            body: { action },
          },
        ),
      );
      await links.refetch();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'The link was not changed.',
      );
    } finally {
      setPending(undefined);
    }
  };

  const columns: DirectoryColumn<GoLink>[] = [
    {
      id: 'code',
      title: 'Link',
      render: (link) => (
        <Stack>
          <span>{link.title}</span>
          <a href={`/go/${encodeURIComponent(link.code)}`}>/go/{link.code}</a>
        </Stack>
      ),
    },
    {
      id: 'target',
      title: 'Opens',
      render: (link) =>
        link.kind === 'class' && link.classId ? (
          <Link to={recordPath({ kind: 'class', classId: link.classId })}>
            Class
          </Link>
        ) : link.siteId ? (
          <Link
            to={`/organizations/${organizationId}/sites/${link.siteId}/settings`}
          >
            Site
          </Link>
        ) : (
          link.kind
        ),
    },
    {
      id: 'state',
      title: 'State',
      render: (link) => stateLabels[link.state] ?? link.state,
    },
    {
      id: 'window',
      title: 'Open',
      render: (link) =>
        `${formatDateTime(link.startsAt)} to ${formatDateTime(link.expiresAt, { empty: 'no end' })}`,
    },
    {
      id: 'actions',
      title: 'Actions',
      render: (link) => (
        <Inline>
          {goLinkActions(link.state).map((action) => (
            <Button
              key={action}
              variant={action === 'revoke' ? 'destructive' : 'secondary'}
              disabled={pending !== undefined}
              onClick={() => void transition(link, action)}
              aria-label={`${actionLabels[action]} ${link.title}`}
            >
              {actionLabels[action]}
            </Button>
          ))}
        </Inline>
      ),
    },
  ];

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Go Links"
        subtitle="Short links that open a site or a class registration."
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link to={`/organizations/${organizationId}/settings`}>
              Organization settings
            </Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">Go Links</span>
          </nav>
        }
      />
      {canManage ? (
        <Stack>
          <Panel title="Links">
            <Field label="Search by code or title">
              <Input
                id={searchId}
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </Field>
            {actionError ? <Notice tone="danger">{actionError}</Notice> : null}
            {links.data?.nextCursor ? (
              <Notice tone="attention">
                More links exist than are shown. Search to narrow the list.
              </Notice>
            ) : null}
            <DirectoryTable
              label="Go Links"
              caption="Managed Go Links for this organization."
              rows={links.data?.items ?? []}
              columns={columns}
              rowKey={(link) => link.id}
              loading={links.loading ? 'Loading Go Links.' : false}
              {...(links.error instanceof Error
                ? { error: links.error.message }
                : {})}
              onRetry={() => void links.refetch()}
              empty={
                <EmptyState
                  title={query ? 'No matching Go Links' : 'No Go Links yet'}
                  kind="records"
                />
              }
            />
          </Panel>
          <Panel
            title="Create a Go Link"
            description="A Go Link opens exactly one site or one class. The code becomes part of the address and cannot be changed later."
          >
            <GoLinkCreateForm
              organizationId={organizationId}
              onCreated={links.refetch}
            />
          </Panel>
        </Stack>
      ) : (
        <Notice tone="info">
          Managing Go Links needs organization management access in this
          organization&apos;s workspace.
        </Notice>
      )}
    </PageFrame>
  );
}
