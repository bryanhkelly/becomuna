import { InternalMessagesPanel } from '../components/internal-messages-panel.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { iterateCollection } from '@becomuna/sdk';
import { CollectionState } from '../components/collection-state.js';
import {
  Button,
  Field,
  Input,
  Select,
  ContentTabs,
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
import { OutstandingWork } from '../components/outstanding-work.js';
import { TeacherPeriodGrades } from '../components/teacher-period-grades.js';
import { StudyGroupsPanel } from '../components/study-groups-panel.js';
import {
  AssignmentAuthoringPanel,
  SubmissionReviewItem,
} from '../components/teacher-assignment-controls.js';
import { ClassRosterPanel } from '../components/class-roster-panel.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { useOptionalSdkQuery, useSdkQuery } from '../lib/query.js';
import { matchesGradebookFilter } from '../lib/work-queues.js';
import { useState } from 'react';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { confirmLeave } from '../lib/unsaved-changes.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { recordPath } from '../lib/record-routes.js';
function messageOf(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

export function StaffClassWorkspacePage() {
  const directoryOrganization = useDirectoryOrganization();
  const { classId = '' } = useParams();
  const { client, session, headers, scopeKey } = useScopedSdk();
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('view') || 'overview';
  const requestedSubmission = searchParams.get('submission');
  const [gradeSearch, setGradeSearch] = useState('');
  const [gradeRelease, setGradeRelease] = useState('all');
  const [draftSelection, setDraftSelection] = useState<string | null>(null);
  function setTab(view: string) {
    confirmLeave(() =>
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        if (view !== 'assignments') next.delete('submission');
        if (view === 'overview') next.delete('view');
        else next.set('view', view);
        return next;
      }),
    );
  }
  const roles = session?.workspace.roles || [];
  const canTeach = roles.some((role) =>
    /teacher|instructor|educator/i.test(role),
  );
  const canScore = roles.some((role) =>
    /teacher|instructor|grader|scorer|assessor/i.test(role),
  );
  // Read the class title through the same authorized registration projection
  // used by the learner and administrative class workspaces.
  const registration = useSdkQuery(
    `${scopeKey}:staff-class:${classId}:registration`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/registration', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
  useRecordRecentDestination(
    useRecentDestinationScope(),
    registration.data?.title
      ? {
          path: recordPath({
            kind: 'class',
            classId: classId,
            view: { as: 'teaching' },
          }),
          label: registration.data.title,
          kind: 'class',
        }
      : null,
  );

  const curriculum = useOptionalSdkQuery(
    view === 'overview' || view === 'curriculum',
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
  const activities = useOptionalSdkQuery(
    view === 'curriculum',
    `${scopeKey}:staff-class:${classId}:activities`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/curriculum/activities',
              {
                headers,
                signal,
                params: {
                  path: { classId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 4, signal },
      ),
  );
  const schedule = useOptionalSdkQuery(
    view === 'schedule',
    `${scopeKey}:staff-class:${classId}:schedule`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/schedule', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const roster = useOptionalSdkQuery(
    view === 'roster' || view === 'study-groups',
    `${scopeKey}:staff-class:${classId}:roster`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/roster', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const assignments = useOptionalSdkQuery(
    canTeach && view === 'assignments',
    `${scopeKey}:staff-class:${classId}:assignments`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/staff-assignments', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const submissions = useOptionalSdkQuery(
    canTeach && view === 'assignments',
    `${scopeKey}:staff-class:${classId}:submissions`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/submissions', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const gradebook = useOptionalSdkQuery(
    canScore && view === 'grades',
    `${scopeKey}:staff-class:${classId}:gradebook`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/staff-gradebook', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );

  const visibleSubmissions =
    submissions.data?.items.filter(
      (item) => !requestedSubmission || item.id === requestedSubmission,
    ) ?? [];
  const visibleGrades =
    gradebook.data?.items.filter((item) =>
      matchesGradebookFilter(item, gradeSearch, gradeRelease),
    ) ?? [];
  const selectedDraft = assignments.data?.items.find(
    (item) => item.assignmentId === draftSelection && item.state === 'draft',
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
              <>
                {roster.data?.complete === false ? (
                  <Notice tone="attention">
                    Additional learners may exist beyond the returned roster.
                  </Notice>
                ) : null}
                <StudyGroupsPanel
                  key={`${scopeKey}:${classId}`}
                  classId={classId}
                  staff
                  roster={roster.data?.items ?? []}
                />
              </>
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
            This class serves both credit and noncredit learners. Session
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
          <CollectionState
            query={activities}
            itemCount={activities.data?.items.length ?? 0}
            loadingLabel="Loading curriculum activities."
            emptyLabel="No curriculum activities"
            incompleteLabel="More curriculum activities may exist beyond this bounded read."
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
          </CollectionState>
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
          <CollectionState
            query={schedule}
            itemCount={schedule.data?.items.length ?? 0}
            loadingLabel="Loading Class schedule."
            emptyLabel="No scheduled occurrences"
            incompleteLabel="More sessions may exist beyond this bounded schedule."
          >
            <ul className="workspace-list">
              {schedule.data?.items.map((item) => (
                <li key={item.id}>
                  <StatusBadge>{item.state}</StatusBadge>
                  <Link
                    to={recordPath({ kind: 'session', occurrenceId: item.id })}
                  >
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
          </CollectionState>
        </Panel>
      ),
    },
    {
      id: 'roster',
      label: 'Roster',
      content: (
        <ClassRosterPanel
          classId={classId}
          roster={roster}
          organizationId={directoryOrganization}
        />
      ),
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
                  <CollectionState
                    query={assignments}
                    itemCount={assignments.data?.items.length ?? 0}
                    loadingLabel="Loading assignments."
                    emptyLabel="No assignments"
                    incompleteLabel="More assignments may exist beyond this bounded read."
                  >
                    <ul className="workspace-list">
                      {assignments.data?.items.map((item) => (
                        <li key={item.assignmentId}>
                          <strong>{item.title}</strong>
                          <StatusBadge>{item.state}</StatusBadge>
                          <span>Revision {item.revision}</span>
                          {item.state === 'draft' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                confirmLeave(() =>
                                  setDraftSelection(item.assignmentId),
                                )
                              }
                            >
                              Edit draft
                            </Button>
                          ) : null}
                          <p>{item.instructions}</p>
                          <small>Due {dateTime(item.dueAt)}</small>
                        </li>
                      ))}
                    </ul>
                  </CollectionState>
                </Panel>
                {selectedDraft ? (
                  <Button
                    variant="secondary"
                    onClick={() => confirmLeave(() => setDraftSelection(null))}
                  >
                    New assignment
                  </Button>
                ) : null}
                <AssignmentAuthoringPanel
                  key={selectedDraft?.assignmentId || 'new'}
                  initialDraft={selectedDraft}
                  onPublished={() => setDraftSelection(null)}
                  classId={classId}
                  reload={() => assignments.refetch()}
                />
                <Panel title="Submission review">
                  {requestedSubmission ? (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        confirmLeave(() =>
                          setSearchParams((current) => {
                            const next = new URLSearchParams(current);
                            next.delete('submission');
                            return next;
                          }),
                        )
                      }
                    >
                      Show all submissions
                    </Button>
                  ) : null}
                  <CollectionState
                    query={{
                      ...submissions,
                      loading: submissions.loading && !submissions.data,
                    }}
                    itemCount={visibleSubmissions.length}
                    loadingLabel="Loading authorized submissions."
                    emptyLabel={
                      requestedSubmission
                        ? 'Requested submission not found in authorized results'
                        : 'No submissions'
                    }
                    incompleteLabel="More submissions may exist beyond this bounded read."
                  >
                    <ul className="workspace-list">
                      {visibleSubmissions.map((item) => (
                        <SubmissionReviewItem
                          key={`${item.id}:${item.revisionId}:${item.expectedHead}:${item.releasedAt ?? ''}`}
                          classId={classId}
                          submissionRevisionId={item.revisionId}
                          assignmentTitle={item.assignmentTitle}
                          responseText={item.responseText}
                          submittedAt={item.submittedAt}
                          attachments={item.attachments}
                          savedFeedback={item.feedback}
                          releasableGradeRevisionId={
                            item.releasableGradeRevisionId
                          }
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
                  </CollectionState>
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
              <>
                <OutstandingWork classId={classId} />
                <Panel
                  title="Authorized gradebook"
                  description="Draft, released, corrected, zero, and missing outcomes must remain distinct. This read view does not grant a facilitator scoring authority."
                >
                  <div className="inline-actions">
                    <Field label="Search learner or assignment">
                      <Input
                        value={gradeSearch}
                        onChange={(event) => setGradeSearch(event.target.value)}
                      />
                    </Field>
                    <Field label="Release status">
                      <Select
                        value={gradeRelease}
                        onChange={(event) =>
                          setGradeRelease(event.target.value)
                        }
                      >
                        <option value="all">All statuses</option>
                        <option value="released">Released</option>
                        <option value="unreleased">Not released</option>
                      </Select>
                    </Field>
                  </div>
                  <CollectionState
                    query={gradebook}
                    itemCount={visibleGrades.length}
                    loadingLabel="Loading Class gradebook."
                    emptyLabel={
                      gradeSearch.trim() || gradeRelease !== 'all'
                        ? 'No matching gradebook revisions'
                        : 'No gradebook revisions'
                    }
                    incompleteLabel="More gradebook revisions may exist beyond this bounded read."
                  >
                    <ul className="workspace-list">
                      {visibleGrades.map((item) => (
                        <li key={item.id}>
                          <strong>
                            {item.title} · {item.givenName} {item.familyName}
                          </strong>
                          <span>
                            {item.points ?? 'No points'}
                            {item.maxPoints ? ` / ${item.maxPoints}` : ''}
                          </span>
                          <small>
                            {item.releasedAt ? 'Released' : 'Not released'} ·{' '}
                            {item.state} · {item.disposition} · revision{' '}
                            {item.revision}
                          </small>
                        </li>
                      ))}
                    </ul>
                  </CollectionState>
                </Panel>
              </>
            ),
          },
        ]
      : []),
  ];

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Class"
        title={
          registration.data?.title || 'Teaching and facilitation workspace'
        }
        subtitle="Authorized curriculum, schedule, roster, assignment review, and scoring views for this Class."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link to="/teaching">Back to teaching classes</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link to={`/classes/${classId}/announcements`}>
                Announcements
              </Link>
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
