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
import { Link, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { SiteDeviceAdministration } from '../components/site-device-administration.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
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
  // Device administration runs in the selected operation workspace.
  const canManageDevices =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    Boolean(workspace.operationId) &&
    workspace.capabilities.includes('manage_devices') &&
    (!workspace.siteId || workspace.siteId === siteId);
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
  const profile = useSdkQuery(
    scopeKey + ':site-profile:' + sitePath,
    async (signal) =>
      canManageSite
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
              { headers, signal, params: { path } },
            ),
          )
        : null,
  );
  const saved = profile.data;
  const data = site.data;

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Site settings"
        subtitle={data?.name || 'Manage your learning site'}
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link to={`/organizations/${organizationId}/settings`}>
              Organization settings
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
              {canManageSite ? (
                <QueryState
                  loading={
                    profile.loading ? 'Loading site profile.' : undefined
                  }
                  error={
                    profile.error instanceof Error
                      ? profile.error.message
                      : undefined
                  }
                  onRetry={() => void profile.refetch()}
                >
                  {saved ? (
                    <Stack>
                      <RecordFacts
                        label="Institution and routes"
                        columns={2}
                        items={[
                          {
                            id: 'organization',
                            label: 'Organization',
                            value: saved.organizationName,
                          },
                          {
                            id: 'organizationSlug',
                            label: 'Organization route',
                            value: saved.organizationSlug ?? 'Unclaimed',
                          },
                          {
                            id: 'siteSlug',
                            label: 'Site route',
                            value: saved.siteSlug ?? 'Unclaimed',
                          },
                          {
                            id: 'address',
                            label: 'Address',
                            value:
                              Object.values(saved.address ?? {})
                                .filter(
                                  (value) =>
                                    typeof value === 'string' ||
                                    typeof value === 'number',
                                )
                                .join(', ') || 'Not specified',
                          },
                        ]}
                      />
                      {['active', 'draft'].includes(saved.status) ? (
                        <OperationForm
                          draftKey={sitePath + ':' + saved.profileRevision}
                          fields={[
                            {
                              name: 'name',
                              label: 'Site display name',
                              initialValue: saved.name,
                              required: true,
                            },
                            {
                              name: 'timezone',
                              label: 'IANA time zone',
                              initialValue: saved.timezone,
                              required: true,
                            },
                          ]}
                          submitLabel="Save site profile"
                          successLabel="Site profile saved."
                          onSubmit={async (values) =>
                            unwrap(
                              await client.POST(
                                '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
                                {
                                  headers,
                                  params: { path },
                                  body: {
                                    id: values.idempotencyKey,
                                    expected: {
                                      siteId,
                                      organizationId,
                                      profileRevision: saved.profileRevision,
                                      name: saved.name,
                                      timezone: saved.timezone,
                                      status: saved.status,
                                    },
                                    name: formText(values.name).trim(),
                                    timezone: formText(values.timezone).trim(),
                                  },
                                },
                              ),
                            )
                          }
                          refresh={[site.refetch, profile.refetch]}
                        />
                      ) : (
                        <Notice tone="info">
                          Profile editing is unavailable while this site is{' '}
                          {saved.status}.
                        </Notice>
                      )}
                    </Stack>
                  ) : null}
                </QueryState>
              ) : null}
            </Panel>
            {canManageSite ? (
              <>
                {data.operationId ? (
                  <Panel title="Brand and website">
                    <Button asChild variant="secondary">
                      <Link
                        to={`/organizations/${organizationId}/operations/${data.operationId}/sites/${siteId}/website`}
                      >
                        Manage website and brand
                      </Link>
                    </Button>
                  </Panel>
                ) : null}
                {canManageOrganization &&
                saved &&
                !saved.siteSlug &&
                data.status !== 'closed' ? (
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
                          initialValue: saved.organizationSlug ?? '',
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
                      refresh={[profile.refetch]}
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
                          throw new Error('Route identity readback mismatch.');
                      }}
                    />
                  </Panel>
                ) : null}
                {canManageOrganization ? (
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
                        data.status === 'closed' ? 'Reopen site' : 'Close site'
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
                                  data.status === 'closed' ? 'reopen' : 'close',
                              },
                            },
                          ),
                        )
                      }
                      refresh={[site.refetch, profile.refetch]}
                    />
                  </Panel>
                ) : null}
                <Panel title="Learning spaces">
                  {spaces.data?.complete === false ? (
                    <Notice tone="attention">
                      Additional spaces may exist outside the loaded directory.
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
                {canManageDevices && data.status === 'active' ? (
                  <SiteDeviceAdministration siteId={siteId} />
                ) : null}
                {canManageOrganization && data.status !== 'closed' ? (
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
                ) : null}
                <Panel title="Launch Studio">
                  <Button asChild variant="secondary">
                    <Link to={`${sitePath}/launch`}>Open Launch Studio</Link>
                  </Button>
                </Panel>
                {canManageOrganization ? (
                  <Panel title="People and access">
                    <Button asChild variant="secondary">
                      <Link to={`/organizations/${organizationId}/people`}>
                        Manage staff and permissions
                      </Link>
                    </Button>
                    <Button asChild variant="secondary">
                      <Link to={`/organizations/${organizationId}`}>
                        Manage organization and operations
                      </Link>
                    </Button>
                  </Panel>
                ) : (
                  <Notice tone="attention">
                    Organization-level route identity, facilities, lifecycle and
                    staff commands require an organization administrator.
                  </Notice>
                )}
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
