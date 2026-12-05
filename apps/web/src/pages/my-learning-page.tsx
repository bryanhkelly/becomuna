import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { createApi } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { collectLearningClasses } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

function formatDate(value: string | null): string {
  return value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(
        new Date(value),
      )
    : 'Not scheduled';
}

export function MyLearningPage() {
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const learning = useSdkQuery(`${scopeKey}:my-learning`, (signal) =>
    collectLearningClasses({ api: context, client }, signal),
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Learner workspace"
        title="My Learning"
        subtitle="Current and historical native Class placements returned for this exact account context."
        actions={
          <Button
            type="button"
            variant="secondary"
            onClick={() => void learning.refetch()}
          >
            Refresh
          </Button>
        }
      />
      <div className="action-row">
        <Link to="/learning/support">Support and wellbeing</Link>
        <Link to="/learning/attendance">Attendance</Link>
        <Link to="/learning/records">Issued academic records</Link>
        <Link to="/learning/report-cards">Report cards</Link>
        <Link to="/learning/credentials">Certificates and badges</Link>
      </div>
      <WorkspaceNotice tone="info">
        Resume means the next incomplete curriculum activity. The server does
        not provide a persisted media playback position, so this workspace does
        not claim one.
      </WorkspaceNotice>
      <QueryState
        loading={
          learning.loading ? 'Loading your authorized Classes.' : undefined
        }
        error={
          learning.error instanceof Error ? learning.error.message : undefined
        }
        onRetry={() => void learning.refetch()}
        isEmpty={!learning.loading && learning.data?.items.length === 0}
        empty={
          <EmptyState
            title="No learning Classes"
            description="Authorized Class placements will appear here after enrollment is confirmed."
          />
        }
      >
        <div className="class-grid">
          {learning.data?.items.map((item) => (
            <article className="class-card" key={item.id}>
              <div className="card-actions">
                <StatusBadge>{item.state}</StatusBadge>
                <StatusBadge>{item.deliveryMode}</StatusBadge>
              </div>
              <h2>{item.title}</h2>
              <p>
                {formatDate(item.startsAt)}
                {item.endsAt ? ` to ${formatDate(item.endsAt)}` : ''}
              </p>
              <Button asChild variant="default">
                <Link to={`/learning/classes/${item.id}`}>Open Class</Link>
              </Button>
              <div className="action-row">
                <Link to={`/learning/classes/${item.id}?view=assignments`}>
                  Assignments
                </Link>
                <Link to={`/learning/classes/${item.id}?view=grades`}>
                  Released grades
                </Link>
                <Link to={`/learning/classes/${item.id}?view=schedule`}>
                  Schedule
                </Link>
              </div>
            </article>
          ))}
        </div>
        {!learning.data?.complete ? (
          <WorkspaceNotice tone="attention">
            Additional authorized Classes exist beyond the bounded read. Narrow
            the current operation or context before relying on this as an
            exhaustive history.
          </WorkspaceNotice>
        ) : null}
        <WorkspacePanel
          title="Learning history"
          description="Attempt, completion, and prior placement state are read separately in each Class workspace. This list does not merge or infer those facts."
        >
          <p>
            Open a Class to inspect its pinned curriculum, server-computed
            progress, study evidence, and released outcomes.
          </p>
        </WorkspacePanel>
      </QueryState>
    </PageFrame>
  );
}
