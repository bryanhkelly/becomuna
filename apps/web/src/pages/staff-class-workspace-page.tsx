import { useAddressName } from '../lib/use-address-name.js';
import { ClassLessonGuides } from '../components/lesson-content.js';
import { ClassLessonPlans } from '../components/lesson-plans.js';
import { InternalMessagesPanel } from '../components/internal-messages-panel.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { iterateCollection } from '@becomuna/sdk';
import { CollectionState } from '../components/collection-state.js';
import { Button, Notice, Panel, Stack, StatusBadge } from '@becomuna/brentwood';
import { StaffClassWorkspacePage as StaffClassWorkspaceView } from '@becomuna/brentwood/pages';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { classConnections } from '../lib/class-connections.js';
import { MeetingLaunchButton } from '../components/meeting-launch-button.js';
import { useReportLinks } from '../components/reporting-links.js';
import { ClassGradebook } from '../components/class-gradebook.js';
import {
  PublishedAssignmentEditor,
  RemovedWork,
} from '../components/published-work.js';
import {
  staffAssignmentsKey,
  staffGradebookKey,
  staffSubmissionsKey,
} from '../lib/class-grade-queries.js';
import {
  ClassAtAGlance,
  ClassFollowUp,
} from '../components/class-follow-up.js';
import { ReuseAssignment } from '../components/reuse-assignment.js';
import { OutstandingWork } from '../components/outstanding-work.js';
import { TeacherPeriodGrades } from '../components/teacher-period-grades.js';
import { StudyGroupsPanel } from '../components/study-groups-panel.js';
import { ClassCalendarExport } from '../components/class-calendar-export.js';
import {
  AssignmentAuthoringPanel,
  SubmissionReviewItem,
} from '../components/teacher-assignment-controls.js';
import { ClassAnnouncementsPanel } from '../components/class-announcements-panel.js';
import { ClassCompletionPanel } from '../components/class-completion-panel.js';
import { ClassRoomMeasures } from '../components/class-room-measures.js';
import { ClassRosterPanel } from '../components/class-roster-panel.js';
import { PlannedAssignments } from '../components/class-planned-work.js';
import { ClassAssessmentsTab } from '../components/class-assessments-tab.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { usePersonPageOrganization } from '../lib/person-names.js';
import { useOptionalSdkQuery, useSdkQuery } from '../lib/query.js';
import { useSharedRecords } from '../lib/shared-records.js';
import { matchesGradebookFilter } from '../lib/work-queues.js';
import { useState } from 'react';
import { useClassRubrics } from '../lib/use-rubrics.js';
import { FavoriteButton } from '../components/favorite-button.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { confirmLeave } from '../lib/unsaved-changes.js';
import { fileLabel } from '../lib/file-label.js';
import { gradeNumber } from '../lib/grading.js';
import { DocumentList } from '../components/document-list.js';
import { useClassPlannedWork } from '../lib/planned-work.js';
import { inStartOrder, withTimeThere } from '../lib/calendar-span.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { recordWindow } from '../lib/window-state.js';
import { recordPath } from '../lib/record-routes.js';

