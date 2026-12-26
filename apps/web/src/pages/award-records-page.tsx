import { downloadVerifiedArtifact } from '../lib/artifact-download.js';
import { formatDate } from '../lib/format.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  CredentialWalletPage as CredentialWalletView,
  LearnerReportCardsPage as ReportCardsView,
  type LearnerReportCardPeriod,
} from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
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

function reportCardPeriods(
  items: readonly Grade[],
  family: boolean,
): LearnerReportCardPeriod[] {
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
  return [...groups.entries()].map(([key, rows]) => {
    const first = rows[0]!;
    return {
      id: key,
      title:
        [first.yearName, first.termName, first.gradingPeriodTitle]
          .filter(Boolean)
          .join(' · ') || 'Academic records without a mapped period',
      issuerName: first.issuerName,
      grades: rows.map((row) => ({
        id: row.id,
        classTitle: row.classTitle,
        classHref: classExperienceLink(row.classId, family).href,
        checkpointTitle: row.checkpointTitle,
        grade: gradeLabel(row.result),
        checkpointKind: row.checkpointKind,
        finalized: dateLabel(row.finalizedAt),
        corrected: Boolean(row.supersedesId),
      })),
    };
  });
}

function useReportCardGrades(operationId: string, learnerId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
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
}

function ReportCardResults({
  operationId,
  learnerId,
  family,
  learnerName,
}: {
  operationId: string;
  learnerId: string;
  family: boolean;
  learnerName: string | undefined;
}) {
  const records = useReportCardGrades(operationId, learnerId);
  const items = (records.data?.items ?? []).filter(
    (item) => item.learnerId === learnerId,
  );
  return (
    <ReportCardsView
      frameId="main-content"
      {...(learnerName ? { learnerName } : {})}
      workspaceHref={family ? '/family' : '/learning'}
      contextSelected
      grades={queryView(
        records,
        'Loading finalized report card grades.',
        'The collection could not be loaded.',
      )}
      periods={reportCardPeriods(items, family)}
      onRetry={() => void records.refetch().catch(() => undefined)}
      incomplete={records.data?.complete === false}
    />
  );
}

export function ReportCardsPage({ family = false }: { family?: boolean }) {
  const { session, operationId, scopeKey } = useSession();
  const learnerId = session?.context.representedPersonId;
  const isDependent = learnerId !== session?.actor.personId;
  const learnerName = session
    ? `${session.context.givenName} ${session.context.familyName}`
    : undefined;
  if (!operationId || !learnerId || (family && !isDependent))
    return (
      <ReportCardsView
        frameId="main-content"
        {...(learnerName ? { learnerName } : {})}
        workspaceHref={family ? '/family' : '/learning'}
        contextSelected={false}
        grades={{ kind: 'ready' }}
        periods={[]}
      />
    );
  return (
    <ReportCardResults
      key={scopeKey}
      operationId={operationId}
      learnerId={learnerId}
      family={family}
      learnerName={learnerName}
    />
  );
}

function credentialKind(
  item: Credential,
): 'digital_badge' | 'participation_certificate' | 'completion_certificate' {
  if (item.kind === 'digital_badge') return 'digital_badge';
  return item.source === 'verified_activity_time'
    ? 'participation_certificate'
    : 'completion_certificate';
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
    <CredentialWalletView
      frameId="main-content"
      family={family}
      workspaceHref={family ? '/family' : '/learning'}
      contextSelected
      credentials={queryView(
        records,
        'Loading your certificates and badges.',
        'The collection could not be loaded.',
      )}
      items={items.map((item) => ({
        id: item.id,
        title: item.title ?? 'Credential record',
        kind: credentialKind(item),
        statusLabel: item.status.replaceAll('_', ' '),
        current: item.status === 'current',
        issuerName: item.issuerName ?? 'Issuer name unavailable',
        classTitle: item.classId
          ? (item.classTitle ?? 'Class')
          : (item.classTitle ?? 'Learning experience unavailable'),
        ...(item.classId
          ? { classHref: classExperienceLink(item.classId, family).href }
          : {}),
        ...(item.verifiedMinutes
          ? { verifiedMinutes: item.verifiedMinutes }
          : {}),
        issued: dateLabel(item.issuedAt),
        ...(item.expiresAt ? { expires: dateLabel(item.expiresAt) } : {}),
        ...(item.revokedAt ? { revoked: dateLabel(item.revokedAt) } : {}),
        replacement: Boolean(item.supersedesId),
      }))}
      onRetry={() => void records.refetch().catch(() => undefined)}
      incomplete={records.data?.complete === false}
      download={
        downloadError
          ? { kind: 'failed', detail: downloadError }
          : downloadingId
            ? { kind: 'pending' }
            : { kind: 'idle' }
      }
      {...(downloadingId ? { downloadingId } : {})}
      onDownload={(id) => {
        const item = items.find((candidate) => candidate.id === id);
        if (item) void download(item);
      }}
    />
  );
}

export function CredentialWalletPage({ family = false }: { family?: boolean }) {
  const { session, scopeKey, operationId } = useSession();
  const issuerId = session?.workspace.organizationId;
  const self =
    session && session.actor.personId === session.context.representedPersonId;
  if (!issuerId || (family ? self || !operationId : !self))
    return (
      <CredentialWalletView
        frameId="main-content"
        family={family}
        workspaceHref={family ? '/family' : '/learning'}
        contextSelected={false}
        credentials={{ kind: 'ready' }}
        items={[]}
        download={{ kind: 'idle' }}
        onDownload={() => undefined}
      />
    );
  return (
    <CredentialResults
      key={scopeKey}
      issuerId={issuerId}
      family={family}
      {...(operationId ? { operationId } : {})}
    />
  );
}
