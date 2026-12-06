import { formatDateTime } from '../lib/format.js';
import {
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
  StatusBadge,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AcademicTranscriptRecord } from '../components/academic-transcript-record.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import {
  currentAttendance,
  representedRecords,
  returnedSupersededTranscripts,
} from '../lib/learner-records.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Attendance =
  paths['/api/v1/daily-attendance']['get']['responses'][200]['content']['application/json']['items'][number];
type Transcript =
  paths['/api/v1/academic-transcripts']['get']['responses'][200]['content']['application/json']['items'][number];

function AttendanceRecords({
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
    `${scopeKey}:learner-attendance:${operationId}:${learnerId}`,
    (signal) =>
      iterateCollection<Attendance>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/daily-attendance', {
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
        { maxPages: 10, signal },
      ),
  );
  const items = currentAttendance(records.data?.items ?? [], learnerId);
  return (
    <QueryState
      loading={records.loading ? 'Loading attendance.' : undefined}
      error={records.error instanceof Error ? records.error.message : undefined}
      onRetry={() => void records.refetch()}
      isEmpty={
        !records.loading &&
        items.length === 0 &&
        records.data?.complete === true
      }
      empty={<EmptyState title="No current daily attendance records" />}
    >
      {records.data && !records.data.complete ? (
        <WorkspaceNotice tone="attention">
          This is a partial attendance history. Additional authorized records
          may exist.
        </WorkspaceNotice>
      ) : null}
      <ul className="workspace-list">
        {items.map((item) => (
          <li key={item.id}>
            <strong>{item.attendanceDate}</strong>
            <StatusBadge>{item.state}</StatusBadge>
            {item.supersedesId ? <small>Corrected record</small> : null}
          </li>
        ))}
      </ul>
    </QueryState>
  );
}

function TranscriptRecords({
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
    `${scopeKey}:learner-transcripts:${operationId}:${learnerId}`,
    (signal) =>
      iterateCollection<Transcript>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/academic-transcripts', {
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
        { maxPages: 10, signal },
      ),
  );
  const items = representedRecords(records.data?.items ?? [], learnerId)
    .filter((item) => item.issuedAt)
    .sort((a, b) => (b.issuedAt ?? '').localeCompare(a.issuedAt ?? ''));
  const superseded = returnedSupersededTranscripts(items);
  return (
    <QueryState
      loading={records.loading ? 'Loading issued transcripts.' : undefined}
      error={records.error instanceof Error ? records.error.message : undefined}
      onRetry={() => void records.refetch()}
      isEmpty={
        !records.loading &&
        items.length === 0 &&
        records.data?.complete === true
      }
      empty={<EmptyState title="No issued transcripts returned" />}
    >
      {records.data && !records.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional issued records may exist beyond this bounded history.
        </WorkspaceNotice>
      ) : null}
      <div className="page-stack">
        {items.map((item) => (
          <WorkspacePanel
            key={item.id}
            title="Official transcript"
            {...(item.issuedAt
              ? { description: formatDateTime(item.issuedAt) }
              : {})}
          >
            <AcademicTranscriptRecord
              transcript={item}
              superseded={superseded.has(item.id)}
            />
          </WorkspacePanel>
        ))}
      </div>
    </QueryState>
  );
}

export function LearnerRecordsPage({
  view,
  family = false,
}: {
  view: 'attendance' | 'transcripts';
  family?: boolean;
}) {
  const { session, operationId } = useSession();
  const learnerId = session?.context.representedPersonId;
  const isDependent = learnerId !== session?.actor.personId;
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow={family ? 'Family' : 'My Learning'}
        title={view === 'attendance' ? 'Attendance' : 'Issued academic records'}
        subtitle={
          session
            ? `${session.context.givenName} ${session.context.familyName}`
            : 'Selected account context'
        }
      />
      <p>
        <Link to={family ? '/family' : '/learning'}>
          {family ? 'Back to Family' : 'Back to My Learning'}
        </Link>
      </p>
      <WorkspaceNotice tone="info">
        {view === 'attendance'
          ? 'Official day-level attendance is distinct from session participation.'
          : 'These are server-issued transcripts, not calculated report cards or noncredit completion certificates.'}
      </WorkspaceNotice>
      {!operationId || !learnerId || (family && !isDependent) ? (
        <WorkspaceNotice tone="info">
          Select an authorized operation and {family ? 'dependent' : 'account'}{' '}
          context to view records.
        </WorkspaceNotice>
      ) : view === 'attendance' ? (
        <AttendanceRecords operationId={operationId} learnerId={learnerId} />
      ) : (
        <TranscriptRecords operationId={operationId} learnerId={learnerId} />
      )}
    </PageFrame>
  );
}
