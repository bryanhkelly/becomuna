import { Panel, StatusBadge } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { AssignmentRubric } from '../rubric.js';
import { useLearnerRubrics } from '../../lib/use-rubrics.js';
import { useLearnerComments } from '../../lib/submission-comments.js';
import { LearnerComments } from '../learner-comments.js';
import { CollectionState } from '../collection-state.js';

const statusLabels = {
  not_submitted: 'Not submitted yet',
  past_due: 'Past due, not submitted',
  submitted: 'Submitted',
  returned: 'Returned to revise',
} as const;

/** What a child was assigned in one Class, for a guardian who reads grades. */
export function ChildAssignments({
  classId,
  learnerId,
}: {
  classId: string;
  learnerId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const assignments = useSdkQuery(
    `${scopeKey}:child-assignments:${classId}:${learnerId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/learners/{learnerId}/classes/{classId}/assignments',
              {
                headers,
                signal,
                params: {
                  path: { learnerId, classId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 4, signal },
      ),
  );
  const rubrics = useLearnerRubrics(classId, learnerId);
  const comments = useLearnerComments(classId, learnerId);
  const items = [...(assignments.data?.items ?? [])].sort((a, b) =>
    (b.dueAt ?? '9999').localeCompare(a.dueAt ?? '9999'),
  );
  return (
    <CollectionState
      query={assignments}
      itemCount={items.length}
      loadingLabel="Loading assignments."
      emptyLabel="No assignments to show"
      emptyDescription="Assignments appear here when the teacher publishes them and the school lets you see grades."
      incompleteLabel="Additional assignments may exist than are shown here."
    >
      <div className="page-stack">
        {items.map((item) => (
          <Panel
            key={item.assignmentId}
            title={item.title}
            description={
              item.dueAt ? `Due ${formatDateTime(item.dueAt)}` : 'No due date'
            }
          >
            <StatusBadge>{statusLabels[item.status]}</StatusBadge>
            <p>{item.instructions}</p>
            <AssignmentRubric
              assignmentId={item.assignmentId}
              title={item.title}
              rubrics={rubrics}
            />
            {item.submittedAt ? (
              <p>Last submitted {formatDateTime(item.submittedAt)}</p>
            ) : null}
            {item.submitBy ? (
              <p>Can be submitted until {formatDateTime(item.submitBy)}</p>
            ) : null}
            <LearnerComments
              comments={comments}
              matches={(comment) => comment.assignmentId === item.assignmentId}
            />
          </Panel>
        ))}
      </div>
    </CollectionState>
  );
}
