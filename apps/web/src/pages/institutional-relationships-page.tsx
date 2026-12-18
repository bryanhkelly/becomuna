import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { ScopeRecordLink } from '../components/person-record-links.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

type Affiliation = {
  id: string;
  typeCode: string;
  state: string;
  sourceKind: string;
  sourceId: string | null;
  targetKind: string;
  targetId: string | null;
  validFrom: string | null;
  validTo: string | null;
  acceptedBy: string | null;
};

export function InstitutionalRelationshipsPage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const canManage =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const affiliations = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:affiliations`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/affiliations',
        {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 25 } },
        },
      );
      return unwrap(response);
    },
  );
  const columns = useMemo<DirectoryColumn<Affiliation>[]>(
    () => [
      { id: 'type', title: 'Relationship', render: (item) => item.typeCode },
      { id: 'state', title: 'State', render: (item) => item.state },
      {
        id: 'source',
        title: 'Source',
        render: (item) => (
          <ScopeRecordLink
            organizationId={organizationId}
            scopeKind={item.sourceKind}
            scopeId={item.sourceId}
          >
            {`${item.sourceKind}: ${item.sourceId || 'unknown'}`}
          </ScopeRecordLink>
        ),
      },
      {
        id: 'target',
        title: 'Target',
        render: (item) => (
          <ScopeRecordLink
            organizationId={organizationId}
            scopeKind={item.targetKind}
            scopeId={item.targetId}
          >
            {`${item.targetKind}: ${item.targetId || 'unknown'}`}
          </ScopeRecordLink>
        ),
      },
      {
        id: 'validity',
        title: 'Effective period',
        render: (item) =>
          `${item.validFrom || 'not accepted'} - ${item.validTo || 'open'}`,
      },
      {
        id: 'accepted',
        title: 'Accepted by',
        render: (item) => item.acceptedBy || 'Not accepted',
      },
    ],
    [organizationId],
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional administration"
        title="Networks and affiliations"
        subtitle="Formal relationship proposals, target-actor acceptance, and bounded revocation."
        breadcrumbs={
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
            <span aria-current="page">Networks and affiliations</span>
          </nav>
        }
      />
      <Notice tone="attention">
        A proposal is not accepted membership. Network membership, affiliation,
        and tags do not grant access to unrelated institutional data. The
        current API exposes create-network but not a network directory
        operation.
      </Notice>
      <Panel
        title="Affiliations"
        description="Source, target, state, actor, and actual effective dates from persisted readback."
      >
        <DirectoryTable
          label="Affiliations"
          caption="Only relationships visible to the selected organization actor."
          rows={affiliations.data?.items || []}
          columns={columns}
          rowKey={(item) => item.id}
          loading={affiliations.loading ? 'Loading affiliations.' : false}
          {...(affiliations.error instanceof Error
            ? { error: affiliations.error.message }
            : {})}
          onRetry={() => void affiliations.refetch()}
          empty={<EmptyState title="No affiliations found" kind="records" />}
        />
      </Panel>
      {canManage ? (
        <div className="operations-grid">
          <Panel title="Create network">
            <OperationForm
              fields={[{ name: 'name', label: 'Network name', required: true }]}
              submitLabel="Create network"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/networks',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      id: crypto.randomUUID(),
                      name: formText(values['name']),
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </Panel>
          <Panel title="Propose affiliation">
            <OperationForm
              fields={[
                {
                  name: 'sourceOrganizationId',
                  label: 'Source organization ID',
                  required: true,
                  initialValue: organizationId,
                },
                {
                  name: 'typeCode',
                  label: 'Relationship type',
                  type: 'select',
                  options: [
                    { value: 'member_of', label: 'Member of' },
                    { value: 'affiliated_with', label: 'Affiliated with' },
                  ],
                  required: true,
                },
                {
                  name: 'targetKind',
                  label: 'Target kind',
                  type: 'select',
                  options: [
                    { value: 'organization', label: 'Organization' },
                    { value: 'network', label: 'Network' },
                  ],
                  required: true,
                },
                { name: 'targetId', label: 'Target ID', required: true },
              ]}
              submitLabel="Propose affiliation"
              onSubmit={async (values) => {
                const response = await client.POST('/api/v1/affiliations', {
                  headers,
                  body: {
                    id: crypto.randomUUID(),
                    typeCode: formText(values['typeCode']) as
                      'member_of' | 'affiliated_with',
                    sourceOrganizationId: formText(
                      values['sourceOrganizationId'],
                    ),
                    targetKind: formText(values['targetKind']) as
                      'organization' | 'network',
                    targetId: formText(values['targetId']),
                  },
                });
                const result = unwrap(response);
                await affiliations.refetch();
                return result;
              }}
            />
          </Panel>
          <Panel title="Accept affiliation">
            <OperationForm
              fields={[
                {
                  name: 'relationshipId',
                  label: 'Relationship ID',
                  required: true,
                },
              ]}
              submitLabel="Accept as target actor"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/affiliations/{relationshipId}/acceptance',
                  {
                    headers,
                    params: {
                      path: {
                        relationshipId: formText(values['relationshipId']),
                      },
                    },
                  },
                );
                const result = unwrap(response);
                await affiliations.refetch();
                return result;
              }}
            />
          </Panel>
          <Panel title="Revoke affiliation">
            <OperationForm
              fields={[
                {
                  name: 'relationshipId',
                  label: 'Relationship ID',
                  required: true,
                },
              ]}
              submitLabel="Revoke affiliation"
              submitTone="danger"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/affiliations/{relationshipId}/revocation',
                  {
                    headers,
                    params: {
                      path: {
                        relationshipId: formText(values['relationshipId']),
                      },
                    },
                  },
                );
                const result = unwrap(response);
                await affiliations.refetch();
                return result;
              }}
            />
          </Panel>
        </div>
      ) : null}
    </PageFrame>
  );
}
