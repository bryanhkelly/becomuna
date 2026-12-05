import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Input,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type PersonRow = {
  personId: string;
  givenName: string;
  familyName: string;
  roleCode: string;
  scopeKind: string;
  scopeId: string;
  validFrom: string | null;
  validTo: string | null;
};

type RoleRow = PersonRow & {
  assignmentId: string;
  state: string;
  revokedAt: string | null;
};

const roleOptions = [
  'teacher',
  'registrar',
  'room_facilitator',
  'site_leader',
  'learner',
  'guardian',
  'partner_administrator',
  'organization_administrator',
].map((value) => ({ value, label: value.replaceAll('_', ' ') }));

const scopeOptions = [
  'organization',
  'operation',
  'site',
  'network',
  'class',
].map((value) => ({ value, label: value }));

function isoDateTime(value: unknown): string {
  const text = formText(value);
  if (!text) return text;
  return new Date(text).toISOString();
}

export function InstitutionalPeoplePage() {
  const { organizationId = '' } = useParams();
  const { context } = useApiContext();
  const { scopeKey, session } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const [params, setParams] = useSearchParams();
  const [nameDraft, setNameDraft] = useState(params.get('name') || '');
  const [roleDraft, setRoleDraft] = useState(params.get('roleCode') || '');
  const name = params.get('name') || '';
  const roleCode = params.get('roleCode') || '';
  const cursor = params.get('cursor');
  const canManage =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const people = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:people:${name}:${roleCode}:${cursor || 'first'}`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/people',
        {
          headers,
          signal,
          params: {
            path: { organizationId },
            query: {
              limit: 25,
              ...(name ? { name } : {}),
              ...(roleCode ? { roleCode } : {}),
              ...(cursor ? { cursor } : {}),
            },
          },
        },
      );
      return unwrap(response);
    },
  );
  const roles = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:roles`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/role-assignments',
        {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 25 } },
        },
      );
      return unwrap(response);
    },
  );

  const peopleColumns = useMemo<DirectoryColumn<PersonRow>[]>(
    () => [
      {
        id: 'name',
        title: 'Person',
        render: (item) => `${item.givenName} ${item.familyName}`,
      },
      { id: 'role', title: 'Role', render: (item) => item.roleCode },
      {
        id: 'scope',
        title: 'Scope',
        render: (item) => `${item.scopeKind}: ${item.scopeId}`,
      },
      {
        id: 'person',
        title: 'Person ID',
        render: (item) => <code>{item.personId}</code>,
      },
    ],
    [],
  );
  const roleColumns = useMemo<DirectoryColumn<RoleRow>[]>(
    () => [
      {
        id: 'name',
        title: 'Recipient',
        render: (item) => `${item.givenName} ${item.familyName}`,
      },
      { id: 'role', title: 'Role', render: (item) => item.roleCode },
      { id: 'state', title: 'State', render: (item) => item.state },
      {
        id: 'scope',
        title: 'Scope',
        render: (item) => `${item.scopeKind}: ${item.scopeId}`,
      },
      {
        id: 'assignment',
        title: 'Assignment',
        render: (item) => <code>{item.assignmentId}</code>,
      },
      {
        id: 'validity',
        title: 'Effective period',
        render: (item) =>
          `${item.validFrom || 'pending'} - ${item.validTo || 'open'}`,
      },
    ],
    [],
  );

  function filterPeople() {
    const next = new URLSearchParams();
    if (nameDraft.trim()) next.set('name', nameDraft.trim());
    if (roleDraft.trim()) next.set('roleCode', roleDraft.trim());
    setParams(next);
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional administration"
        title="People and access"
        subtitle="Distinct Persons, accounts, role assignments, operation placements, and effective scopes."
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link to="/organizations">Organizations</Link>
            <span aria-hidden="true"> / </span>
            <Link to={`/organizations/${organizationId}`}>Organization</Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">People and access</span>
          </nav>
        }
      />
      <WorkspaceNotice tone="attention">
        An account, Person, role, operation placement, and Class staffing
        assignment are separate records. A role does not grant identity access,
        and an operation placement does not grant Class gradebook authority.
      </WorkspaceNotice>
      <WorkspacePanel
        title="People directory"
        description="Bounded, server-filtered records. Duplicate names do not imply identical Persons."
      >
        <div className="directory-filters">
          <Field label="Name prefix">
            <Input
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
            />
          </Field>
          <Field label="Role code">
            <Input
              value={roleDraft}
              onChange={(event) => setRoleDraft(event.target.value)}
            />
          </Field>
          <Button type="button" variant="outline" onClick={filterPeople}>
            Apply filters
          </Button>
        </div>
        <DirectoryTable
          label="People"
          caption="People visible only within the current organization scope."
          rows={people.data?.items || []}
          columns={peopleColumns}
          rowKey={(item) =>
            `${item.personId}:${item.scopeKind}:${item.scopeId}`
          }
          loading={people.loading ? 'Loading people.' : false}
          {...(people.error instanceof Error
            ? { error: people.error.message }
            : {})}
          onRetry={() => void people.refetch()}
          empty={<EmptyState title="No people found" kind="records" />}
          pagination={
            <div className="pagination-controls">
              <Button
                type="button"
                variant="outline"
                disabled={!cursor}
                onClick={() => window.history.back()}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!people.data?.nextCursor}
                onClick={() => {
                  if (!people.data?.nextCursor) return;
                  const next = new URLSearchParams(params);
                  next.set('cursor', people.data.nextCursor);
                  setParams(next);
                }}
              >
                Next
              </Button>
            </div>
          }
        />
      </WorkspacePanel>
      <WorkspacePanel
        title="Role assignments"
        description="Pending, accepted, expired, and revoked assignments with their effective scope."
      >
        <DirectoryTable
          label="Role assignments"
          caption="Authorized assignment records in deterministic order."
          rows={roles.data?.items || []}
          columns={roleColumns}
          rowKey={(item) => item.assignmentId}
          loading={roles.loading ? 'Loading role assignments.' : false}
          {...(roles.error instanceof Error
            ? { error: roles.error.message }
            : {})}
          onRetry={() => void roles.refetch()}
          empty={
            <EmptyState title="No role assignments found" kind="records" />
          }
        />
      </WorkspacePanel>
      {canManage ? (
        <div className="operations-grid">
          <WorkspacePanel title="Invite staff">
            <OperationForm
              fields={[
                { name: 'givenName', label: 'Given name', required: true },
                { name: 'familyName', label: 'Family name', required: true },
                { name: 'email', label: 'Email', required: true },
                { name: 'personId', label: 'Person ID', required: true },
                { name: 'accountId', label: 'Account ID', required: true },
                { name: 'grantId', label: 'Grant ID', required: true },
                { name: 'contactId', label: 'Contact ID', required: true },
                {
                  name: 'roleCode',
                  label: 'Role',
                  type: 'select',
                  options: roleOptions.filter(
                    (option) => option.value !== 'organization_administrator',
                  ),
                  required: true,
                },
                {
                  name: 'scopeKind',
                  label: 'Scope kind',
                  type: 'select',
                  options: scopeOptions,
                  required: true,
                },
                { name: 'scopeId', label: 'Scope ID', required: true },
              ]}
              submitLabel="Create invitation"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/invitations',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      assignmentId: crypto.randomUUID(),
                      personId: formText(values['personId']),
                      accountId: formText(values['accountId']),
                      grantId: formText(values['grantId']),
                      contactId: formText(values['contactId']),
                      givenName: formText(values['givenName']),
                      familyName: formText(values['familyName']),
                      email: formText(values['email']),
                      roleCode: formText(values['roleCode']) as
                        | 'teacher'
                        | 'registrar'
                        | 'room_facilitator'
                        | 'site_leader'
                        | 'learner'
                        | 'guardian'
                        | 'partner_administrator',
                      scopeKind: formText(values['scopeKind']) as
                        | 'organization'
                        | 'operation'
                        | 'site'
                        | 'network'
                        | 'class',
                      scopeId: formText(values['scopeId']),
                    },
                  },
                );
                const result = unwrap(response);
                await roles.refetch();
                return result;
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="Assign role">
            <OperationForm
              fields={[
                { name: 'personId', label: 'Person ID', required: true },
                {
                  name: 'roleCode',
                  label: 'Role',
                  type: 'select',
                  options: roleOptions,
                  required: true,
                },
                {
                  name: 'scopeKind',
                  label: 'Scope kind',
                  type: 'select',
                  options: scopeOptions,
                  required: true,
                },
                { name: 'scopeId', label: 'Scope ID', required: true },
              ]}
              submitLabel="Assign role"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/role-assignments',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      assignmentId: crypto.randomUUID(),
                      personId: formText(values['personId']),
                      roleCode: formText(values['roleCode']) as
                        | 'teacher'
                        | 'registrar'
                        | 'room_facilitator'
                        | 'site_leader'
                        | 'learner'
                        | 'guardian'
                        | 'partner_administrator'
                        | 'organization_administrator',
                      scopeKind: formText(values['scopeKind']) as
                        | 'organization'
                        | 'operation'
                        | 'site'
                        | 'network'
                        | 'class',
                      scopeId: formText(values['scopeId']),
                    },
                  },
                );
                const result = unwrap(response);
                await roles.refetch();
                return result;
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="Accept role assignment">
            <OperationForm
              fields={[
                {
                  name: 'assignmentId',
                  label: 'Assignment ID',
                  required: true,
                },
              ]}
              submitLabel="Accept assignment"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/role-assignments/{assignmentId}/acceptance',
                  {
                    headers,
                    params: {
                      path: { assignmentId: formText(values['assignmentId']) },
                    },
                  },
                );
                const result = unwrap(response);
                await roles.refetch();
                return result;
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="Revoke role assignment">
            <OperationForm
              fields={[
                {
                  name: 'assignmentId',
                  label: 'Assignment ID',
                  required: true,
                },
              ]}
              submitLabel="Revoke assignment"
              submitTone="danger"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/role-assignments/{assignmentId}/revocation',
                  {
                    headers,
                    params: {
                      path: { assignmentId: formText(values['assignmentId']) },
                    },
                  },
                );
                const result = unwrap(response);
                await roles.refetch();
                return result;
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="Operation profile">
            <OperationForm
              fields={[
                { name: 'operationId', label: 'Operation ID', required: true },
                { name: 'personId', label: 'Person ID', required: true },
                { name: 'displayName', label: 'Display name', required: true },
                { name: 'localIdentifier', label: 'Local identifier' },
                { name: 'birthDate', label: 'Birth date (YYYY-MM-DD)' },
              ]}
              submitLabel="Save operation profile"
              onSubmit={async (values) => {
                const operationId = formText(values['operationId']);
                const profileId = crypto.randomUUID();
                const response = await client.PUT(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
                  {
                    headers,
                    params: {
                      path: { organizationId, operationId, profileId },
                    },
                    body: {
                      personId: formText(values['personId']),
                      displayName: formText(values['displayName']),
                      ...(formText(values['localIdentifier'])
                        ? {
                            localIdentifier: formText(
                              values['localIdentifier'],
                            ),
                          }
                        : {}),
                      ...(formText(values['birthDate'])
                        ? { birthDate: formText(values['birthDate']) }
                        : {}),
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="List operation profiles">
            <OperationForm
              fields={[
                { name: 'operationId', label: 'Operation ID', required: true },
              ]}
              submitLabel="Read profiles"
              onSubmit={async (values) => {
                const response = await client.GET(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        operationId: formText(values['operationId']),
                      },
                      query: { limit: 25 },
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="Place operation staff">
            <OperationForm
              fields={[
                { name: 'operationId', label: 'Operation ID', required: true },
                { name: 'personId', label: 'Person ID', required: true },
                {
                  name: 'role',
                  label: 'Staff role',
                  type: 'select',
                  options: [
                    'teacher',
                    'instructor',
                    'facilitator',
                    'tutor',
                    'assistant',
                    'grader',
                  ].map((value) => ({ value, label: value })),
                  required: true,
                },
                {
                  name: 'validFrom',
                  label: 'Valid from',
                  type: 'datetime-local',
                  required: true,
                },
                { name: 'validTo', label: 'Valid to', type: 'datetime-local' },
              ]}
              submitLabel="Place staff"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        operationId: formText(values['operationId']),
                      },
                    },
                    body: {
                      assignmentId: crypto.randomUUID(),
                      personId: formText(values['personId']),
                      role: formText(values['role']) as
                        | 'teacher'
                        | 'instructor'
                        | 'facilitator'
                        | 'tutor'
                        | 'assistant'
                        | 'grader',
                      validFrom: isoDateTime(values['validFrom']),
                      ...(formText(values['validTo'])
                        ? { validTo: isoDateTime(values['validTo']) }
                        : {}),
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="End operation staff placement">
            <OperationForm
              fields={[
                { name: 'operationId', label: 'Operation ID', required: true },
                {
                  name: 'assignmentId',
                  label: 'Assignment ID',
                  required: true,
                },
                {
                  name: 'validTo',
                  label: 'Ends at',
                  type: 'datetime-local',
                  required: true,
                },
              ]}
              submitLabel="End placement"
              submitTone="danger"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments/{assignmentId}/end',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        operationId: formText(values['operationId']),
                        assignmentId: formText(values['assignmentId']),
                      },
                    },
                    body: { validTo: isoDateTime(values['validTo']) },
                  },
                );
                return unwrap(response);
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="Organization account">
            <OperationForm
              fields={[
                { name: 'personId', label: 'Person ID', required: true },
              ]}
              submitLabel="Read account status"
              onSubmit={async (values) => {
                const response = await client.GET(
                  '/api/v1/organizations/{organizationId}/accounts/{personId}',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        personId: formText(values['personId']),
                      },
                    },
                  },
                );
                return unwrap(response);
              }}
            />
            <OperationForm
              fields={[
                { name: 'personId', label: 'Person ID', required: true },
              ]}
              submitLabel="Disable organization access"
              submitTone="danger"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/accounts/{personId}/disable',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        personId: formText(values['personId']),
                      },
                    },
                  },
                );
                return unwrap(response);
              }}
            />
            <OperationForm
              fields={[
                { name: 'personId', label: 'Person ID', required: true },
              ]}
              submitLabel="Enable organization access"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/accounts/{personId}/enable',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        personId: formText(values['personId']),
                      },
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="Global account administration">
            <WorkspaceNotice tone="attention">
              This command changes account status across all organizations. The
              API must independently authorize the actor; organization access
              alone is not treated as authority.
            </WorkspaceNotice>
            <OperationForm
              fields={[
                { name: 'personId', label: 'Person ID', required: true },
                {
                  name: 'status',
                  label: 'Global status',
                  type: 'select',
                  options: [
                    { value: 'active', label: 'Active' },
                    { value: 'disabled', label: 'Disabled' },
                  ],
                  required: true,
                },
              ]}
              submitLabel="Set global status"
              submitTone="danger"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/account-administration/{personId}/status',
                  {
                    headers,
                    params: {
                      path: { personId: formText(values['personId']) },
                    },
                    body: {
                      status: formText(values['status']) as
                        'active' | 'disabled',
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </WorkspacePanel>
        </div>
      ) : null}
    </PageFrame>
  );
}
