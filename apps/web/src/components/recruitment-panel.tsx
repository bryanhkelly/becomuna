import {
  DirectoryTable,
  EmptyState,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { usePersonNames } from '../lib/person-names.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import {
  prospectStatusLabel,
  type RecruitmentList,
} from '../lib/recruitment.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';
import { personField } from './record-selectors.js';
import { RecruitmentLists } from './recruitment-lists.js';

/**
 * Consented prospects and recruitment lists, next to the campaigns that reach
 * them. A person becomes a prospect only with a verified email, a marketing
 * opt-in and current marketing consent to this organization.
 */
export function RecruitmentPanel({
  organizationId,
}: {
  organizationId: string;
}) {
  const { session } = useScopedSdk();
  const workspace = session?.workspace;
  // The database refuses prospects and lists without this permission.
  const canManage =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    workspace.capabilities.includes('manage_organization');
  return canManage ? (
    <RecruitmentWorkspace organizationId={organizationId} />
  ) : null;
}

function RecruitmentWorkspace({ organizationId }: { organizationId: string }) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const names = usePersonNames(organizationId);
  const [lists, setLists] = useState<RecruitmentList[]>([]);
  const prospects = useSdkQuery(
    `${scopeKey}:prospects:${organizationId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/prospects',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  const rows = prospects.data?.items ?? [];
  const personName = (personId: string | null) =>
    personId ? (names.get(personId) ?? 'Person record') : 'No person record';
  return (
    <div className="page-stack">
      <Panel
        title="Prospects"
        description="People who agreed to hear from this organization. Campaigns reach prospects only while their consent stays current."
      >
        <DirectoryTable
          label="Prospects"
          caption="Consented prospects owned by this organization."
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            {
              id: 'person',
              title: 'Person',
              render: (row) =>
                row.personId ? (
                  <Link
                    to={recordPath({
                      kind: 'person',
                      organizationId,
                      personId: row.personId,
                    })}
                  >
                    {personName(row.personId)}
                  </Link>
                ) : (
                  personName(null)
                ),
            },
            {
              id: 'contact',
              title: 'Email',
              render: (row) => row.contactValue,
            },
            {
              id: 'status',
              title: 'Status',
              render: (row) => (
                <StatusBadge>{prospectStatusLabel(row.status)}</StatusBadge>
              ),
            },
            {
              id: 'added',
              title: 'Added',
              render: (row) => formatDateTime(row.createdAt),
            },
          ]}
          loading={prospects.loading ? 'Loading prospects.' : false}
          {...(prospects.error instanceof Error
            ? { error: prospects.error.message }
            : {})}
          onRetry={() => void prospects.refetch()}
          empty={
            <EmptyState
              title={
                prospects.data?.complete === false
                  ? 'No prospects in the loaded portion'
                  : 'No prospects yet'
              }
              description="Add a person who has opted in to marketing email from this organization."
              kind="records"
            />
          }
        />
      </Panel>
      <Panel
        title="Add a prospect"
        description="The email must be the person's verified address. People without a current marketing opt-in and consent are refused."
      >
        <OperationForm
          compact
          fields={[
            personField(
              { name: 'personId', label: 'Person', required: true },
              organizationId,
            ),
            { name: 'email', label: 'Verified email address', required: true },
          ]}
          submitLabel="Add prospect"
          successLabel="Prospect added."
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/prospects',
                {
                  headers,
                  params: { path: { organizationId } },
                  body: {
                    id: values.idempotencyKey,
                    personId: formText(values['personId']),
                    contactKind: 'email',
                    contactValue: formText(values['email']).trim(),
                  },
                },
              ),
            )
          }
          onSuccess={() => void prospects.refetch()}
        />
      </Panel>
      <RecruitmentLists
        organizationId={organizationId}
        lists={lists}
        onListCreated={(list) => setLists((current) => [...current, list])}
        prospects={rows.map((row) => ({
          value: row.id,
          label: `${personName(row.personId)} (${row.contactValue})`,
        }))}
      />
    </div>
  );
}
