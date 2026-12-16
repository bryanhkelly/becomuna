import {
  Button,
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Site = { id: string; name: string; timezone: string; status: string };

export function InstitutionalSettingsPage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const sites = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:settings-sites`,
    async (signal) => {
      const items: Site[] = [];
      const seen = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = unwrap(
          await client.GET('/api/v1/organizations/{organizationId}/sites', {
            headers,
            signal,
            params: {
              path: { organizationId },
              query: { limit: 50, ...(cursor ? { cursor } : {}) },
            },
          }),
        );
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
        if (cursor && seen.has(cursor)) {
          throw new Error('Site directory returned a repeated cursor.');
        }
        if (cursor) seen.add(cursor);
      } while (cursor);
      return items;
    },
  );
  const columns = useMemo<DirectoryColumn<Site>[]>(
    () => [
      {
        id: 'name',
        title: 'Site',
        render: (site) => (
          <Link
            to={`/organizations/${organizationId}/sites/${site.id}/settings`}
          >
            {site.name}
          </Link>
        ),
      },
      { id: 'timezone', title: 'Time zone', render: (site) => site.timezone },
      { id: 'status', title: 'Status', render: (site) => site.status },
    ],
    [organizationId],
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Institutional settings"
        subtitle="Manage the organization and its sites independently of Launch Studio."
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
      <Panel title="Sites" description="Select a site to manage its settings.">
        <DirectoryTable
          label="Site settings"
          caption="Authorized sites for the current organization."
          rows={sites.data || []}
          columns={columns}
          rowKey={(site) => site.id}
          loading={sites.loading ? 'Loading sites.' : false}
          {...(sites.error instanceof Error
            ? { error: sites.error.message }
            : {})}
          onRetry={() => void sites.refetch()}
          empty={<EmptyState title="No sites found" kind="records" />}
        />
        <Button asChild variant="secondary">
          <Link to={`/organizations/${organizationId}`}>
            Manage organization and create sites
          </Link>
        </Button>
      </Panel>
      <Panel title="People and access">
        <Button asChild variant="secondary">
          <Link to={`/organizations/${organizationId}/people`}>
            Manage staff and permissions
          </Link>
        </Button>
      </Panel>
      <Panel
        title="Personal preferences"
        description="Your personal preferences do not change institutional policy."
      >
        <Button asChild variant="ghost">
          <Link to="/me/settings">Personal settings</Link>
        </Button>
      </Panel>
    </PageFrame>
  );
}
