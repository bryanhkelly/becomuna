import { learnerClassLine } from '../lib/class-meetings.js';
import { lessonPlace } from '../lib/lesson-place.js';
import { useAddressName } from '../lib/use-address-name.js';
import { InternalMessagesPanel } from '../components/internal-messages-panel.js';
import {
  Button,
  QueryState,
  RecordFacts,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { LearnerClassPage } from '@becomuna/brentwood/pages';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  loadClassLearningProgress,
  loadClassCurriculum,
  loadClassSchedule,
  loadRegistration,
} from '../lib/learner-data.js';
import { nextIncompleteActivity } from '../lib/learner-rules.js';
import { ClassConnections } from '../components/class-connections.js';
import { ReportingLinks } from '../components/reporting-links.js';
import { StudyGroupsPanel } from '../components/study-groups-panel.js';
import { ClassCalendarExport } from '../components/class-calendar-export.js';
import { OnlineClassPanel } from '../components/online-class-panel.js';
import { CurriculumPanel } from '../components/class-curriculum-panel.js';
import { ClassAnnouncementsPanel } from '../components/class-announcements-panel.js';
import { AssignmentsPanel } from '../components/class-assignments-panel.js';
import { AssessmentPanel } from '../components/class-assessment-panel.js';
import { AssessmentResults } from '../components/class-assessment-results.js';
import { GradesPanel } from '../components/class-grades-panel.js';
import {
  SchedulePanel,
  TracksPanel,
  EnrollmentAccessPanel,
} from '../components/class-participation-panels.js';
import { queryFailure } from '../lib/collection-view.js';
import { useOptionalSdkQuery, useSdkQuery } from '../lib/query.js';
import { FavoriteButton } from '../components/favorite-button.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { confirmLeave } from '../lib/unsaved-changes.js';

