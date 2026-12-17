import { CollectionState } from '../components/collection-state.js';
import { downloadVerifiedArtifact } from '../lib/artifact-download.js';
import { formatDate } from '../lib/format.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DirectoryTable,
  Stack,
  PageFrame,
  PageHeader,
  StatusBadge,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { classExperienceLink } from '../lib/person-record-links.js';
import {
  isQueryEpochCurrent,
  useQueryEpoch,
  useSdkQuery,
} from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Grade =
  paths['/api/v1/report-card-grades']['get']['responses'][200]['content']['application/json']['items'][number];
type Credential =
  paths['/api/v1/my-learning/credentials']['get']['responses'][200]['content']['application/json']['items'][number];

function dateLabel(value: string | null) {
  return formatDate(value, { empty: 'Not recorded' });
}

function gradeLabel(result: Grade['result']) {
  const grade = result['grade'] ?? result['letterGrade'];
  return typeof grade === 'string' || typeof grade === 'number'
    ? String(grade)
    : 'Not recorded';
}

function gradeColumns(family: boolean): DirectoryColumn<Grade>[] {
  return [
    {
      id: 'class',
      title: 'Class',
      render: (row) => (
        <Link to={classExperienceLink(row.classId, family).href}>
          {row.classTitle}
        </Link>
      ),
    },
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
}

function ReportCardResults({
  operationId,
  learnerId,
  family,
}: {
  operationId: string;
  learnerId: string;
  family: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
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
    <CollectionState
      query={records}
      itemCount={items.length}
      loadingLabel="Loading finalized report card grades."
      emptyLabel="No finalized academic grades"
      incompleteLabel="Additional finalized records may exist. This view is not exhaustive."
    >
      <Stack>
        {[...groups.entries()].map(([key, rows]) => {
          const first = rows[0]!;
          const title =
            [first.yearName, first.termName, first.gradingPeriodTitle]
              .filter(Boolean)
              .join(' · ') || 'Academic records without a mapped period';
          return (
            <Panel key={key} title={title} description={first.issuerName}>
              <DirectoryTable
                label={title}
                caption="Current officially adopted grades"
                rows={rows}
                columns={gradeColumns(family)}
                rowKey={(row) => row.id}
              />
            </Panel>
          );
        })}
      </Stack>
    </CollectionState>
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
      <Notice tone="info">
        Only current, officially adopted academic grades are shown. Released
        assignment grades and completion certificates are separate records.
      </Notice>
      {!operationId || !learnerId || (family && !isDependent) ? (
        <Notice tone="info">
          Select an authorized operation and learner context.
        </Notice>
      ) : (
        <ReportCardResults
          key={scopeKey}
          operationId={operationId}
          learnerId={learnerId}
          family={family}
        />
      )}
    </PageFrame>
  );
}

function CredentialResults({
  issuerId,
  operationId,
  family,
}: {
  issuerId: string;
  operationId?: string;
  family: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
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
  const epoch = useQueryEpoch();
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
      await downloadVerifiedArtifact(artifact, () =>
        isQueryEpochCurrent(epoch),
      );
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
    <CollectionState
      query={records}
      itemCount={items.length}
      loadingLabel="Loading your certificates and badges."
      emptyLabel="No certificates or badges from this issuer"
      incompleteLabel="Additional credential records may exist."
    >
      {downloadError ? <Notice tone="danger">{downloadError}</Notice> : null}
      <Stack>
        {items.map((item) => (
          <Panel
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
            <p>
              {item.classId ? (
                <Link to={classExperienceLink(item.classId, family).href}>
                  {item.classTitle ?? 'Class'}
                </Link>
              ) : (
                (item.classTitle ?? 'Learning experience unavailable')
              )}
            </p>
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
              <Notice tone="attention">
                Historical record. This credential is not currently valid.
              </Notice>
            ) : null}
          </Panel>
        ))}
      </Stack>
    </CollectionState>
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
      <Notice tone="info">
        Certificates and badges recognize verified learning outcomes. They do
        not by themselves award academic credit.
      </Notice>
      {!issuerId || (family ? self || !operationId : !self) ? (
        <Notice tone="info">
          Select an authorized issuer and learner context. Family access also
          requires explicit credential authority.
        </Notice>
      ) : (
        <CredentialResults
          key={scopeKey}
          issuerId={issuerId}
          family={family}
          {...(operationId ? { operationId } : {})}
        />
      )}
    </PageFrame>
  );
}
