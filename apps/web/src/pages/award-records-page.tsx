import {
  Button,
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  StatusBadge,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Grade =
  paths['/api/v1/report-card-grades']['get']['responses'][200]['content']['application/json']['items'][number];
type Credential =
  paths['/api/v1/my-learning/credentials']['get']['responses'][200]['content']['application/json']['items'][number];

function dateLabel(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : 'Not recorded';
}

function gradeLabel(result: Grade['result']) {
  const grade = result['grade'] ?? result['letterGrade'];
  return typeof grade === 'string' || typeof grade === 'number'
    ? String(grade)
    : 'Not recorded';
}

const gradeColumns: DirectoryColumn<Grade>[] = [
  { id: 'class', title: 'Class', render: (row) => row.classTitle },
  {
    id: 'checkpoint',
    title: 'Checkpoint',
    render: (row) => row.checkpointTitle,
  },
  { id: 'grade', title: 'Grade', render: (row) => gradeLabel(row.result) },
  { id: 'kind', title: 'Type', render: (row) => row.checkpointKind },
  {
    id: 'issued',
    title: 'Finalized',
    render: (row) => dateLabel(row.finalizedAt),
  },
  {
    id: 'revision',
    title: 'Record',
    render: (row) => (row.supersedesId ? 'Corrected' : 'Original'),
  },
];

function ReportCardResults({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const records = useSdkQuery(
    `${scopeKey}:report-card:${operationId}:${learnerId}`,
    (signal) =>
      iterateCollection<Grade>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/report-card-grades', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 20, signal },
      ),
  );
  const items = (records.data?.items ?? []).filter(
    (item) => item.learnerId === learnerId,
  );
  const groups = new Map<string, Grade[]>();
  for (const item of items) {
    const key = [
      item.issuerId,
      item.yearId,
      item.termId,
      item.gradingPeriodId,
    ].join(':');
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return (
    <QueryState
      loading={
        records.loading ? 'Loading finalized report card grades.' : undefined
      }
      error={records.error instanceof Error ? records.error.message : undefined}
      onRetry={() => void records.refetch()}
      isEmpty={
        !records.loading &&
        records.data?.complete === true &&
        items.length === 0
      }
      empty={<EmptyState title="No finalized academic grades" />}
    >
      {records.data && !records.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional finalized records may exist. This view is not exhaustive.
        </WorkspaceNotice>
      ) : null}
      <div className="page-stack">
        {[...groups.entries()].map(([key, rows]) => {
          const first = rows[0]!;
          const title =
            [first.yearName, first.termName, first.gradingPeriodTitle]
              .filter(Boolean)
              .join(' · ') || 'Academic records without a mapped period';
          return (
            <WorkspacePanel
              key={key}
              title={title}
              description={first.issuerName}
            >
              <DirectoryTable
                label={title}
                caption="Current officially adopted grades"
                rows={rows}
                columns={gradeColumns}
                rowKey={(row) => row.id}
              />
            </WorkspacePanel>
          );
        })}
      </div>
    </QueryState>
  );
}

export function ReportCardsPage({ family = false }: { family?: boolean }) {
  const { session, operationId, scopeKey } = useSession();
  const learnerId = session?.context.representedPersonId;
  const isDependent = learnerId !== session?.actor.personId;
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow={family ? 'Family' : 'My Learning'}
        title="Report cards"
        subtitle={
          session
            ? `${session.context.givenName} ${session.context.familyName}`
            : 'Selected learner'
        }
      />
      <Link to={family ? '/family' : '/learning'}>Back to workspace</Link>
      <WorkspaceNotice tone="info">
        Only current, officially adopted academic grades are shown. Released
        assignment grades and completion certificates are separate records.
      </WorkspaceNotice>
      {!operationId || !learnerId || (family && !isDependent) ? (
        <WorkspaceNotice tone="info">
          Select an authorized operation and learner context.
        </WorkspaceNotice>
      ) : (
        <ReportCardResults
          key={scopeKey}
          operationId={operationId}
          learnerId={learnerId}
        />
      )}
    </PageFrame>
  );
}

