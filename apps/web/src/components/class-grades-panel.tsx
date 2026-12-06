import {
  EmptyState,
  QueryState,
  RecordFacts,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSession } from '../lib/session.js';
import { releasedGradeValue } from '../lib/learner-rules.js';
import { useSdkQuery } from '../lib/query.js';
import { formatDateTime as dateTime } from '../lib/format.js';
export function GradesPanel({ classId }: { classId: string }) {
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const grades = useSdkQuery(
    `${scopeKey}:gradebook:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
          {
            headers,
            signal,
            params: {
              path: {
                learnerId: session?.context.representedPersonId || '',
                classId,
              },
              query: { limit: 99 },
            },
          },
        ),
      ),
  );
  return (
    <QueryState
      loading={grades.loading ? 'Loading released gradebook items.' : undefined}
      error={grades.error instanceof Error ? grades.error.message : undefined}
      onRetry={() => void grades.refetch()}
      isEmpty={!grades.loading && grades.data?.items.length === 0}
      empty={
        <EmptyState
          title="No released gradebook items"
          description="Draft results and withheld grades are not exposed here."
        />
      }
    >
      <div className="page-stack">
        {grades.data?.items.map((item) => (
          <WorkspacePanel
            key={item.id}
            title={item.title}
            description={
              item.releasedAt
                ? `Released ${dateTime(item.releasedAt)}`
                : 'Release timestamp unavailable'
            }
          >
            <RecordFacts
              columns={3}
              items={[
                { label: 'Points', value: releasedGradeValue(item.points) },
                { label: 'Maximum', value: item.maxPoints || 'Not specified' },
                { label: 'Feedback', value: item.feedback || 'None' },
              ]}
            />
          </WorkspacePanel>
        ))}
      </div>
    </QueryState>
  );
}
