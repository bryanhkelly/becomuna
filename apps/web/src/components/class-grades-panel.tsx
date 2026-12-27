import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { RecordFacts, Panel } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { CollectionState } from './collection-state.js';
import { unwrap } from '../lib/api.js';
import { releasedGradeValue } from '../lib/learner-rules.js';
import { useSdkQuery } from '../lib/query.js';
import { formatDateTime as dateTime } from '../lib/format.js';
export function GradesPanel({
  classId,
  learnerId: selected,
}: {
  classId: string;
  /** A guardian's child; otherwise the person the account represents. */
  learnerId?: string;
}) {
  const { client, session, headers, scopeKey } = useScopedSdk();
  const learnerId = selected ?? session?.context.representedPersonId ?? '';
  const grades = useSdkQuery(
    `${scopeKey}:gradebook:${classId}:${learnerId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
              {
                headers,
                signal,
                params: {
                  path: {
                    learnerId,
                    classId,
                  },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 4, signal },
      ),
  );
  return (
    <CollectionState
      query={grades}
      itemCount={grades.data?.items.length ?? 0}
      loadingLabel="Loading released gradebook items."
      emptyLabel="No released gradebook items"
      emptyDescription="Draft results and withheld grades are not exposed here."
      incompleteLabel="Additional released gradebook items may exist beyond this bounded read."
    >
      <div className="page-stack">
        {grades.data?.items.map((item) => (
          <Panel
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
          </Panel>
        ))}
      </div>
    </CollectionState>
  );
}
