import {
  Button,
  DirectoryTable,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  QueryState,
  RecordFacts,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SettingsDirectory } from '../components/settings-directory.js';
import {
  SettingsPageIndex,
  SettingsSection,
  useSettingsHash,
} from '../components/settings-location.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import {
  organizationSettingsGroups,
  settingsContextFromSession,
} from '../lib/settings-catalog.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Site =
  paths['/api/v1/organizations/{organizationId}/sites']['get']['responses'][200]['content']['application/json']['items'][number];

export function InstitutionalSettingsPage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const organization = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:settings-profile`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}', {
          headers,
          signal,
          params: { path: { organizationId } },
        }),
      ),
  );
  const sites = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:settings-sites`,
    async (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/organizations/{organizationId}/sites', {
              headers,
              signal,
              params: {
                path: { organizationId },
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 10, signal },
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
      { id: 'kind', title: 'Site type', render: (site) => site.kind },
      { id: 'timezone', title: 'Time zone', render: (site) => site.timezone },
      { id: 'status', title: 'Status', render: (site) => site.status },
    ],
    [organizationId],
  );
  const context = session ? settingsContextFromSession(session) : undefined;
  const groups = context
    ? organizationSettingsGroups(context, organizationId)
    : [];
  const aligned = session?.workspace.organizationId === organizationId;
  useSettingsHash(!organization.loading);
  const sections = [
    { id: 'general', label: 'General' },
    { id: 'sites', label: 'Sites' },
    ...groups.map((group) => ({ id: group.id, label: group.title })),
  ];

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Institutional settings"
        subtitle="Organization profile, sites and the configuration workspaces already available for this institution."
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
      <Stack>
        <SettingsPageIndex items={sections} />
        {session && !aligned ? (
          <Notice tone="info">
            Select this organization in the workspace to open its configuration
            links. The profile and site list below are read for the organization
            in this address.
          </Notice>
        ) : null}
        <SettingsSection id="general">
          <Panel title="General">
            <QueryState
              loading={
                organization.loading ? 'Reading organization.' : undefined
              }
              error={
                organization.error instanceof Error
                  ? organization.error.message
                  : undefined
              }
              onRetry={() => void organization.refetch()}
            >
              {organization.data ? (
                <RecordFacts
                  label="Institutional profile"
                  columns={2}
                  items={[
                    {
                      id: 'name',
                      label: 'Organization name',
                      value: organization.data.name,
                    },
                    {
                      id: 'legalName',
                      label: 'Legal name',
                      value: organization.data.legalName || 'Not specified',
                    },
                    {
                      id: 'status',
                      label: 'Status',
                      value: organization.data.status,
                    },
                  ]}
                />
              ) : null}
            </QueryState>
            <Notice tone="info">
              Institutional contact email, default time zone and profile editing
              are not yet available. Site time zones are managed separately.
            </Notice>
          </Panel>
        </SettingsSection>
        <SettingsSection id="sites">
          <Panel
            title="Sites"
            description="Select a site to manage its settings."
          >
            {sites.data?.complete === false ? (
              <Notice tone="attention">
                Additional sites may exist. This directory displays only the
                bounded portion returned so far.
              </Notice>
            ) : null}
            <DirectoryTable
              label="Site settings"
              caption="Authorized sites for the current organization."
              rows={sites.data?.items ?? []}
              columns={columns}
              rowKey={(site) => site.id}
              loading={sites.loading ? 'Loading sites.' : false}
              {...(sites.error instanceof Error
                ? { error: sites.error.message }
                : {})}
              onRetry={() => void sites.refetch()}
              empty={
                <EmptyState
                  title={
                    sites.data?.complete === false
                      ? 'No sites in the loaded portion'
                      : 'No sites found'
                  }
                  kind="records"
                />
              }
            />
            <Button asChild variant="secondary">
              <Link to={`/organizations/${organizationId}`}>
                Manage organization and create sites
              </Link>
            </Button>
          </Panel>
        </SettingsSection>
        <SettingsDirectory groups={groups} />
      </Stack>
    </PageFrame>
  );
}