export function ClassWorkspacePage() {
  const { classId = '' } = useParams();
  const { client, context, session, scopeKey } = useScopedSdk();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get('view');
  const view =
    requestedView &&
    [
      'curriculum',
      'assignments',
      'assessment',
      'grades',
      'schedule',
      'announcements',
      'messages',
      'study-groups',
      'tracks',
    ].includes(requestedView)
      ? requestedView
      : 'overview';
  function setTab(view: string, activityId?: string) {
    confirmLeave(() =>
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        if (view === 'overview') next.delete('view');
        else next.set('view', view);
        if (view !== 'curriculum') next.delete('activity');
        else if (activityId) next.set('activity', activityId);
        else next.delete('activity');
        if (view !== 'assignments') next.delete('assignment');
        if (view !== 'assessment') next.delete('administration');
        return next;
      }),
    );
  }
  const workspace = useSdkQuery(
    // Not the Class record's key: the two pages read different shapes.
    `${scopeKey}:learner-class-workspace:${classId}`,
    async (signal) => {
      if (!session)
        throw new Error('Sign in before opening a Class workspace.');
      const [progress, registration] = await Promise.all([
        loadClassLearningProgress({ api: context, client }, classId, signal),
        loadRegistration({ api: context, client }, classId, signal),
      ]);
      return { progress, registration };
    },
  );

  const curriculum = useOptionalSdkQuery(
    Boolean(workspace.data) && (view === 'overview' || view === 'curriculum'),
    `${scopeKey}:class:${classId}:curriculum`,
    (signal) => loadClassCurriculum({ api: context, client }, classId, signal),
  );
  const schedule = useOptionalSdkQuery(
    Boolean(workspace.data) && (view === 'overview' || view === 'schedule'),
    `${scopeKey}:class:${classId}:schedule`,
    (signal) => loadClassSchedule({ api: context, client }, classId, signal),
  );
  const nextActivity = curriculum.data
    ? nextIncompleteActivity(curriculum.data.activities)
    : undefined;
  const curriculumState = {
    loading: curriculum.loading ? 'Loading curriculum.' : undefined,
    error:
      curriculum.error instanceof Error ? curriculum.error.message : undefined,
    onRetry: () => void curriculum.refetch().catch(() => undefined),
  };
  const tabs = workspace.data
    ? [
        {
          id: 'overview',
          label: 'Overview',
          content: (
            <div className="page-stack">
              {schedule.data ? (
                <OnlineClassPanel
                  key={`${scopeKey}:${classId}`}
                  sessions={schedule.data.items}
                  onOpenRoom={() => setTab('schedule')}
                />
              ) : null}
              <QueryState {...curriculumState}>
                {curriculum.data ? (
                  <>
                    <Notice tone="info">
                      This class serves both credit and noncredit learners.
                      Official credit and certificates are issued separately.
                    </Notice>
                    <RecordFacts
                      columns={3}
                      items={[
                        {
                          label: 'Curriculum',
                          value:
                            curriculum.data.curriculum?.courseTitle ||
                            'Not adopted',
                        },
                        {
                          label: 'Pinned',
                          value: curriculum.data.curriculum?.pinned
                            ? 'Yes'
                            : 'No',
                        },
                        {
                          label: 'Withdrawn',
                          value: curriculum.data.curriculum?.withdrawn
                            ? 'Yes'
                            : 'No',
                        },
                        {
                          label: 'Completed activities',
                          value: `${workspace.data.progress.completedActivityCount} of ${workspace.data.progress.activityCount}`,
                        },
                        {
                          label: 'Verified learning minutes',
                          value:
                            workspace.data.progress.verifiedLearningMinutes,
                        },
                        {
                          label: 'Active study seconds',
                          value: workspace.data.progress.activeStudySeconds,
                        },
                      ]}
                    />
                    <Panel
                      title="Resume"
                      description={
                        nextActivity
                          ? 'The next curriculum activity with no authoritative completion evidence.'
                          : !curriculum.data.activitiesComplete
                            ? 'The activity read is incomplete. More activities may remain.'
                            : curriculum.data.activities.length
                              ? 'All returned activities have completion evidence.'
                              : 'No learner-visible activities are currently returned.'
                      }
                    >
                      <p>
                        {nextActivity
                          ? `${lessonPlace(nextActivity)}: ${nextActivity.title}`
                          : 'No incomplete activity is currently returned.'}
                      </p>
                      {nextActivity ? (
                        <Button
                          type="button"
                          onClick={() =>
                            setTab('curriculum', nextActivity.activityId)
                          }
                        >
                          Open next activity
                        </Button>
                      ) : null}
                    </Panel>
                  </>
                ) : null}
              </QueryState>
              <EnrollmentAccessPanel
                enrollmentId={workspace.data.progress.classEnrollmentId}
              />
            </div>
          ),
        },
        {
          id: 'curriculum',
          label: 'Curriculum',
          content: (
            <QueryState {...curriculumState}>
              {curriculum.data ? (
                <CurriculumPanel
                  classId={classId}
                  enrollmentId={workspace.data.progress.classEnrollmentId}
                  key={`${scopeKey}:${classId}`}
                  activities={curriculum.data.activities}
                  language={curriculum.data.curriculum?.language}
                  complete={curriculum.data.activitiesComplete}
                  requestedActivityId={searchParams.get('activity')}
                  onSelect={(id) => setTab('curriculum', id)}
                  reload={async () => {
                    await Promise.all([
                      workspace.refetch(),
                      curriculum.refetch(),
                    ]);
                  }}
                />
              ) : null}
            </QueryState>
          ),
        },
        {
          id: 'assignments',
          label: 'Assignments',
          content: (
            <AssignmentsPanel
              classId={classId}
              requestedAssignmentId={searchParams.get('assignment')}
            />
          ),
        },
        {
          id: 'assessment',
          label: 'Assessment',
          content: (
            <div className="page-stack">
              <AssessmentPanel
                classId={classId}
                enrollmentId={workspace.data.progress.classEnrollmentId}
              />
              <AssessmentResults
                classId={classId}
                language={curriculum.data?.curriculum?.language}
              />
            </div>
          ),
        },
        {
          id: 'grades',
          label: 'Released grades',
          content: <GradesPanel classId={classId} />,
        },
        {
          id: 'schedule',
          label: 'Schedule',
          content: (
            <QueryState
              loading={schedule.loading ? 'Loading schedule.' : undefined}
              error={
                schedule.error instanceof Error
                  ? schedule.error.message
                  : undefined
              }
              onRetry={() => void schedule.refetch().catch(() => undefined)}
            >
              {schedule.data ? (
                <div className="page-stack">
                  <div className="action-row">
                    <ClassCalendarExport classId={classId} />
                  </div>
                  <SchedulePanel
                    sessions={schedule.data.items}
                    complete={schedule.data.complete}
                  />
                </div>
              ) : null}
            </QueryState>
          ),
        },
        {
          id: 'announcements',
          label: 'Announcements',
          content:
            view === 'announcements' ? (
              <ClassAnnouncementsPanel
                key={`${scopeKey}:${classId}`}
                classId={classId}
              />
            ) : null,
        },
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
          id: 'study-groups',
          label: 'Study groups',
          content: (
            <StudyGroupsPanel
              key={`${scopeKey}:${classId}`}
              classId={classId}
              enrollmentId={workspace.data.progress.classEnrollmentId}
            />
          ),
        },
        {
          id: 'tracks',
          label: 'Tracks',
          content: (
            <TracksPanel
              classId={classId}
              enrollmentId={workspace.data.progress.classEnrollmentId}
            />
          ),
        },
      ]
    : [];

  useAddressName(classId, workspace.data?.registration.title);
  const shortcut = workspace.data?.registration.title
    ? { kind: 'class' as const, id: classId }
    : undefined;
  useRecordRecentDestination(useRecentDestinationScope(), shortcut);

  const failure = queryFailure(workspace);

  return (
    <LearnerClassPage
      frameId="main-content"
      onRetry={() => void workspace.refetch()}
      onTabChange={(view) => setTab(view)}
      state={
        failure !== undefined
          ? { kind: 'error', message: failure }
          : !workspace.data
            ? { kind: 'loading' }
            : {
                kind: 'ready',
                title: workspace.data.registration.title || 'Class workspace',
                description: learnerClassLine(
                  workspace.data.registration.deliveryMode,
                  workspace.data.registration.meetings,
                ),
                instructors: [],
                activities: [],
                tabs,
                selectedTab:
                  tabs.find((item) => item.id === searchParams.get('view'))
                    ?.id ?? 'overview',
                tabsLabel: 'Class workspace views',
                actions: (
                  <>
                    <Button asChild variant="secondary">
                      <Link to="/learning">Back to My Learning</Link>
                    </Button>
                    <FavoriteButton record={shortcut} />
                  </>
                ),
                related: (
                  <>
                    <ClassConnections
                      classId={classId}
                      surface="learner"
                      workspace={session?.workspace}
                    />
                    <ReportingLinks
                      reportKeys={[
                        'learning-progress',
                        'class-assignments',
                        'released-grades',
                      ]}
                      classId={classId}
                    />
                  </>
                ),
              }
      }
    />
  );
}