function CredentialResults({
  issuerId,
  operationId,
}: {
  issuerId: string;
  operationId?: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const records = useSdkQuery(
    `${scopeKey}:credentials:${issuerId}:${operationId ?? ''}`,
    (signal) =>
      iterateCollection<Credential>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/my-learning/credentials', {
              headers,
              signal,
              params: {
                query: {
                  issuerId,
                  ...(operationId ? { operationId } : {}),
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 20, signal },
      ),
  );
  const items = (records.data?.items ?? []).filter(
    (item) => item.kind !== null,
  );
  const [downloadingId, setDownloadingId] = useState<string>();
  const [downloadError, setDownloadError] = useState<string>();

  async function download(item: Credential) {
    if (downloadingId || item.status !== 'current') return;
    setDownloadingId(item.id);
    setDownloadError(undefined);
    try {
      const artifact = unwrap(
        await client.GET(
          '/api/v1/issuers/{issuerId}/credentials/{issuanceId}/artifact',
          {
            headers,
            params: {
              path: { issuerId, issuanceId: item.id },
              query: operationId ? { operationId } : {},
            },
          },
        ),
      );
      if (artifact.issuanceId !== item.id)
        throw new Error('Credential artifact mismatch.');
      const bytes = Uint8Array.from(atob(artifact.contentBase64), (char) =>
        char.charCodeAt(0),
      );
      const checksum = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      )
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
      if (checksum !== artifact.sha256)
        throw new Error('Credential artifact integrity check failed.');
      const url = URL.createObjectURL(
        new Blob([bytes], { type: artifact.contentType }),
      );
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = artifact.filename;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setDownloadError(
        error instanceof Error
          ? error.message
          : 'Unable to download the credential.',
      );
      void records.refetch();
    } finally {
      setDownloadingId(undefined);
    }
  }
  return (
    <QueryState
      loading={
        records.loading ? 'Loading your certificates and badges.' : undefined
      }
      error={records.error instanceof Error ? records.error.message : undefined}
      onRetry={() => void records.refetch()}
      isEmpty={
        !records.loading &&
        records.data?.complete === true &&
        items.length === 0
      }
      empty={<EmptyState title="No certificates or badges from this issuer" />}
    >
      {records.data && !records.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional credential records may exist.
        </WorkspaceNotice>
      ) : null}
      {downloadError ? (
        <WorkspaceNotice tone="danger">{downloadError}</WorkspaceNotice>
      ) : null}
      <div className="page-stack">
        {items.map((item) => (
          <WorkspacePanel
            key={item.id}
            title={item.title ?? 'Credential record'}
            description={
              item.kind === 'digital_badge'
                ? 'Digital badge'
                : item.source === 'verified_activity_time'
                  ? 'Certificate of participation'
                  : 'Certificate of completion'
            }
          >
            <StatusBadge>{item.status.replaceAll('_', ' ')}</StatusBadge>
            <p>{item.issuerName ?? 'Issuer name unavailable'}</p>
            <p>{item.classTitle ?? 'Learning experience unavailable'}</p>
            {item.verifiedMinutes ? (
              <p>Verified learning minutes: {item.verifiedMinutes}</p>
            ) : null}
            <p>Issued: {dateLabel(item.issuedAt)}</p>
            {item.expiresAt ? (
              <p>Expires: {dateLabel(item.expiresAt)}</p>
            ) : null}
            {item.revokedAt ? (
              <p>Revoked: {dateLabel(item.revokedAt)}</p>
            ) : null}
            {item.supersedesId ? <p>Replacement issuance</p> : null}
            {item.status === 'current' ? (
              <Button
                type="button"
                variant="secondary"
                disabled={Boolean(downloadingId)}
                loading={downloadingId === item.id}
                onClick={() => void download(item)}
              >
                {item.kind === 'digital_badge'
                  ? 'Download badge (SVG)'
                  : 'Download certificate (PDF)'}
              </Button>
            ) : null}
            {item.status !== 'current' ? (
              <WorkspaceNotice tone="attention">
                Historical record. This credential is not currently valid.
              </WorkspaceNotice>
            ) : null}
          </WorkspacePanel>
        ))}
      </div>
    </QueryState>
  );
}

export function CredentialWalletPage({ family = false }: { family?: boolean }) {
  const { session, scopeKey, operationId } = useSession();
  const issuerId = session?.workspace.organizationId;
  const self =
    session && session.actor.personId === session.context.representedPersonId;
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow={family ? 'Family' : 'My Learning'}
        title="Certificates and badges"
        subtitle={
          family
            ? 'Authorized dependent achievement history.'
            : 'Your private issuer-scoped achievement history.'
        }
      />
      <Link to={family ? '/family' : '/learning'}>Back to workspace</Link>
      <WorkspaceNotice tone="info">
        Certificates and badges recognize verified learning outcomes. They do
        not by themselves award academic credit.
      </WorkspaceNotice>
      {!issuerId || (family ? self || !operationId : !self) ? (
        <WorkspaceNotice tone="info">
          Select an authorized issuer and learner context. Family access also
          requires explicit credential authority.
        </WorkspaceNotice>
      ) : (
        <CredentialResults
          key={scopeKey}
          issuerId={issuerId}
          {...(operationId ? { operationId } : {})}
        />
      )}
    </PageFrame>
  );
}
