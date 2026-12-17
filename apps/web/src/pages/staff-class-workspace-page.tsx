import { InternalMessagesPanel } from '../components/internal-messages-panel.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  ContentTabs,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  Notice,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { ClassConnections } from '../components/class-connections.js';
import { MeetingLaunchButton } from '../components/meeting-launch-button.js';
import { ReportingLinks } from '../components/reporting-links.js';
import { TeacherPeriodGrades } from '../components/teacher-period-grades.js';
import { StudyGroupsPanel } from '../components/study-groups-panel.js';
import {
  AssignmentAuthoringPanel,
  SubmissionReviewItem,
} from '../components/teacher-assignment-controls.js';
import { ClassRosterPanel } from '../components/class-roster-panel.js';
import { useSdkQuery } from '../lib/query.js';
import { formatDateTime as dateTime } from '../lib/format.js';
function messageOf(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

export function StaffClassWorkspacePage() {
  const { classId = '' } = useParams();
  const { client, session, headers, scopeKey } = useScopedSdk();
  const [searchParams, setSearchParams] = useSearchParams();
  function setTab(view: string) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (view === 'overview') next.delete('view');
      else next.set('view', view);
      return next;
    });
  }
  const roles = session?.workspace.roles || [];
  const canTeach = roles.some((role) =>
    /teacher|instructor|educator/i.test(role),
  );
  const canScore = roles.some((role) => /teacher|scorer|assessor/i.test(role));

  const curriculum = useSdkQuery(
    `${scopeKey}:staff-class:${classId}:curriculum`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/curriculum', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
  const activities = useSdkQuery(
    `${scopeKey}:staff-class:${classId}:activities`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/curriculum/activities', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 99 } },
        }),
      ),
  );
  const schedule = useSdkQuery(
    `${scopeKey}:staff-class:${classId}:schedule`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/schedule', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 99 } },
        }),
      ),
  );
  const roster = useSdkQuery(
    `${scopeKey}:staff-class:${classId}:roster`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/roster', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 99 } },
        }),
      ),
  );
  const assignments = useSdkQuery(
    `${scopeKey}:staff-class:${classId}:assignments`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/assignments', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 99 } },
        }),
      ),
  );
  const submissions = useSdkQuery(
    `${scopeKey}:staff-class:${classId}:submissions`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/submissions', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 99 } },
        }),
      ),
  );
  const gradebook = useSdkQuery(
    `${scopeKey}:staff-class:${classId}:gradebook`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/gradebook', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 99 } },
        }),
      ),
  );

  const tabs = [
    ...(canTeach
      ? [
          {
            id: 'messages',
            label: 'Messages',
            // Mounted only while selected: the conversation polls for new
            // messages, which must not run behind a hidden tab.
            content:
              searchParams.get('view') === 'messages' ? (
                <InternalMessagesPanel
                  key={`${scopeKey}:${classId}`}
                  classId={classId}
                />
              ) : null,
          },
          {
            id: 'period-grades',
            label: 'Period grades',
            content: (
              <TeacherPeriodGrades
                key={`${scopeKey}:${classId}`}
                classId={classId}
              />
            ),
          },
        ]
      : []),
    ...(canTeach
      ? [
          {
            id: 'study-groups',
            label: 'Study groups',
            content: (
              <StudyGroupsPanel
                key={`${scopeKey}:${classId}`}
                classId={classId}
                staff
                roster={roster.data?.items ?? []}
              />
            ),
          },
        ]
      : []),
    {
      id: 'overview',
      label: 'Overview',
      content: (
        <div className="page-stack">
          <Notice tone="info">
            This is one native Class for credit and noncredit learning. Session
            delivery, participation, attendance, grading, and official credit
            remain separate records.
          </Notice>
          <QueryState
            loading={
              curriculum.loading ? 'Loading pinned curriculum.' : undefined
            }
            error={messageOf(curriculum.error)}
            onRetry={() => void curriculum.refetch()}
          >
            <RecordFacts
              columns={3}
              items={[
                {
                  label: 'Curriculum',
                  value: curriculum.data?.courseTitle || 'Not adopted',
                },
                {
                  label: 'Pinned',
                  value: curriculum.data?.pinned ? 'Yes' : 'No',
                },
                {
                  label: 'Withdrawn',
                  value: curriculum.data?.withdrawn ? 'Yes' : 'No',
                },
                {
                  label: 'Authorized view',
                  value: roles.join(', ') || 'No staff role',
                },
              ]}
            />
          </QueryState>
        </div>
      ),
    },
    {
      id: 'curriculum',
      label: 'Curriculum',
      content: (
        <Panel
          title="Pinned curriculum"
          description="Source order and curriculum context are returned by the authorized Class projection."
        >
          <QueryState
            loading={
              activities.loading ? 'Loading curriculum activities.' : undefined
            }
            error={messageOf(activities.error)}
            onRetry={() => void activities.refetch()}
            isEmpty={!activities.loading && !activities.data?.items.length}
            empty={<EmptyState title="No curriculum activities" />}
          >
            <ol className="curriculum-list">
              {activities.data?.items.map((item) => (
                <li className="activity-item" key={item.activityId}>
                  <StatusBadge>{item.kind}</StatusBadge>
                  <h3>{item.title}</h3>
                  <p>
                    {item.unitTitle} / {item.lessonTitle}
                  </p>
                </li>
              ))}
            </ol>
          </QueryState>
        </Panel>
      ),
    },
    {
      id: 'schedule',
      label: 'Schedule',
      content: (
        <Panel
          title="Class schedule"
          description="Times are displayed in the browser's local timezone. Actual times are distinct from the planned schedule."
        >
          <QueryState
            loading={schedule.loading ? 'Loading Class schedule.' : undefined}
            error={messageOf(schedule.error)}
            onRetry={() => void schedule.refetch()}
            isEmpty={!schedule.loading && !schedule.data?.items.length}
            empty={<EmptyState title="No scheduled occurrences" />}
          >
            <ul className="workspace-list">
              {schedule.data?.items.map((item) => (
                <li key={item.id}>
                  <StatusBadge>{item.state}</StatusBadge>
                  <Link to={`/sessions/${item.id}`}>
                    <strong>{item.title || 'Class session'}</strong>
                  </Link>
                  <span>{dateTime(item.startsAt)}</span>
                  <small>
                    Planned end {dateTime(item.endsAt)} · {item.deliveryMode}
                  </small>
                  {item.actualStart ? (
                    <small>Actual start {dateTime(item.actualStart)}</small>
                  ) : null}
                  {item.actualEnd ? (
                    <small>Actual end {dateTime(item.actualEnd)}</small>
                  ) : null}
                  <MeetingLaunchButton occurrenceId={item.id} schedule={item} />
                </li>
              ))}
            </ul>
          </QueryState>
        </Panel>
      ),
    },
    {
      id: 'roster',
      label: 'Roster',
      content: <ClassRosterPanel classId={classId} roster={roster} />,
    },
    ...(canTeach
      ? [
          {
            id: 'assignments',
            label: 'Assignments',
            content: (
              <div className="page-stack">
                <Panel
                  title="Assignment revisions"
                  description="Review reads are authoritative. Draft authoring and publication controls are activated separately with exact server revision context."
                >
                  <QueryState
                    loading={
                      assignments.loading ? 'Loading assignments.' : undefined
                    }
                    error={messageOf(assignments.error)}
                    onRetry={() => void assignments.refetch()}
                    isEmpty={
                      !assignments.loading && !assignments.data?.items.length
                    }
                    empty={<EmptyState title="No assignments" />}
                  >
                    <ul className="workspace-list">
                      {assignments.data?.items.map((item) => (
                        <li key={item.id}>
                          <strong>{item.title}</strong>
                          <span>Revision {item.revisionId}</span>
                          <p>{item.instructions}</p>
                          <small>Due {dateTime(item.dueAt)}</small>
                        </li>
                      ))}
                    </ul>
                  </QueryState>
                </Panel>
                <AssignmentAuthoringPanel
                  classId={classId}
                  reload={() => assignments.refetch()}
                />
                <Panel title="Submission review">
                  <QueryState
                    loading={
                      submissions.loading
                        ? 'Loading authorized submissions.'
                        : undefined
                    }
                    error={messageOf(submissions.error)}
                    onRetry={() => void submissions.refetch()}
                    isEmpty={
                      !submissions.loading && !submissions.data?.items.length
                    }
                    empty={<EmptyState title="No submissions" />}
                  >
                    <ul className="workspace-list">
                      {submissions.data?.items.map((item) => (
                        <SubmissionReviewItem
                          key={item.id}
                          submissionId={item.id}
                          learner={`${item.givenName} ${item.familyName}`}
                          state={item.state}
                          points={item.points}
                          expectedHead={item.expectedHead}
                          revision={item.revision}
                          reload={() => submissions.refetch()}
                        />
                      ))}
                    </ul>
                  </QueryState>
                </Panel>
              </div>
            ),
          },
        ]
      : []),
    ...(canScore
      ? [
          {
            id: 'grades',
            label: 'Gradebook',
            content: (
              <Panel
                title="Authorized gradebook"
                description="Draft, released, corrected, zero, and missing outcomes must remain distinct. This read view does not grant a facilitator scoring authority."
              >
                <QueryState
                  loading={
                    gradebook.loading ? 'Loading Class gradebook.' : undefined
                  }
                  error={messageOf(gradebook.error)}
                  onRetry={() => void gradebook.refetch()}
                  isEmpty={!gradebook.loading && !gradebook.data?.items.length}
                  empty={<EmptyState title="No gradebook revisions" />}
                >
                  <ul className="workspace-list">
                    {gradebook.data?.items.map((item) => (
                      <li key={item.id}>
                        <strong>{item.title}</strong>
                        <span>
                          {item.points ?? 'No points'}
                          {item.maxPoints ? ` / ${item.maxPoints}` : ''}
                        </span>
                        <small>
                          {item.releasedAt ? 'Released' : 'Draft'} · revision{' '}
                          {item.revisionId}
                        </small>
                      </li>
                    ))}
                  </ul>
                </QueryState>
              </Panel>
            ),
          },
        ]
      : []),
  ];

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Native Class"
        title="Teaching and facilitation workspace"
        subtitle="Authorized curriculum, schedule, roster, assignment review, and scoring views for this Class."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link to="/">Back to workspace</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link to={`/classes/${classId}/credentials`}>Credentials</Link>
            </Button>
          </>
        }
      />
      <ClassConnections
        classId={classId}
        surface="teaching"
        workspace={session?.workspace}
      />
      {canTeach &&
      !submissions.loading &&
      !submissions.error &&
      submissions.data ? (
        <ReportingLinks reportKeys={['instructor-review']} classId={classId} />
      ) : null}
      <ContentTabs
        tabs={tabs}
        selected={
          tabs.find((item) => item.id === searchParams.get('view'))?.id ??
          'overview'
        }
        onChange={setTab}
        label="Teaching and facilitation views"
      />
    </PageFrame>
  );
}