export function StaffClassWorkspacePage() {
  const directoryOrganization = useDirectoryOrganization();
  const personPageOrganization = usePersonPageOrganization();
  const { classId = '' } = useParams();
  const { client, session, headers, scopeKey } = useScopedSdk();
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('view') || 'overview';
  const requestedSubmission = searchParams.get('submission');
  // A link to one assignment shows it and the work handed in for it.
  const requestedAssignment = searchParams.get('assignment');
  const [gradeSearch, setGradeSearch] = useState('');
  const [gradeNotice, setGradeNotice] = useState<{
    submissionId: string;
    text: string;
  }>();
  const [gradeRelease, setGradeRelease] = useState('all');
  const [draftSelection, setDraftSelection] = useState<string | null>(null);
  const [publishedSelection, setPublishedSelection] = useState<string | null>(
    null,
  );
  function setTab(view: string) {
    confirmLeave(() =>
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        if (view !== 'assignments') {
          next.delete('submission');
          next.delete('assignment');
        }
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
  useAddressName(classId, registration.data?.title);
  const shortcut = registration.data?.title
    ? { kind: 'class' as const, id: classId }
    : undefined;
  useRecordRecentDestination(useRecentDestinationScope(), shortcut);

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
    view === 'roster' || view === 'study-groups' || view === 'assessments',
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
  const shared = useSharedRecords(classId, canTeach && view === 'roster');
  const assignments = useOptionalSdkQuery(
    canTeach && view === 'assignments',
    staffAssignmentsKey(scopeKey, classId),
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
  const rubrics = useClassRubrics(classId, canTeach && view === 'assignments');
  const submissions = useOptionalSdkQuery(
    canTeach && view === 'assignments',
    staffSubmissionsKey(scopeKey, classId),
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
    staffGradebookKey(scopeKey, classId),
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
      (item) =>
        (!requestedSubmission || item.id === requestedSubmission) &&
        (!requestedAssignment || item.assignmentId === requestedAssignment),
    ) ?? [];
  const visibleAssignments =
    assignments.data?.items.filter(
      (item) =>
        !requestedAssignment || item.assignmentId === requestedAssignment,
    ) ?? [];
  const visibleGrades =
    gradebook.data?.items.filter((item) =>
      matchesGradebookFilter(item, gradeSearch, gradeRelease),
    ) ?? [];
  const selectedDraft = assignments.data?.items.find(
    (item) => item.assignmentId === draftSelection && item.state === 'draft',
  );
  const plannedWork = useClassPlannedWork(
    classId,
    canTeach && view === 'assignments',
  );
  const plannedPoints = plannedWork.data?.assignments.find(
    (item) => item.assignmentId === selectedDraft?.assignmentId,
  )?.points;
  const selectedPublished = assignments.data?.items.find(
    (item) =>
      item.assignmentId === publishedSelection && item.state === 'published',
  );
  const reportLinks = useReportLinks(['instructor-review'], classId);
  const tabIds = [
    'overview',
    'curriculum',
    'schedule',
    'roster',
    'announcements',
    'lesson-guides',
    'documents',
    ...(canTeach
      ? [
          'follow-up',
          'lesson-plans',
          'messages',
          'period-grades',
          'study-groups',
          'assignments',
          'rooms',
        ]
      : []),
    ...(canScore ? ['grades', 'assessments'] : []),
  ];
  const selectedTab = tabIds.includes(view) ? view : 'overview';
  const bounded = (data: { complete: boolean }, detail: string) =>
    data.complete ? undefined : detail;

  return (
    <StaffClassWorkspaceView
      frameId="main-content"
      selectedTab={selectedTab}
      onTabChange={setTab}
      actions={
        <>
          <Button asChild variant="secondary">
            <Link to="/teaching">Back to teaching classes</Link>
          </Button>
          <FavoriteButton record={shortcut} />
          <Button asChild variant="secondary">
            <Link to={`/classes/${classId}/credentials`}>Credentials</Link>
          </Button>
          <ClassCalendarExport classId={classId} />
        </>
      }
      connections={
        session?.workspace
          ? classConnections('teaching', classId, session.workspace)
          : []
      }
      relatedReports={
        canTeach &&
        !submissions.loading &&
        !submissions.error &&
        submissions.data
          ? reportLinks
          : []
      }
      {...(canTeach && selectedTab === 'overview'
        ? { overviewContent: <ClassAtAGlance classId={classId} /> }
        : {})}
      {...(curriculum.error != null && !curriculum.data
        ? {
            rail: (
              <Notice tone="attention">
                {curriculum.error instanceof Error
                  ? curriculum.error.message
                  : 'The pinned curriculum could not be loaded.'}{' '}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void curriculum.refetch()}
                >
                  Retry
                </Button>
              </Notice>
            ),
          }
        : {})}
      state={{
        kind: 'ready',
        record: {
          name:
            registration.data?.title || 'Teaching and facilitation workspace',
          subtitle:
            'Curriculum, schedule, roster, assignments and scoring for this class.',
          facts: [
            {
              label: 'View',
              value: roles.join(', ') || 'No staff role',
            },
          ],
          ...(curriculum.data
            ? {
                pinnedCurriculum: [
                  {
                    label: 'Curriculum',
                    value: curriculum.data.courseTitle || 'Not adopted',
                  },
                  {
                    label: 'Pinned',
                    value: curriculum.data.pinned ? 'Yes' : 'No',
                  },
                  {
                    label: 'Withdrawn',
                    value: curriculum.data.withdrawn ? 'Yes' : 'No',
                  },
                ],
              }
            : {}),
          schedule: {
            description:
              'Times are in your own time zone. Actual times are distinct from the planned schedule.',
            loading:
              schedule.loading && !schedule.data
                ? 'Loading Class schedule.'
                : false,
            ...(schedule.error != null && !schedule.data
              ? {
                  error:
                    schedule.error instanceof Error
                      ? schedule.error.message
                      : 'The Class schedule could not be loaded.',
                }
              : {}),
            onRetry: () => void schedule.refetch(),
            ...(schedule.data && !schedule.data.complete
              ? {
                  partial: 'More sessions may exist than are shown here.',
                }
              : {}),
            empty: { title: 'No scheduled occurrences' },
            rows: inStartOrder(schedule.data?.items ?? []).map((item) => ({
              id: item.id,
              name: item.title || 'Class session',
              href: recordPath({ kind: 'session', occurrenceId: item.id }),
              status: { label: item.state, tone: 'neutral' as const },
              planned: `${
                item.startsAt
                  ? withTimeThere(
                      `${dateTime(item.startsAt)} · planned end ${dateTime(item.endsAt)}`,
                      item.startsAt,
                      item.endsAt,
                      item.timezone,
                    )
                  : dateTime(null)
              } · ${item.deliveryMode}`,
              actual: [
                item.actualStart
                  ? `Actual start ${dateTime(item.actualStart)}`
                  : '',
                item.actualEnd ? `Actual end ${dateTime(item.actualEnd)}` : '',
              ]
                .filter(Boolean)
                .join(' · '),
              launch: (
                <MeetingLaunchButton occurrenceId={item.id} schedule={item} />
              ),
            })),
          },
        },
      }}
      curriculumActivities={{
        onRetry: () => void activities.refetch(),
        state: recordWindow(
          activities,
          (data) =>
            data.items.map((item) => ({
              id: item.activityId,
              kind: item.kind,
              title: item.title,
              location: `${item.unitTitle} / ${item.lessonTitle}`,
            })),
          'Curriculum activities could not be loaded.',
          (data) =>
            bounded(
              data,
              'More curriculum activities may exist than are shown here.',
            ),
        ),
      }}
      additionalTabs={[
        {
          id: 'roster',
          label: 'Roster',
          content: (
            <Stack>
              <ClassRosterPanel
                classId={classId}
                roster={roster}
                shared={shared}
                personPageOrganization={personPageOrganization}
              />
              {canTeach && selectedTab === 'roster' ? (
                <ClassCompletionPanel
                  key={`${scopeKey}:${classId}`}
                  classId={classId}
                  onChanged={roster.refetch}
                />
              ) : null}
            </Stack>
          ),
        },
        ...(canTeach
          ? [
              {
                id: 'follow-up',
                label: 'Follow up',
                content:
                  selectedTab === 'follow-up' ? (
                    <ClassFollowUp
                      key={`${scopeKey}:${classId}`}
                      classId={classId}
                    />
                  ) : null,
              },
            ]
          : []),
        {
          id: 'announcements',
          label: 'Announcements',
          content:
            selectedTab === 'announcements' ? (
              <ClassAnnouncementsPanel
                key={`${scopeKey}:${classId}`}
                classId={classId}
              />
            ) : null,
        },
        ...(canTeach
          ? [
              {
                id: 'lesson-plans',
                label: 'Lesson plans',
                content:
                  selectedTab === 'lesson-plans' ? (
                    <ClassLessonPlans
                      key={`${scopeKey}:${classId}`}
                      classId={classId}
                    />
                  ) : null,
              },
            ]
          : []),
        {
          id: 'documents',
          label: 'Documents',
          content:
            selectedTab === 'documents' ? (
              <DocumentList key={`${scopeKey}:${classId}`} classId={classId} />
            ) : null,
        },
        {
          id: 'lesson-guides',
          label: 'Lesson guides',
          content:
            selectedTab === 'lesson-guides' ? (
              <ClassLessonGuides
                key={`${scopeKey}:${classId}`}
                classId={classId}
              />
            ) : null,
        },
        ...(canTeach
          ? [
              {
                id: 'rooms',
                label: 'Rooms',
                content:
                  selectedTab === 'rooms' ? (
                    <ClassRoomMeasures
                      key={`${scopeKey}:${classId}`}
                      classId={classId}
                    />
                  ) : null,
              },
            ]
          : []),
        ...(canScore
          ? [
              {
                id: 'assessments',
                label: 'Assessments',
                content: (
                  <ClassAssessmentsTab
                    key={`${scopeKey}:${classId}`}
                    classId={classId}
                    organizationId={directoryOrganization}
                    roster={roster.data?.items ?? []}
                    rosterPartial={roster.data?.complete === false}
                  />
                ),
              },
            ]
          : []),
      ]}
      {...(canTeach
        ? {
            // Mounted only while selected: the conversation polls for new
            // messages, which must not run behind a hidden tab.
            messages:
              selectedTab === 'messages' ? (
                <InternalMessagesPanel
                  key={`${scopeKey}:${classId}`}
                  classId={classId}
                />
              ) : (
                <></>
              ),
            periodGrades: (
              <TeacherPeriodGrades
                key={`${scopeKey}:${classId}`}
                classId={classId}
              />
            ),
            studyGroups: {
              panel: (
                <StudyGroupsPanel
                  key={`${scopeKey}:${classId}`}
                  classId={classId}
                  staff
                  roster={roster.data?.items ?? []}
                />
              ),
              ...(roster.data?.complete === false
                ? {
                    partial:
                      'Additional learners may exist beyond the returned roster.',
                  }
                : {}),
            },
            assignments: (
              <div className="page-stack">
                <PlannedAssignments
                  classId={classId}
                  work={plannedWork}
                  onAdded={() => assignments.refetch()}
                />
                <Panel
                  title="Assignment revisions"
                  description="Review reads are authoritative. Draft authoring and publication controls are activated separately with exact server revision context."
                >
                  {requestedAssignment ? (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        confirmLeave(() =>
                          setSearchParams((current) => {
                            const next = new URLSearchParams(current);
                            next.delete('assignment');
                            return next;
                          }),
                        )
                      }
                    >
                      Show all assignments
                    </Button>
                  ) : null}
                  <CollectionState
                    query={assignments}
                    itemCount={visibleAssignments.length}
                    loadingLabel="Loading assignments."
                    emptyLabel={
                      requestedAssignment
                        ? 'That assignment was not found'
                        : 'No assignments'
                    }
                    incompleteLabel="More assignments may exist than are shown here."
                  >
                    <ul className="workspace-list">
                      {visibleAssignments.map((item) => (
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
                          {item.state === 'published' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              aria-label={`Change ${item.title}`}
                              onClick={() =>
                                confirmLeave(() =>
                                  setPublishedSelection(item.assignmentId),
                                )
                              }
                            >
                              Change
                            </Button>
                          ) : null}
                          <p>{item.instructions}</p>
                          {item.files.length ? (
                            <p>
                              Files for learners:{' '}
                              {item.files
                                .map((file) =>
                                  fileLabel(file.contentType, file.size),
                                )
                                .join('; ')}
                            </p>
                          ) : null}
                          <small>Due {dateTime(item.dueAt)}</small>
                        </li>
                      ))}
                    </ul>
                  </CollectionState>
                </Panel>
                {selectedPublished ? (
                  <PublishedAssignmentEditor
                    key={selectedPublished.assignmentId}
                    classId={classId}
                    assignment={selectedPublished}
                    onClose={() =>
                      confirmLeave(() => setPublishedSelection(null))
                    }
                  />
                ) : null}
                <RemovedWork classId={classId} />
                {selectedDraft ? (
                  <Button
                    variant="secondary"
                    onClick={() => confirmLeave(() => setDraftSelection(null))}
                  >
                    New assignment
                  </Button>
                ) : null}
                <ReuseAssignment
                  classId={classId}
                  onAdded={async (assignmentId) => {
                    await assignments.refetch();
                    confirmLeave(() => setDraftSelection(assignmentId));
                  }}
                />
                <AssignmentAuthoringPanel
                  key={`${selectedDraft?.assignmentId || 'new'}:${plannedPoints ?? ''}`}
                  initialDraft={selectedDraft}
                  plannedPoints={plannedPoints && gradeNumber(plannedPoints)}
                  assignments={assignments.data?.items ?? []}
                  onPublished={() => {
                    setDraftSelection(null);
                    void plannedWork.refetch();
                  }}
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
                      loading:
                        (submissions.loading && !submissions.data) ||
                        (rubrics.loading && !rubrics.data),
                      error: submissions.error ?? rubrics.error,
                    }}
                    itemCount={visibleSubmissions.length}
                    loadingLabel="Loading submissions."
                    emptyLabel={
                      requestedSubmission
                        ? 'That submission was not found'
                        : 'No submissions'
                    }
                    incompleteLabel="More submissions may exist than are shown here."
                  >
                    <ul className="workspace-list">
                      {visibleSubmissions.map((item) => (
                        <SubmissionReviewItem
                          key={`${item.id}:${item.revisionId}:${item.expectedHead}:${item.releasedAt ?? ''}`}
                          classId={classId}
                          assignmentId={item.assignmentId}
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
                          evaluationId={item.evaluationId}
                          learnerPersonId={item.learnerPersonId}
                          rubric={rubrics.data?.items.find(
                            (row) => row.assignmentId === item.assignmentId,
                          )}
                          latest={
                            !(submissions.data?.items ?? []).some(
                              (other) =>
                                other.recipientId === item.recipientId &&
                                (other.submittedAt ?? '') >
                                  (item.submittedAt ?? ''),
                            )
                          }
                          learner={`${item.givenName} ${item.familyName}`}
                          state={item.state}
                          points={item.points}
                          expectedHead={item.expectedHead}
                          revision={item.revision}
                          reload={() => submissions.refetch()}
                          notice={
                            gradeNotice?.submissionId === item.id
                              ? gradeNotice.text
                              : undefined
                          }
                          onNotice={(text) =>
                            setGradeNotice({ submissionId: item.id, text })
                          }
                        />
                      ))}
                    </ul>
                  </CollectionState>
                </Panel>
              </div>
            ),
          }
        : {})}
      {...(canScore
        ? {
            gradeRevisions: {
              outstanding: (
                <Stack key={`${scopeKey}:${classId}`}>
                  <ClassGradebook
                    classId={classId}
                    onRecorded={gradebook.refetch}
                  />
                  <OutstandingWork classId={classId} />
                </Stack>
              ),
              query: gradeSearch,
              onQueryChange: setGradeSearch,
              release:
                gradeRelease === 'released' || gradeRelease === 'unreleased'
                  ? gradeRelease
                  : 'all',
              onReleaseChange: setGradeRelease,
              onRetry: () => void gradebook.refetch(),
              state: recordWindow(
                gradebook,
                () =>
                  visibleGrades.map((item) => ({
                    id: item.id,
                    title: item.title,
                    learner: `${item.givenName} ${item.familyName}`,
                    points: `${item.points === null ? 'No points' : gradeNumber(item.points)}${item.maxPoints ? ` / ${gradeNumber(item.maxPoints)}` : ''}`,
                    detail: `${item.releasedAt ? 'Released' : 'Not released'} · ${item.state} · ${item.disposition} · revision ${item.revision}`,
                  })),
                'Class gradebook could not be loaded.',
                (data) =>
                  bounded(
                    data,
                    'More gradebook revisions may exist than are shown here.',
                  ),
              ),
            },
          }
        : {})}
    />
  );
}
