import {
  ActionDialog,
  Button,
  ContentTabs,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
  Input,
  Textarea,
  Field,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { MeetingLaunchButton } from '../components/meeting-launch-button.js';
import { ReportingLinks } from '../components/reporting-links.js';
import { TeacherPeriodGrades } from '../components/teacher-period-grades.js';
import { StudyGroupsPanel } from '../components/study-groups-panel.js';

function messageOf(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

function dateTime(value: string | null): string {
  if (!value) return 'Not scheduled';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function AssignmentAuthoringPanel({
  classId,
  reload,
}: {
  classId: string;
  reload: () => Promise<void>;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [maxPoints, setMaxPoints] = useState('100');
  const [draft, setDraft] = useState<
    { assignmentId: string; revisionId: string; revision: number } | undefined
  >();
  const confirmation = useBrentwoodConfirmation();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();

  async function saveDraft() {
    setPending(true);
    setError(undefined);
    try {
      if (!draft) {
        const result = unwrap(
          await client.POST('/api/v1/classes/{classId}/assignments', {
            headers,
            params: { path: { classId } },
            body: {
              title,
              instructions,
              dueAt: dueAt ? new Date(dueAt).toISOString() : null,
              idempotencyKey: requestId(),
            },
          }),
        );
        setDraft({
          assignmentId: result.assignmentId,
          revisionId: result.revisionId,
          revision: 1,
        });
        setNotice(`Draft assignment ${result.assignmentId} was created.`);
      } else {
        const result = unwrap(
          await client.PATCH('/api/v1/assignments/{assignmentId}', {
            headers,
            params: { path: { assignmentId: draft.assignmentId } },
            body: {
              expectedRevision: draft.revision,
              title,
              instructions,
              dueAt: dueAt ? new Date(dueAt).toISOString() : null,
            },
          }),
        );
        setDraft({
          assignmentId: result.assignmentId,
          revisionId: result.revisionId,
          revision: result.revision,
        });
        setNotice(`Draft revision ${result.revision} was saved.`);
      }
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The assignment draft could not be saved.');
    } finally {
      setPending(false);
    }
  }

  async function publish() {
    if (!draft || !maxPoints.trim()) return;
    if (
      !(await confirmation.ask('Publish this exact draft assignment revision?'))
    )
      return;
    setPending(true);
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/assignments/{assignmentId}/publish', {
          headers,
          params: { path: { assignmentId: draft.assignmentId } },
          body: {
            revisionId: draft.revisionId,
            maxPoints: maxPoints.trim(),
            idempotencyKey: requestId(),
          },
        }),
      );
      setNotice(
        `Assignment published for ${result.recipientCount} authorized recipients.`,
      );
      setDraft(undefined);
      setTitle('');
      setInstructions('');
      setDueAt('');
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The assignment could not be published.');
    } finally {
      setPending(false);
    }
  }

  return (
    <WorkspacePanel
      title="Draft assignment"
      description="Create, revise, and explicitly publish one exact assignment revision. Files remain available only through the canonical upload lifecycle."
    >
      <div className="form-stack">
        <Field label="Title">
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <Field label="Instructions">
          <Textarea
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
        </Field>
        <Field label="Due date and time">
          <Input
            type="datetime-local"
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
          />
        </Field>
        <Field label="Maximum points">
          <Input
            inputMode="decimal"
            value={maxPoints}
            onChange={(event) => setMaxPoints(event.target.value)}
          />
        </Field>
        <div className="action-row">
          <Button
            type="button"
            onClick={() => void saveDraft()}
            loading={pending}
            disabled={!title.trim() || !instructions.trim()}
          >
            {draft ? `Save revision ${draft.revision}` : 'Create draft'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void publish()}
            loading={pending}
            disabled={!draft || !maxPoints.trim()}
          >
            Publish draft
          </Button>
        </div>
        {notice ? (
          <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
        ) : null}
        {error ? (
          <WorkspaceNotice tone="danger" announcement="assertive">
            {error}
          </WorkspaceNotice>
        ) : null}
      </div>
      <ActionDialog {...confirmation.dialog} />
    </WorkspacePanel>
  );
}

