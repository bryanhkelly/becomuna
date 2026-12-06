import { formatDateTime } from '../lib/format.js';
import {
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { iterateCollection } from '@becomuna/sdk';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import {
  collectLearningClasses,
  type Assignment,
  type LearningClass,
} from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { GradesPanel } from '../components/class-grades-panel.js';

function AssignmentList({ item }: { item: LearningClass }) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
            <strong>{assignment.title}</strong>
            <small>
              {assignment.dueAt
                ? formatDateTime(assignment.dueAt)
                : 'No due date'}
            </small>
          </li>
        ))}
      </ul>
      {assignments.data && !assignments.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional assignments are available in this Class.
        </WorkspaceNotice>
      ) : null}
      <Link to={`/learning/classes/${item.id}?view=assignments`}>
        Open assignments and submissions
      </Link>
    </QueryState>
  );
}

export function LearnerWorkPage({ view }: { view: 'assignments' | 'grades' }) {
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
            <WorkspacePanel
              key={item.id}
              title={item.title}
              description={item.state}
            >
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
            </WorkspacePanel>
          ))}
        </div>
        {learning.data && !learning.data.complete ? (
          <WorkspaceNotice tone="attention">
            Additional authorized Classes exist beyond this bounded read.
          </WorkspaceNotice>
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
        <WorkspaceNotice tone="info">
          Select an authorized dependent in the Account context switcher to view
          released results.
        </WorkspaceNotice>
      )}
    </PageFrame>
  );
}
