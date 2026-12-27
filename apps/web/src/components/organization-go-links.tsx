import {
  ActionDialog,
  DirectoryTable,
  EmptyState,
  Input,
  Notice,
  Panel,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { goLinkActions } from '../lib/go-links.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { DrawerAction } from './drawer-action.js';
import { GoLinkCreateForm } from './go-link-create-form.js';
import { MutationNotice } from './mutation-notice.js';

const actions = {
  pause: { label: 'Pause', accepted: 'Go Link paused.' },
  resume: { label: 'Resume', accepted: 'Go Link resumed.' },
  revoke: { label: 'Revoke', accepted: 'Go Link revoked.' },
} as const;
type Action = keyof typeof actions;

type GoLink =
  paths['/api/v1/organizations/{organizationId}/go-links']['get']['responses'][200]['content']['application/json']['items'][number];

const states: Record<string, { label: string; tone: 'success' | 'neutral' }> = {
  active: { label: 'Active', tone: 'success' },
  paused: { label: 'Paused', tone: 'neutral' },
  disabled: { label: 'Revoked', tone: 'neutral' },
};

/** Short links that open one site or one class registration. */
export function OrganizationGoLinks({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const [search, setSearch] = useState('');
  const query = search.trim();
  const links = useSdkQuery(
    `${scopeKey}:go-links:${organizationId}:${query}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/go-links', {
          headers,
          signal,
          params: {
            path: { organizationId },
            query: { limit: 99, ...(query ? { search: query } : {}) },
          },
        }),
      ),
  );
  const transition = useSdkMutation<unknown>();
  const [last, setLast] = useState<Action>('pause');
  const [revoking, setRevoking] = useState<{ id: string; title: string }>();

  const change = (linkId: string, action: Action) => {
    setLast(action);
    void transition.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/go-links/{linkId}/transitions',
            {
              headers,
              params: { path: { organizationId, linkId } },
              body: { action },
            },
          ),
        ),
      {
        intent: `${linkId}:${action}`,
        refresh: [links.refetch],
        onAccepted: () => setRevoking(undefined),
      },
    );
  };

  return (
    <Panel
      title="Go Links"
      description="Short links that open a site or a class registration."
      actions={
        <DrawerAction
          label="New Go Link"
          title="New Go Link"
          description="The code becomes part of the address people type or scan."
        >
          <GoLinkCreateForm
            organizationId={organizationId}
            onCreated={links.refetch}
          />
        </DrawerAction>
      }
    >
      <Stack>
        <Input
          type="search"
          aria-label="Find a Go Link"
          placeholder="Title or code"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <MutationNotice
          error={transition.error}
          refreshError={transition.refreshError}
          accepted={transition.accepted ? actions[last].accepted : undefined}
        />
        <DirectoryTable
          label="Go Links"
          caption="Go Links of this organization"
          rows={links.data?.items ?? []}
          rowKey={(link) => link.id}
          rowLabel={(link) => link.title}
          columns={[
            { id: 'title', title: 'Link', render: (link) => link.title },
            {
              id: 'address',
              title: 'Address',
              render: (link) => (
                <Link to={`/go/${encodeURIComponent(link.code)}`}>
                  /go/{link.code}
                </Link>
              ),
            },
            {
              id: 'target',
              title: 'Opens',
              render: (link) =>
                link.classId ? (
                  <Link
                    to={recordPath({ kind: 'class', classId: link.classId })}
                  >
                    Class
                  </Link>
                ) : link.siteId ? (
                  <Link
                    to={recordPath({
                      kind: 'site',
                      organizationId,
                      siteId: link.siteId,
                    })}
                  >
                    Site
                  </Link>
                ) : (
                  link.kind
                ),
            },
            {
              id: 'window',
              title: 'Works',
              render: (link) =>
                `${formatDateTime(link.startsAt)} to ${formatDateTime(link.expiresAt, { empty: 'no end' })}`,
            },
            {
              id: 'state',
              title: 'Status',
              render: (link) => (
                <StatusBadge tone={states[link.state]?.tone ?? 'neutral'}>
                  {states[link.state]?.label ?? link.state}
                </StatusBadge>
              ),
            },
          ]}
          state={queryView(links, 'Loading Go Links.')}
          onRetry={() => void links.refetch()}
          empty={<EmptyState title="No Go Links found" kind="records" />}
          rowActions={(['pause', 'resume', 'revoke'] as const).map(
            (action) => ({
              id: action,
              label: (link: GoLink) => `${actions[action].label} ${link.title}`,
              destructive: action === 'revoke',
              allowed: (link: GoLink) =>
                goLinkActions(link.state).includes(action),
              disabled: () => transition.pending,
              onClick: (link: GoLink) =>
                action === 'revoke'
                  ? setRevoking({ id: link.id, title: link.title })
                  : change(link.id, action),
            }),
          )}
        />
        {links.data?.nextCursor ? (
          <Notice tone="attention">
            Only the first links are shown. Search for the others.
          </Notice>
        ) : null}
      </Stack>
      <ActionDialog
        open={revoking !== undefined}
        title="Revoke Go Link"
        description={`${revoking?.title ?? 'This link'} stops working and cannot be turned on again.`}
        confirmLabel="Revoke Go Link"
        destructive
        pending={transition.pending}
        onConfirm={() => {
          if (revoking) change(revoking.id, 'revoke');
        }}
        onClose={() => {
          if (!transition.pending) setRevoking(undefined);
        }}
      />
    </Panel>
  );
}
