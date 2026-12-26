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
import { InstitutionalSettingsPage as OrganizationSettings } from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { OrganizationSecurityEventsPanel } from '../components/organization-security-events-panel.js';
import { OrganizationSessionPolicyPanel } from '../components/organization-session-policy-panel.js';
import { OrganizationNativeMediaPanel } from '../components/organization-native-media-panel.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordPath } from '../lib/record-routes.js';

type Site =
  paths['/api/v1/organizations/{organizationId}/sites']['get']['responses'][200]['content']['application/json']['items'][number];

const timezones = [
  'America/Los_Angeles',
  'America/Chicago',
  'America/New_York',
] as const;

type OrganizationTimezone = (typeof timezones)[number];

function isTimezone(value: string): value is OrganizationTimezone {
  return timezones.some((timezone) => timezone === value);
}

export function InstitutionalSettingsPage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const command = useRef<string | undefined>(undefined);
  const headers = { 'x-becomuna-organization': organizationId };
  const canManageOrganization = Boolean(
    session &&
    session.workspace.state === 'resolved' &&
    session.workspace.organizationId === organizationId &&
    !session.workspace.siteScoped &&
    session.workspace.capabilities.includes('manage_organization'),
  );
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
  const settings = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:settings:${canManageOrganization}`,
    async (signal) => {
      if (!canManageOrganization) return null;
      return unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/settings', {
          headers,
          signal,
          params: { path: { organizationId } },
        }),
      );
    },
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
  const breadcrumbs = (
    <nav aria-label="Breadcrumb">
      <Link to="/organizations">Organizations</Link>
      <span aria-hidden="true"> / </span>
      <Link
        to={recordPath({
          kind: 'organization',
          organizationId: organizationId,
        })}
      >
        Organization
      </Link>
      <span aria-hidden="true"> / </span>
      <span aria-current="page">Organization settings</span>
    </nav>
  );
  const sitesPanel = (
    <Panel title="Sites" description="Select a site to manage its settings.">
      {sites.data?.complete === false ? (
        <Notice tone="attention">
          Additional sites may exist. This directory displays only the bounded
          portion returned so far.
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
        <Link
          to={recordPath({
            kind: 'organization',
            organizationId: organizationId,
          })}
        >
          Manage organization and create sites
        </Link>
      </Button>
    </Panel>
  );
  const storedTimezone = settings.data?.timezone;
  const timezone =
    storedTimezone && isTimezone(storedTimezone)
      ? storedTimezone
      : 'America/Los_Angeles';

  if (
    canManageOrganization &&
    organization.data &&
    settings.data &&
    !settings.error
  ) {
    return (
      <OrganizationSettings
        organization={organization.data.name}
        settings={{ email: settings.data.email, timezone }}
        breadcrumbs={breadcrumbs}
        onSave={async (next) => {
          if (!isTimezone(next.timezone)) {
            throw new Error('Choose Pacific, Central or Eastern.');
          }
          command.current ??= crypto.randomUUID();
          unwrap(
            await client.PUT(
              '/api/v1/organizations/{organizationId}/settings',
              {
                headers: { ...headers, 'Idempotency-Key': command.current },
                params: { path: { organizationId } },
                body: {
                  id: command.current,
                  email: next.email,
                  timezone: next.timezone,
                },
              },
            ),
          );
          command.current = undefined;
          await settings.refetch();
        }}
      >
        {session && session.workspace.organizationId !== organizationId ? (
          <Notice tone="info">
            This profile and site list are for the organization in this address.
          </Notice>
        ) : null}
        <OrganizationSessionPolicyPanel organizationId={organizationId} />
        <OrganizationSecurityEventsPanel organizationId={organizationId} />
        <OrganizationNativeMediaPanel organizationId={organizationId} />
        {sitesPanel}
        <Panel
          title="Go Links"
          description="Short links that open a site or a class registration."
        >
          <Button asChild variant="secondary">
            <Link to={`/organizations/${organizationId}/go-links`}>
              Manage Go Links
            </Link>
          </Button>
        </Panel>
      </OrganizationSettings>
    );
  }

  return (
    <PageFrame id="main-content" width="standard" tabIndex={-1}>
      <PageHeader
        title="Organization settings"
        subtitle={
          organization.data?.name ||
          'Organization profile and the sites that belong to it.'
        }
        breadcrumbs={breadcrumbs}
      />
      <Stack>
        {session && session.workspace.organizationId !== organizationId ? (
          <Notice tone="info">
            This profile and site list are for the organization in this address.
          </Notice>
        ) : null}
        <QueryState
          loading={
            organization.loading || (canManageOrganization && settings.loading)
              ? 'Reading organization settings.'
              : undefined
          }
          error={
            organization.error instanceof Error
              ? organization.error.message
              : settings.error instanceof Error
                ? settings.error.message
                : undefined
          }
          onRetry={() => {
            void organization.refetch();
            void settings.refetch();
          }}
        >
          {organization.data ? (
            <Panel title="General">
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
              {canManageOrganization ? null : (
                <Notice tone="info">
                  Saving the organization contact email and time zone requires
                  organization management.
                </Notice>
              )}
            </Panel>
          ) : null}
        </QueryState>
        {sitesPanel}
      </Stack>
    </PageFrame>
  );
}