function SubmissionReviewItem({
  submissionId,
  learner,
  state,
  points,
  expectedHead,
  revision,
  reload,
}: {
  submissionId: string;
  learner: string;
  state: string;
  points: string | null;
  expectedHead: number;
  revision: number;
  reload: () => Promise<void>;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [nextPoints, setNextPoints] = useState(points || '');
  const [feedback, setFeedback] = useState('');
  const [revisionId, setRevisionId] = useState<string>();
  const confirmation = useBrentwoodConfirmation();
  const [pending, setPending] = useState<'grade' | 'release'>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();

  async function grade() {
    setPending('grade');
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/submissions/{submissionId}/grades', {
          headers,
          params: { path: { submissionId } },
          body: {
            points: nextPoints.trim(),
            feedback: feedback.trim(),
            expectedHead,
            idempotencyKey: requestId(),
          },
        }),
      );
      setRevisionId(result.revisionId);
      setNotice(`Draft grade revision ${result.revisionId} was finalized.`);
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The submission grade was not recorded.');
    } finally {
      setPending(undefined);
    }
  }

  async function release() {
    if (!revisionId) return;
    if (
      !(await confirmation.ask(
        'Release this exact grade revision to authorized readers?',
      ))
    ) {
      return;
    }
    setPending('release');
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/grade-revisions/{revisionId}/release', {
          headers,
          params: { path: { revisionId } },
        }),
      );
      setNotice(`Grade revision ${result.revisionId} is released.`);
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The grade revision could not be released.');
    } finally {
      setPending(undefined);
    }
  }

  return (
    <li className="review-item">
      <strong>{learner}</strong>
      <span>{state}</span>
      <small>
        Current points {points ?? 'not recorded'} · submission revision{' '}
        {revision}
      </small>
      <div className="review-form">
        <Field label="Points">
          <Input
            inputMode="decimal"
            value={nextPoints}
            onChange={(event) => setNextPoints(event.target.value)}
          />
        </Field>
        <Field label="Feedback">
          <Textarea
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
          />
        </Field>
      </div>
      <div className="action-row">
        <Button
          type="button"
          size="sm"
          onClick={() => void grade()}
          loading={pending === 'grade'}
          disabled={!nextPoints.trim()}
        >
          Save grade draft
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void release()}
          loading={pending === 'release'}
          disabled={!revisionId}
        >
          Release revision
        </Button>
      </div>
      {notice ? (
        <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
      ) : null}
      {error ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          {error}
        </WorkspaceNotice>
      ) : null}
      <ActionDialog {...confirmation.dialog} />
    </li>
  );
}

export function StaffClassWorkspacePage() {
  const { classId = '' } = useParams();
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
          <WorkspaceNotice tone="info">
            This is one native Class for credit and noncredit learning. Session
            delivery, participation, attendance, grading, and official credit
            remain separate records.
          </WorkspaceNotice>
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
        <WorkspacePanel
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
        </WorkspacePanel>
      ),
    },
    {
      id: 'schedule',
      label: 'Schedule',
      content: (
        <WorkspacePanel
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
        </WorkspacePanel>
      ),
    },
    {
      id: 'roster',
      label: 'Roster',
      content: (
        <WorkspacePanel
          title="Authorized roster"
          description="Only learner records permitted for the current teaching or facilitation context are shown."
        >
          <QueryState
            loading={roster.loading ? 'Loading roster.' : undefined}
            error={messageOf(roster.error)}
            onRetry={() => void roster.refetch()}
            isEmpty={!roster.loading && !roster.data?.items.length}
            empty={<EmptyState title="No authorized roster records" />}
          >
            <ul className="workspace-list">
              {roster.data?.items.map((item) => (
                <li key={item.id}>
                  <strong>{`${item.givenName} ${item.familyName}`}</strong>
                  <span>{item.state}</span>
                  <small>{item.creditMode}</small>
                  <Link
                    to={`/teaching/classes/${classId}/support/${item.personId}`}
                  >
                    Support and safety
                  </Link>
                </li>
              ))}
            </ul>
          </QueryState>
        </WorkspacePanel>
      ),
    },
    ...(canTeach
      ? [
          {
            id: 'assignments',
            label: 'Assignments',
            content: (
              <div className="page-stack">
                <WorkspacePanel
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
                </WorkspacePanel>
                <AssignmentAuthoringPanel
                  classId={classId}
                  reload={() => assignments.refetch()}
                />
                <WorkspacePanel title="Submission review">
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
                </WorkspacePanel>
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
              <WorkspacePanel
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
              </WorkspacePanel>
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
