import {
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { representedRecords } from '../lib/learner-records.js';
import { PersonalAttendancePanel } from '../components/personal-attendance-panel.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Transcript =
  paths['/api/v1/academic-transcripts']['get']['responses'][200]['content']['application/json']['items'][number];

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
              ? { description: new Date(item.issuedAt).toLocaleString() }
              : {})}
          >
            <p>
              {item.supersedesId ? 'Corrected issuance' : 'Initial issuance'}
            </p>
            <details>
              <summary>View issued record</summary>
              <pre className="result-json">
                {JSON.stringify(item.snapshot, null, 2)}
              </pre>
            </details>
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
      {view === 'attendance' ? (
        <PersonalAttendancePanel family={family} />
      ) : !operationId || !learnerId || (family && !isDependent) ? (
        <WorkspaceNotice tone="info">
          Select an authorized operation and {family ? 'dependent' : 'account'}{' '}
          context to view records.
        </WorkspaceNotice>
      ) : (
        <TranscriptRecords operationId={operationId} learnerId={learnerId} />
      )}
    </PageFrame>
  );
}
