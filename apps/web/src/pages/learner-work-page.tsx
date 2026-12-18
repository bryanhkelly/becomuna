import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { Link, useParams } from 'react-router-dom';
import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import {
  collectLearningClasses,
  type Assignment,
  type LearningClass,
} from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { GradesPanel } from '../components/class-grades-panel.js';

function AssignmentList({ item }: { item: LearningClass }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const assignments = useSdkQuery(
    `${scopeKey}:assignment-index:${item.id}`,
    (signal) =>
      iterateCollection<Assignment>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/assignments', {
              headers,
              signal,
              params: {
                path: { classId: item.id },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  return (
    <QueryState
      loading={assignments.loading ? 'Loading assignments.' : undefined}
      error={
        assignments.error instanceof Error
          ? assignments.error.message
          : undefined
      }
      onRetry={() => void assignments.refetch()}
      isEmpty={!assignments.loading && assignments.data?.items.length === 0}
      empty={<EmptyState title="No published assignments" />}
    >
      <ul className="workspace-list">
        {assignments.data?.items.map((assignment) => (
          <li key={assignment.assignmentId}>
            <Link
              to={`/learning/classes/${item.id}?view=assignments&assignment=${encodeURIComponent(assignment.assignmentId)}`}
            >
              <strong>{assignment.title}</strong>
            </Link>
            <small>
              {assignment.dueAt
                ? formatDateTime(assignment.dueAt)
                : 'No due date'}
            </small>
          </li>
        ))}
      </ul>
      {assignments.data && !assignments.data.complete ? (
        <Notice tone="attention">
          Additional assignments are available in this Class.
        </Notice>
      ) : null}
      <Link to={`/learning/classes/${item.id}?view=assignments`}>
        Open assignments and submissions
      </Link>
    </QueryState>
  );
}

export function LearnerWorkPage({ view }: { view: 'assignments' | 'grades' }) {
  const { client, context, scopeKey } = useScopedSdk();
  const learning = useSdkQuery(`${scopeKey}:learner-work-classes`, (signal) =>
    collectLearningClasses({ api: context, client }, signal),
  );
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="My Learning"
        title={view === 'assignments' ? 'Assignments' : 'Released grades'}
        subtitle="Learning records for the selected, authorized account context."
      />
      <p>
        <Link to="/learning">Back to My Learning</Link>
      </p>
      <QueryState
        loading={learning.loading ? 'Loading Classes.' : undefined}
        error={
          learning.error instanceof Error ? learning.error.message : undefined
        }
        onRetry={() => void learning.refetch()}
        isEmpty={!learning.loading && learning.data?.items.length === 0}
        empty={<EmptyState title="No authorized Classes" />}
      >
        <div className="page-stack">
          {learning.data?.items.map((item) => (
            <Panel key={item.id} title={item.title} description={item.state}>
              {view === 'assignments' ? (
                <AssignmentList item={item} />
              ) : (
                <>
                  <GradesPanel classId={item.id} />
                  <Link to={`/learning/classes/${item.id}?view=grades`}>
                    Open Class results
                  </Link>
                </>
              )}
            </Panel>
          ))}
        </div>
        {learning.data && !learning.data.complete ? (
          <Notice tone="attention">
            Additional authorized Classes exist beyond this bounded read.
          </Notice>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}

export function FamilyClassGradesPage() {
  const { classId = '' } = useParams();
  const { session } = useSession();
  const represented = session?.context;
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Family"
        title="Released learning results"
        subtitle={
          represented
            ? `Selected account context: ${represented.givenName} ${represented.familyName}`
            : 'Select an authorized dependent.'
        }
      />
      <p>
        <Link to="/family">Back to Family</Link>
      </p>
      {represented &&
      represented.representedPersonId !== session?.actor.personId ? (
        <GradesPanel classId={classId} />
      ) : (
        <Notice tone="info">
          Select an authorized dependent in the Account context switcher to view
          released results.
        </Notice>
      )}
    </PageFrame>
  );
}
