import { useAcademicTranscripts } from '../lib/academic-record-queries.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  Stack,
  PageFrame,
  PageHeader,
  Notice,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import { CollectionState } from '../components/collection-state.js';
import { AcademicTranscriptRecord } from '../components/academic-transcript-record.js';
import { unwrap } from '../lib/api.js';
import {
  currentAttendance,
  representedRecords,
  returnedSupersededTranscripts,
} from '../lib/learner-records.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Attendance =
  paths['/api/v1/daily-attendance']['get']['responses'][200]['content']['application/json']['items'][number];

function AttendanceRecords({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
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
    <CollectionState
      query={records}
      itemCount={items.length}
      loadingLabel="Loading attendance."
      emptyLabel="No current daily attendance records"
      incompleteLabel="This is a partial attendance history. Additional authorized records may exist."
    >
      <ul className="workspace-list">
        {items.map((item) => (
          <li key={item.id}>
            <strong>{item.attendanceDate}</strong>
            <StatusBadge>{item.state}</StatusBadge>
            {item.supersedesId ? <small>Corrected record</small> : null}
          </li>
        ))}
      </ul>
    </CollectionState>
  );
}

function TranscriptRecords({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const records = useAcademicTranscripts(operationId, 50);
  const items = representedRecords(records.data?.items ?? [], learnerId)
    .filter((item) => item.issuedAt)
    .sort((a, b) => (b.issuedAt ?? '').localeCompare(a.issuedAt ?? ''));
  const superseded = returnedSupersededTranscripts(items);
  return (
    <CollectionState
      query={records}
      itemCount={items.length}
      loadingLabel="Loading issued transcripts."
      emptyLabel="No issued transcripts returned"
      incompleteLabel="Additional issued records may exist beyond this bounded history."
    >
      <Stack>
        {items.map((item) => (
          <Panel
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
          </Panel>
        ))}
      </Stack>
    </CollectionState>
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
      <Notice tone="info">
        {view === 'attendance'
          ? 'Official day-level attendance is distinct from session participation.'
          : 'These are server-issued transcripts, not calculated report cards or noncredit completion certificates.'}
      </Notice>
      {!operationId || !learnerId || (family && !isDependent) ? (
        <Notice tone="info">
          Select an authorized operation and {family ? 'dependent' : 'account'}{' '}
          context to view records.
        </Notice>
      ) : view === 'attendance' ? (
        <AttendanceRecords operationId={operationId} learnerId={learnerId} />
      ) : (
        <TranscriptRecords operationId={operationId} learnerId={learnerId} />
      )}
    </PageFrame>
  );
}
