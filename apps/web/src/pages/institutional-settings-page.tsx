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
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/sites', {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 25 } },
        }),
      ),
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
          caption="First 25 authorized sites. Manage the full directory from the organization."
          rows={sites.data?.items || []}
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
    </PageFrame>
  );
}
