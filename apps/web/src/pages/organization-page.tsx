import {
  Button,
  DirectoryTable,
  EmptyState,
  PageFrame,
  QueryState,
  RecordFacts,
  RecordHeader,
  RecordLayout,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Operation = {
  id: string;
  name: string;
  kind: string;
  status: string;
  entityRefId: string;
};

type Site = {
  id: string;
  name: string;
  kind: string;
  timezone: string;
  status: string;
  entityRefId: string;
};

export function OrganizationPage() {
  const { organizationId = '' } = useParams();
  const { context } = useApiContext();
  const { scopeKey, session } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const canManage =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const record = useSdkQuery(
    `${scopeKey}:organization:${organizationId}`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}',
        {
          headers,
          signal,
          params: { path: { organizationId } },
        },
      );
      return unwrap(response);
    },
  );
  const operations = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:operations`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/operations',
        {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 25 } },
        },
      );
      return unwrap(response);
    },
  );
  const sites = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:sites`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/sites',
        {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 25 } },
        },
      );
      return unwrap(response);
    },
  );
  const operationColumns = useMemo<DirectoryColumn<Operation>[]>(
    () => [
      { id: 'name', title: 'Operation', render: (item) => item.name },
      { id: 'kind', title: 'Kind', render: (item) => item.kind },
      { id: 'status', title: 'Status', render: (item) => item.status },
      {
        id: 'id',
        title: 'Reference',
        render: (item) => <code>{item.id}</code>,
      },
    ],
    [],
  );
  const siteColumns = useMemo<DirectoryColumn<Site>[]>(
    () => [
      {
        id: 'name',
        title: 'Site',
        render: (item) =>
          canManage ? (
            <Link
              to={`/organizations/${organizationId}/sites/${item.id}/launch`}
            >
              {item.name}
            </Link>
          ) : (
            item.name
          ),
      },
      { id: 'kind', title: 'Kind', render: (item) => item.kind },
      { id: 'timezone', title: 'Timezone', render: (item) => item.timezone },
      { id: 'status', title: 'Status', render: (item) => item.status },
    ],
    [canManage, organizationId],
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <QueryState
        loading={
          record.loading
            ? 'Reading the persisted organization record.'
            : undefined
        }
        error={record.error instanceof Error ? record.error.message : undefined}
        onRetry={() => void record.refetch()}
      >
        {record.data ? (
          <RecordLayout
            header={
              <RecordHeader
                eyebrow="Organization"
                title={record.data.name}
                subtitle={
                  record.data.legalName || 'Authorized organization record'
                }
                status={
                  <StatusBadge>{record.data.status}</StatusBadge>
                }
                focusOnMount
                breadcrumbs={
                  <nav aria-label="Breadcrumb">
                    <Link to="/organizations">Organizations</Link>
                    <span aria-hidden="true"> / </span>
                    <span aria-current="page">{record.data.name}</span>
                  </nav>
                }
                actions={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      void record.refetch();
                      void operations.refetch();
                      void sites.refetch();
                    }}
                  >
                    Re-read records
                  </Button>
                }
              />
            }
            main={
              <div className="record-stack">
                <nav
                  className="institutional-navigation"
                  aria-label="Institutional administration"
                >
                  <Link to={`/organizations/${organizationId}`}>Overview</Link>
                  <Link to={`/organizations/${organizationId}/people`}>
                    People and access
                  </Link>
                  <Link to={`/organizations/${organizationId}/relationships`}>
                    Networks and affiliations
                  </Link>
                  <Link to={`/organizations/${organizationId}/classification`}>
                    Classification
                  </Link>
                  {canManage ? (
                    <Link to={`/organizations/${organizationId}/surveys`}>
                      Surveys
                    </Link>
                  ) : null}
                  {canManage ? (
                    <Link to={`/organizations/${organizationId}/campaigns`}>
                      Campaigns
                    </Link>
                  ) : null}
                  {session?.workspace.capabilities.includes('read_finance') ? (
                    <Link to={`/organizations/${organizationId}/billing`}>
                      Billing
                    </Link>
                  ) : null}
                  {session?.workspace.capabilities.includes('write_finance') ? (
                    <Link to={`/organizations/${organizationId}/purchasing`}>
                      Purchasing and licensing
                    </Link>
                  ) : null}
                  {canManage ||
                  session?.workspace.capabilities.includes('write_finance') ? (
                    <Link to={`/organizations/${organizationId}/funding`}>
                      Funding
                    </Link>
                  ) : null}
                  {session?.workspace.capabilities.includes(
                    'write_enrollment',
                  ) ? (
                    <Link
                      to={`/organizations/${organizationId}/professional-services`}
                    >
                      Professional services
                    </Link>
                  ) : null}
                  <Link to={`/organizations/${organizationId}/settings`}>
                    Settings
                  </Link>
                </nav>
                <RecordFacts
                  label="Organization details"
                  columns={2}
                  items={[
                    {
                      id: 'id',
                      label: 'Organization ID',
                      value: <code>{record.data.id}</code>,
                    },
                    {
                      id: 'entity-ref',
                      label: 'Entity reference',
                      value: <code>{record.data.entityRefId}</code>,
                    },
                    {
                      id: 'status',
                      label: 'Status',
                      value: record.data.status,
                    },
                    {
                      id: 'legal-name',
                      label: 'Legal name',
                      value: record.data.legalName || 'Not set',
                    },
                  ]}
                />
                <WorkspacePanel
                  title="Operations"
                  description="Institutional, school, community, and partner activity under this organization."
                >
                  <DirectoryTable
                    label="Operations"
                    caption="Authorized operations in deterministic order."
                    rows={operations.data?.items || []}
                    columns={operationColumns}
                    rowKey={(item) => item.id}
                    loading={operations.loading ? 'Loading operations.' : false}
                    {...(operations.error instanceof Error
                      ? { error: operations.error.message }
                      : {})}
                    onRetry={() => void operations.refetch()}
                    empty={
                      <EmptyState title="No operations found" kind="records" />
                    }
                  />
                </WorkspacePanel>
                <WorkspacePanel
                  title="Sites"
                  description="Authorized learning and service locations for the organization."
                >
                  <DirectoryTable
                    label="Sites"
                    caption="Actual location, timezone, kind, and persisted status."
                    rows={sites.data?.items || []}
                    columns={siteColumns}
                    rowKey={(item) => item.id}
                    loading={sites.loading ? 'Loading sites.' : false}
                    {...(sites.error instanceof Error
                      ? { error: sites.error.message }
                      : {})}
                    onRetry={() => void sites.refetch()}
                    empty={<EmptyState title="No sites found" kind="records" />}
                  />
                </WorkspacePanel>
              </div>
            }
            rail={
              <div className="rail-stack">
                <WorkspaceNotice tone="success">
                  These views are independent API readbacks. Creation does not
                  imply accreditation, operating approval, ownership, or public
                  publication.
                </WorkspaceNotice>
                {canManage ? (
                  <>
                    <WorkspacePanel title="Establish operation">
                      <OperationForm
                        compact
                        fields={[
                          {
                            name: 'name',
                            label: 'Operation name',
                            required: true,
                          },
                          {
                            name: 'kind',
                            label: 'Kind',
                            type: 'select',
                            required: true,
                            options: [
                              { value: 'school', label: 'School' },
                              {
                                value: 'community_learning',
                                label: 'Community learning',
                              },
                              {
                                value: 'workforce_training',
                                label: 'Workforce training',
                              },
                              {
                                value: 'adult_learning',
                                label: 'Adult learning',
                              },
                              {
                                value: 'youth_learning',
                                label: 'Youth learning',
                              },
                              {
                                value: 'online_learning',
                                label: 'Online learning',
                              },
                              { value: 'other', label: 'Other' },
                            ],
                          },
                        ]}
                        submitLabel="Create operation"
                        onSubmit={async (values) => {
                          const response = await client.POST(
                            '/api/v1/organizations/{organizationId}/operations',
                            {
                              headers,
                              params: { path: { organizationId } },
                              body: {
                                id: crypto.randomUUID(),
                                name: formText(values['name']),
                                kind: formText(values['kind']),
                              },
                            },
                          );
                          const created = unwrap(response);
                          await operations.refetch();
                          return created;
                        }}
                      />
                    </WorkspacePanel>
                    <WorkspacePanel title="Create site">
                      <OperationForm
                        compact
                        fields={[
                          {
                            name: 'operationId',
                            label: 'Operation ID',
                            required: true,
                            initialValue: context.operationId,
                          },
                          { name: 'name', label: 'Site name', required: true },
                          {
                            name: 'kind',
                            label: 'Kind',
                            type: 'select',
                            required: true,
                            options: [
                              { value: 'physical', label: 'Physical' },
                              { value: 'virtual', label: 'Virtual' },
                            ],
                          },
                          {
                            name: 'timezone',
                            label: 'Timezone',
                            required: true,
                            initialValue: 'America/Los_Angeles',
                          },
                        ]}
                        submitLabel="Create site"
                        onSubmit={async (values) => {
                          const response = await client.POST(
                            '/api/v1/organizations/{organizationId}/sites',
                            {
                              headers,
                              params: { path: { organizationId } },
                              body: {
                                id: crypto.randomUUID(),
                                operationId: formText(values['operationId']),
                                name: formText(values['name']),
                                kind: formText(values['kind']),
                                timezone: formText(values['timezone']),
                              },
                            },
                          );
                          const created = unwrap(response);
                          await sites.refetch();
                          return created;
                        }}
                      />
                    </WorkspacePanel>
                    <WorkspacePanel title="Create space">
                      <OperationForm
                        compact
                        fields={[
                          {
                            name: 'siteId',
                            label: 'Site ID',
                            required: true,
                            initialValue: context.siteId,
                          },
                          { name: 'name', label: 'Space name', required: true },
                          {
                            name: 'kind',
                            label: 'Kind',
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
                          },
                        ]}
                        submitLabel="Create space"
                        onSubmit={async (values) => {
                          const response = await client.POST(
                            '/api/v1/organizations/{organizationId}/spaces',
                            {
                              headers,
                              params: { path: { organizationId } },
                              body: {
                                id: crypto.randomUUID(),
                                siteId: formText(values['siteId']),
                                name: formText(values['name']),
                                kind: formText(values['kind']),
                                ...(typeof values['capacity'] === 'number' &&
                                values['capacity'] > 0
                                  ? { capacity: values['capacity'] }
                                  : {}),
                              },
                            },
                          );
                          return unwrap(response);
                        }}
                      />
                    </WorkspacePanel>
                  </>
                ) : null}
              </div>
            }
          />
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
