import {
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
import { Link, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { SettingsDirectory } from '../components/settings-directory.js';
import {
  SettingsPageIndex,
  SettingsSection,
  useSettingsHash,
} from '../components/settings-location.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import {
  settingsContextFromSession,
  siteSettingsGroups,
} from '../lib/settings-catalog.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Space =
  paths['/api/v1/organizations/{organizationId}/spaces']['get']['responses'][200]['content']['application/json']['items'][number];

const spaceColumns: DirectoryColumn<Space>[] = [
  { id: 'name', title: 'Space', render: (space) => space.name },
  { id: 'kind', title: 'Type', render: (space) => space.kind },
  {
    id: 'capacity',
    title: 'Capacity',
    render: (space) => space.capacity ?? 'Not specified',
  },
  { id: 'status', title: 'Status', render: (space) => space.status },
];

function slugError(value: unknown) {
  const slug = formText(value).trim();
  return slug.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)
    ? undefined
    : 'Use lowercase letters, numbers and single hyphens.';
}

export function SiteSettingsPage() {
  const { organizationId = '', siteId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId, siteId };
  const sitePath = `/organizations/${organizationId}/sites/${siteId}`;
  const site = useSdkQuery(
    `${scopeKey}:site-settings:${organizationId}:${siteId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}',
          { headers, signal, params: { path } },
        ),
      ),
  );
  const workspace = session?.workspace;
  const canManageSite =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    workspace.capabilities.includes('manage_organization') &&
    (!workspace.siteScoped || workspace.siteId === siteId);
  // These existing commands still require organization-level authority.
  // A delegated site leader can use site-scoped Launch Studio and branding.
  const canManageOrganization = canManageSite && !workspace.siteScoped;
  const spaces = useSdkQuery(
    `${scopeKey}:site-spaces:${organizationId}:${siteId}`,
    async (signal) => {
      if (!canManageSite)
        return { items: [], complete: true, nextCursor: null };
      const directory = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/organizations/{organizationId}/spaces', {
              headers,
              signal,
              params: {
                path: { organizationId },
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 10, signal },
      );
      return {
        ...directory,
        items: directory.items.filter((space) => space.siteId === siteId),
      };
    },
  );
  const data = site.data;
  const context = session ? settingsContextFromSession(session) : undefined;
  const groups =
    context && data
      ? siteSettingsGroups({
          context,
          organizationId,
          siteId,
          operationId: data.operationId,
          canManageSite,
          canManageOrganization,
        })
      : [];
  useSettingsHash(Boolean(data));
  const sections = [
    { id: 'general', label: 'General' },
    ...groups.map((group) => ({ id: group.id, label: group.title })),
    ...(canManageOrganization && data && data.status !== 'closed'
      ? [{ id: 'route-identity', label: 'Route identity' }]
      : []),
    ...(canManageOrganization ? [{ id: 'lifecycle', label: 'Lifecycle' }] : []),
    ...(canManageSite ? [{ id: 'spaces', label: 'Learning spaces' }] : []),
    ...(canManageOrganization && data && data.status !== 'closed'
      ? [{ id: 'create-space', label: 'Create space' }]
      : []),
  ];

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Site settings"
        subtitle={data?.name || 'Manage your learning site'}
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link to={`/organizations/${organizationId}/settings`}>
              Institutional settings
            </Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">Site settings</span>
          </nav>
        }
      />
      <QueryState
        loading={site.loading ? 'Reading site settings.' : undefined}
        error={site.error instanceof Error ? site.error.message : undefined}
        onRetry={() => void site.refetch()}
      >
        {data ? (
          <Stack>
            <SettingsPageIndex items={sections} />
            <SettingsSection id="general">
              <Panel title="General">
                <RecordFacts
                  label="Site details"
                  columns={2}
                  items={[
                    { id: 'name', label: 'Site name', value: data.name },
                    { id: 'kind', label: 'Site type', value: data.kind },
                    {
                      id: 'timezone',
                      label: 'Time zone',
                      value: data.timezone,
                    },
                    { id: 'status', label: 'Status', value: data.status },
                  ]}
                />
                <p>
                  Name, type and time zone are established at site creation.
                  Editing these fields is not available yet.
                </p>
              </Panel>
            </SettingsSection>
            {canManageSite ? (
              <>
                <SettingsDirectory groups={groups} />
                {canManageOrganization && data.status !== 'closed' ? (
                  <SettingsSection id="route-identity">
                    <Panel
                      title="Site URL identity"
                      description="Claim stable route names, not DNS domains. Existing route names cannot be renamed here."
                    >
                      <OperationForm
                        draftKey={sitePath}
                        fields={[
                          {
                            name: 'organizationSlug',
                            label: 'Organization route name',
                            required: true,
                            validate: slugError,
                          },
                          {
                            name: 'siteSlug',
                            label: 'Site route name',
                            required: true,
                            validate: slugError,
                          },
                        ]}
                        submitLabel="Claim route identity"
                        onSubmit={async (values) =>
                          unwrap(
                            await client.POST(
                              '/api/v1/organizations/{organizationId}/sites/{siteId}/route-identity',
                              {
                                headers,
                                params: { path },
                                body: {
                                  organizationSlug: formText(
                                    values['organizationSlug'],
                                  ).trim(),
                                  siteSlug: formText(values['siteSlug']).trim(),
                                },
                              },
                            ),
                          )
                        }
                        onSuccess={async (result) => {
                          const resolved = unwrap(
                            await client.GET(
                              '/api/v1/site-route-identities/{organizationSlug}/{siteSlug}',
                              {
                                headers,
                                params: {
                                  path: {
                                    organizationSlug: result.organizationSlug,
                                    siteSlug: result.siteSlug,
                                  },
                                },
                              },
                            ),
                          );
                          if (
                            resolved.siteId !== siteId ||
                            resolved.organizationId !== organizationId
                          )
                            throw new Error(
                              'Route identity readback mismatch.',
                            );
                        }}
                      />
                    </Panel>
                  </SettingsSection>
                ) : null}
                {canManageOrganization ? (
                  <SettingsSection id="lifecycle">
                    <Panel
                      title="Site lifecycle"
                      description="Closing requires no active staff or open learning. Existing records are retained."
                    >
                      <OperationForm
                        draftKey={`${sitePath}:${data.revision}`}
                        fields={[
                          {
                            name: 'confirm',
                            label:
                              data.status === 'closed'
                                ? 'Confirm reopening this site'
                                : 'Confirm closing this site',
                            type: 'checkbox',
                            validate: (value) =>
                              value === true
                                ? undefined
                                : 'Confirm before applying.',
                          },
                        ]}
                        submitLabel={
                          data.status === 'closed'
                            ? 'Reopen site'
                            : 'Close site'
                        }
                        submitTone={
                          data.status === 'closed' ? 'primary' : 'danger'
                        }
                        onSubmit={async (values) =>
                          unwrap(
                            await client.POST(
                              '/api/v1/organizations/{organizationId}/sites/{siteId}/transitions',
                              {
                                headers,
                                params: { path },
                                body: {
                                  id: values.idempotencyKey,
                                  expectedRevision: data.revision,
                                  action:
                                    data.status === 'closed'
                                      ? 'reopen'
                                      : 'close',
                                },
                              },
                            ),
                          )
                        }
                        refresh={[site.refetch]}
                      />
                    </Panel>
                  </SettingsSection>
                ) : null}
                <SettingsSection id="spaces">
                  <Panel title="Learning spaces">
                    {spaces.data?.complete === false ? (
                      <Notice tone="attention">
                        Additional spaces may exist outside the loaded
                        directory.
                      </Notice>
                    ) : null}
                    <DirectoryTable
                      label="Learning spaces"
                      caption="Persisted spaces at this site."
                      rows={spaces.data?.items ?? []}
                      columns={spaceColumns}
                      rowKey={(space) => space.id}
                      loading={spaces.loading ? 'Loading spaces.' : false}
                      {...(spaces.error instanceof Error
                        ? { error: spaces.error.message }
                        : {})}
                      onRetry={() => void spaces.refetch()}
                      empty={
                        <EmptyState
                          title={
                            spaces.data?.complete === false
                              ? 'No spaces in the loaded portion'
                              : 'No learning spaces'
                          }
                          kind="records"
                        />
                      }
                    />
                  </Panel>
                </SettingsSection>
                {canManageOrganization && data.status !== 'closed' ? (
                  <SettingsSection id="create-space">
                    <Panel title="Create learning space">
                      <OperationForm
                        draftKey={sitePath}
                        fields={[
                          {
                            name: 'name',
                            label: 'Space name',
                            required: true,
                          },
                          {
                            name: 'kind',
                            label: 'Space type',
                            type: 'select',
                            required: true,
                            options: [
                              { value: 'classroom', label: 'Classroom' },
                              { value: 'hall', label: 'Hall' },
                              { value: 'lab', label: 'Lab' },
                              { value: 'office', label: 'Office' },
                              { value: 'outdoor', label: 'Outdoor' },
                              { value: 'virtual', label: 'Virtual' },
                              { value: 'other', label: 'Other' },
                            ],
                          },
                          {
                            name: 'capacity',
                            label: 'Capacity',
                            type: 'number',
                            validate: (value) =>
                              value === '' ||
                              (typeof value === 'number' &&
                                Number.isInteger(value) &&
                                value >= 0 &&
                                value <= 100000)
                                ? undefined
                                : 'Enter a whole number from 0 to 100000.',
                          },
                        ]}
                        submitLabel="Create space"
                        successLabel="Space created."
                        refresh={[spaces.refetch]}
                        onSubmit={async (values) =>
                          unwrap(
                            await client.POST(
                              '/api/v1/organizations/{organizationId}/spaces',
                              {
                                headers,
                                params: { path: { organizationId } },
                                body: {
                                  id: values.idempotencyKey,
                                  siteId,
                                  name: formText(values['name']).trim(),
                                  kind: formText(values['kind']),
                                  ...(typeof values['capacity'] === 'number'
                                    ? { capacity: values['capacity'] }
                                    : {}),
                                },
                              },
                            ),
                          )
                        }
                        renderResult={(space) => (
                          <RecordFacts
                            label="Created learning space"
                            columns={2}
                            items={[
                              { id: 'name', label: 'Name', value: space.name },
                              { id: 'kind', label: 'Type', value: space.kind },
                              {
                                id: 'status',
                                label: 'Status',
                                value: space.status,
                              },
                              {
                                id: 'capacity',
                                label: 'Capacity',
                                value: space.capacity ?? 'Not specified',
                              },
                            ]}
                          />
                        )}
                        onSuccess={(space) => {
                          if (space.siteId !== siteId)
                            throw new Error('Created space site mismatch.');
                        }}
                      />
                    </Panel>
                  </SettingsSection>
                ) : null}
                {!canManageOrganization ? (
                  <Notice tone="attention">
                    Organization-level route identity, facilities, lifecycle and
                    staff commands require an organization administrator.
                  </Notice>
                ) : null}
              </>
            ) : (
              <Notice tone="attention">
                Your current workspace does not authorize site changes.
              </Notice>
            )}
          </Stack>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
