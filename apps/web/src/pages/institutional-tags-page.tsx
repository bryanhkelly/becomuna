import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  InstitutionalTagsPage as InstitutionalTagsView,
  type InstitutionalRecordRow,
} from '@becomuna/brentwood/pages';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { institutionalScopeLink } from '../lib/person-record-links.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

type OrganizationRecord = {
  entityRefId: string;
  kind: string;
  entityId: string;
  name: string;
};

const kindOptions = ['organization', 'operation', 'site', 'network'].map(
  (value) => ({ value, label: value }),
);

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
  const rows: InstitutionalRecordRow[] = (
    (records.data?.items ?? []) as readonly OrganizationRecord[]
  ).map((item) => {
    const link = institutionalScopeLink({
      organizationId,
      scopeKind: item.kind,
      scopeId: item.entityId,
    });
    return {
      id: item.entityRefId,
      name: link ? { label: item.name, href: link.href } : { label: item.name },
      kind: item.kind,
      entityId: item.entityId,
    };
  });

  function filterRecords() {
    const next = new URLSearchParams();
    if (tagDraft.trim()) next.set('tagId', tagDraft.trim());
    setParams(next);
  }

  const createTag = useAdministrationForm({
    initial: { label: '' },
    draftKey: `${organizationId}:create-tag`,
    validate: (draft) => formErrors({ label: requiredError(draft.label) }),
    submit: async (draft) => {
      const response = await client.POST(
        '/api/v1/organizations/{organizationId}/tags',
        {
          headers,
          params: { path: { organizationId } },
          body: { id: crypto.randomUUID(), label: draft.label },
        },
      );
      return unwrap(response);
    },
  });
  const assign = useAdministrationForm({
    initial: { tagId: '', kind: '', entityId: '' },
    draftKey: `${organizationId}:assign-tag`,
    validate: (draft) =>
      formErrors({
        tagId: requiredError(draft.tagId),
        kind: choiceError(draft.kind, kindOptions, true),
        entityId: requiredError(draft.entityId),
      }),
    submit: async (draft) => {
      const response = await client.POST(
        '/api/v1/organizations/{organizationId}/tag-assignments',
        {
          headers,
          params: { path: { organizationId } },
          body: {
            id: crypto.randomUUID(),
            tagId: draft.tagId,
            kind: draft.kind as
              'organization' | 'operation' | 'site' | 'network',
            entityId: draft.entityId,
          },
        },
      );
      const result = unwrap(response);
      await records.refetch();
      return result;
    },
  });
  const remove = useAdministrationForm({
    initial: { entityTagId: '' },
    draftKey: `${organizationId}:remove-tag-assignment`,
    validate: (draft) =>
      formErrors({ entityTagId: requiredError(draft.entityTagId) }),
    submit: async (draft) => {
      const response = await client.DELETE(
        '/api/v1/organizations/{organizationId}/tag-assignments/{entityTagId}',
        {
          headers,
          params: {
            path: { organizationId, entityTagId: draft.entityTagId },
          },
        },
      );
      const result = unwrap(response);
      await records.refetch();
      return result;
    },
  });
  const nextCursor = records.data?.nextCursor;

  return (
    <InstitutionalTagsView
      frameId="main-content"
      title="Classification and records"
      description="Canonical entity references, scoped tags, deterministic record pages, and replay-safe assignment commands."
      breadcrumbs={
        <>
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
        </>
      }
      notice="Tags classify records only. A tag never broadens authorization, grants a role, or infers reporting sharing. The generated contract exposes tag creation and assignment, but not a standalone tag directory or assignment history read; those reads remain owner handoffs."
      records={{
        state: queryView(records, 'Loading records.'),
        rows,
        onRetry: () => void records.refetch(),
        appliedTagId: tagId,
        tagIdDraft: tagDraft,
        onTagIdDraftChange: setTagDraft,
        onApplyFilter: filterRecords,
        ...(cursor ? { onPreviousPage: () => window.history.back() } : {}),
        ...(nextCursor
          ? {
              onNextPage: () => {
                const next = new URLSearchParams(params);
                next.set('cursor', nextCursor);
                setParams(next);
              },
            }
          : {}),
      }}
      {...(canManage
        ? {
            commands: {
              createTag,
              assign: { ...assign, kindOptions },
              remove,
            },
          }
        : {})}
    />
  );
}
