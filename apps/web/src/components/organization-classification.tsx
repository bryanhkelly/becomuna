import {
  Button,
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { codeLabel } from '../lib/format.js';
import { referenceError } from '../lib/organization-sections.js';
import { queryView } from '../lib/page-state.js';
import { institutionalScopeLink } from '../lib/person-record-links.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { DrawerAction } from './drawer-action.js';
import { formText, OperationForm } from './operation-form.js';
import { Pages } from './organization-campaigns.js';
import { loadedRecordField } from './record-selectors.js';

const kinds = ['organization', 'operation', 'site', 'network'] as const;
type Tag = { id: string; label: string };
type Assignment = { id: string; label: string };

/** Tags that group the organization's own records. Tags give no access. */
export function OrganizationClassification({
  organizationId,
  canManage,
}: {
  organizationId: string;
  canManage: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const [params, setParams] = useSearchParams();
  const tagId = params.get('tagId') ?? '';
  const [cursor, setCursor] = useState<string>();
  // No read lists tags or assignments, so only those made here are offered.
  const [tags, setTags] = useState<Tag[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const records = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:records:${tagId}:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/records', {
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
        }),
      ),
  );
  const items = records.data?.items ?? [];
  const filter = (next: string) => {
    setCursor(undefined);
    setParams(
      (current) => {
        const search = new URLSearchParams(current);
        if (next) search.set('tagId', next);
        else search.delete('tagId');
        return search;
      },
      { replace: true },
    );
  };
  const tagFields = [
    ...(tags.length
      ? [
          {
            name: 'tag',
            label: 'Tag',
            type: 'select' as const,
            options: tags.map((tag) => ({ value: tag.id, label: tag.label })),
          },
        ]
      : []),
    {
      name: 'tagReference',
      label: tags.length ? 'Another tag’s reference' : 'Tag reference',
      description: 'Shown when the tag was created.',
      required: tags.length === 0,
      validate: referenceError,
    },
  ];
  const chosenTag = (values: Record<string, unknown>) => {
    const id =
      formText(values['tagReference']).trim() || formText(values['tag']);
    if (!id) throw new Error('Choose a tag.');
    return id;
  };

  return (
    <Panel
      title="Classification"
      description="Tags group this organization’s sites, operations and networks. A tag gives nobody access. Tags are not listed yet, so keep a new tag’s reference."
      actions={
        <>
          {canManage ? (
            <>
              <DrawerAction
                label="New tag"
                title="New tag"
                description="Name the group."
              >
                <OperationForm
                  compact
                  submitLabel="Create tag"
                  successLabel="Tag created."
                  renderResult={(tag: Tag) => (
                    <p>
                      Tag reference: <code>{tag.id}</code>
                    </p>
                  )}
                  fields={[{ name: 'label', label: 'Name', required: true }]}
                  onSubmit={async (values) =>
                    unwrap(
                      await client.POST(
                        '/api/v1/organizations/{organizationId}/tags',
                        {
                          headers,
                          params: { path: { organizationId } },
                          body: {
                            id: values.idempotencyKey,
                            label: formText(values['label']).trim(),
                          },
                        },
                      ),
                    )
                  }
                  onSuccess={(tag) =>
                    setTags((current) => [
                      ...current,
                      { id: tag.id, label: tag.label },
                    ])
                  }
                />
              </DrawerAction>
              <DrawerAction
                label="Tag a record"
                title="Tag a record"
                description="Choose from the records shown on this page."
              >
                <OperationForm
                  compact
                  submitLabel="Add tag"
                  successLabel="Tag added."
                  renderResult={() => null}
                  refresh={[records.refetch]}
                  fields={[
                    loadedRecordField(
                      { name: 'record', label: 'Record', required: true },
                      items.map((item) => ({
                        value: item.entityRefId,
                        label: item.name,
                        description: item.kind,
                      })),
                      'No matching record on this page.',
                    ),
                    ...tagFields,
                  ]}
                  onSubmit={async (values) => {
                    const record = items.find(
                      (item) => item.entityRefId === formText(values['record']),
                    );
                    const kind = kinds.find((item) => item === record?.kind);
                    if (!record || !kind) throw new Error('Choose a record.');
                    const id = chosenTag(values);
                    const result = unwrap(
                      await client.POST(
                        '/api/v1/organizations/{organizationId}/tag-assignments',
                        {
                          headers,
                          params: { path: { organizationId } },
                          body: {
                            id: values.idempotencyKey,
                            tagId: id,
                            kind,
                            entityId: record.entityId,
                          },
                        },
                      ),
                    );
                    const label =
                      tags.find((tag) => tag.id === id)?.label ?? 'Tag';
                    return { id: result.id, label: `${label}: ${record.name}` };
                  }}
                  onSuccess={(assignment) =>
                    setAssignments((current) => [...current, assignment])
                  }
                />
              </DrawerAction>
              {assignments.length ? (
                <DrawerAction
                  label="Remove a tag"
                  title="Remove a tag"
                  description="Tags added since you opened this page."
                >
                  <OperationForm
                    compact
                    submitLabel="Remove tag"
                    submitTone="danger"
                    successLabel="Tag removed."
                    renderResult={() => null}
                    refresh={[records.refetch]}
                    fields={[
                      {
                        name: 'entityTagId',
                        label: 'Tag',
                        type: 'select',
                        required: true,
                        options: assignments.map((item) => ({
                          value: item.id,
                          label: item.label,
                        })),
                      },
                    ]}
                    onSubmit={async (values) => {
                      const entityTagId = formText(values['entityTagId']);
                      unwrap(
                        await client.DELETE(
                          '/api/v1/organizations/{organizationId}/tag-assignments/{entityTagId}',
                          {
                            headers,
                            params: { path: { organizationId, entityTagId } },
                          },
                        ),
                      );
                      return entityTagId;
                    }}
                    onSuccess={(removed) =>
                      setAssignments((current) =>
                        current.filter((item) => item.id !== removed),
                      )
                    }
                  />
                </DrawerAction>
              ) : null}
            </>
          ) : null}
          <DrawerAction
            label="Show one tag"
            title="Show one tag"
            description="List only the records that carry it."
          >
            <OperationForm
              compact
              submitLabel="Show records"
              successLabel="Showing its records."
              renderResult={() => null}
              fields={tagFields}
              onSubmit={(values) =>
                new Promise<string>((resolve) => resolve(chosenTag(values)))
              }
              onSuccess={filter}
            />
          </DrawerAction>
        </>
      }
    >
      {tagId ? (
        <Notice tone="info">
          Only records with{' '}
          {tags.find((tag) => tag.id === tagId)?.label ?? 'the chosen tag'} are
          shown.{' '}
          <Button type="button" variant="outline" onClick={() => filter('')}>
            Show all records
          </Button>
        </Notice>
      ) : null}
      <DirectoryTable
        label="Records"
        caption="Records that can carry tags"
        rows={items}
        rowKey={(item) => item.entityRefId}
        columns={[
          {
            id: 'name',
            title: 'Record',
            render: (item) => {
              const link = institutionalScopeLink({
                organizationId,
                scopeKind: item.kind,
                scopeId: item.entityId,
              });
              return link ? <Link to={link.href}>{item.name}</Link> : item.name;
            },
          },
          {
            id: 'kind',
            title: 'Kind',
            render: (item) => codeLabel(item.kind),
          },
        ]}
        state={queryView(records, 'Loading records.')}
        onRetry={() => void records.refetch()}
        empty={<EmptyState title="No records found" kind="records" />}
        pagination={
          <Pages
            first={Boolean(cursor)}
            next={records.data?.nextCursor ?? undefined}
            onChange={setCursor}
          />
        }
      />
    </Panel>
  );
}
