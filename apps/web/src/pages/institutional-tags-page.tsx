import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Input,
  PageFrame,
  PageHeader,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { ScopeRecordLink } from '../components/person-record-links.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

type OrganizationRecord = {
  entityRefId: string;
  kind: string;
  entityId: string;
  name: string;
};

export function InstitutionalTagsPage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const [params, setParams] = useSearchParams();
  const [tagDraft, setTagDraft] = useState(params.get('tagId') || '');
  const tagId = params.get('tagId') || '';
  const cursor = params.get('cursor');
  const canManage =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const records = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:records:${tagId}:${cursor || 'first'}`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/records',
        {
          headers,
          signal,
          params: {
            path: { organizationId },
            query: {
              limit: 25,
              ...(tagId ? { tagId } : {}),
              ...(cursor ? { cursor } : {}),
            },
          },
        },
      );
      return unwrap(response);
    },
  );
  const columns = useMemo<DirectoryColumn<OrganizationRecord>[]>(
    () => [
      {
        id: 'name',
        title: 'Record',
        render: (item) => (
          <ScopeRecordLink
            organizationId={organizationId}
            scopeKind={item.kind}
            scopeId={item.entityId}
          >
            {item.name}
          </ScopeRecordLink>
        ),
      },
      { id: 'kind', title: 'Kind', render: (item) => item.kind },
      {
        id: 'id',
        title: 'Entity ID',
        render: (item) => <code>{item.entityId}</code>,
      },
      {
        id: 'reference',
        title: 'Entity reference',
        render: (item) => <code>{item.entityRefId}</code>,
      },
    ],
    [organizationId],
  );

  function filterRecords() {
    const next = new URLSearchParams();
    if (tagDraft.trim()) next.set('tagId', tagDraft.trim());
    setParams(next);
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional administration"
        title="Classification and records"
        subtitle="Canonical entity references, scoped tags, deterministic record pages, and replay-safe assignment commands."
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
            <span aria-current="page">Classification and records</span>
          </nav>
        }
      />
      <Notice tone="attention">
        Tags classify records only. A tag never broadens authorization, grants a
        role, or infers reporting sharing. The generated contract exposes tag
        creation and assignment, but not a standalone tag directory or
        assignment history read; those reads remain owner handoffs.
      </Notice>
      <Panel
        title="Organization records"
        description="Filter by an exact authorized tag ID and page through canonical records."
      >
        <div className="directory-filters">
          <Field label="Tag ID">
            <Input
              value={tagDraft}
              onChange={(event) => setTagDraft(event.target.value)}
            />
          </Field>
          <Button type="button" variant="outline" onClick={filterRecords}>
            Apply tag filter
          </Button>
        </div>
        <DirectoryTable
          label="Organization records"
          caption={
            tagId
              ? `Records assigned to tag ${tagId}.`
              : 'All authorized organization records.'
          }
          rows={records.data?.items || []}
          columns={columns}
          rowKey={(item) => item.entityRefId}
          loading={records.loading ? 'Loading records.' : false}
          {...(records.error instanceof Error
            ? { error: records.error.message }
            : {})}
          onRetry={() => void records.refetch()}
          empty={<EmptyState title="No records found" kind="records" />}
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
                disabled={!records.data?.nextCursor}
                onClick={() => {
                  if (!records.data?.nextCursor) return;
                  const next = new URLSearchParams(params);
                  next.set('cursor', records.data.nextCursor);
                  setParams(next);
                }}
              >
                Next
              </Button>
            </div>
          }
        />
      </Panel>
      {canManage ? (
        <div className="operations-grid">
          <Panel title="Create tag">
            <OperationForm
              fields={[{ name: 'label', label: 'Label', required: true }]}
              submitLabel="Create tag"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/tags',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      id: crypto.randomUUID(),
                      label: formText(values['label']),
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </Panel>
          <Panel title="Assign tag">
            <OperationForm
              fields={[
                { name: 'tagId', label: 'Tag ID', required: true },
                {
                  name: 'kind',
                  label: 'Entity kind',
                  type: 'select',
                  options: ['organization', 'operation', 'site', 'network'].map(
                    (value) => ({ value, label: value }),
                  ),
                  required: true,
                },
                { name: 'entityId', label: 'Entity ID', required: true },
              ]}
              submitLabel="Assign tag"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/tag-assignments',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      id: crypto.randomUUID(),
                      tagId: formText(values['tagId']),
                      kind: formText(values['kind']) as
                        'organization' | 'operation' | 'site' | 'network',
                      entityId: formText(values['entityId']),
                    },
                  },
                );
                const result = unwrap(response);
                await records.refetch();
                return result;
              }}
            />
          </Panel>
          <Panel title="Remove tag assignment">
            <OperationForm
              fields={[
                {
                  name: 'entityTagId',
                  label: 'Tag assignment ID',
                  required: true,
                },
              ]}
              submitLabel="Remove assignment"
              submitTone="danger"
              onSubmit={async (values) => {
                const response = await client.DELETE(
                  '/api/v1/organizations/{organizationId}/tag-assignments/{entityTagId}',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        entityTagId: formText(values['entityTagId']),
                      },
                    },
                  },
                );
                const result = unwrap(response);
                await records.refetch();
                return result;
              }}
            />
          </Panel>
        </div>
      ) : null}
    </PageFrame>
  );
}
