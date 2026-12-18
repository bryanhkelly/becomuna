import { InternalMessagesPanel } from '../components/internal-messages-panel.js';
import {
  Button,
  ContentTabs,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  Notice,
  Panel,
} from '@becomuna/brentwood';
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
import { CurriculumPanel } from '../components/class-curriculum-panel.js';
import { AssignmentsPanel } from '../components/class-assignments-panel.js';
import { AssessmentPanel } from '../components/class-assessment-panel.js';
import { GradesPanel } from '../components/class-grades-panel.js';
import {
  SchedulePanel,
  TracksPanel,
  EnrollmentAccessPanel,
} from '../components/class-participation-panels.js';
import { useOptionalSdkQuery, useSdkQuery } from '../lib/query.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { confirmLeave } from '../lib/unsaved-changes.js';
import { recordPath } from '../lib/record-routes.js';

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
        return next;
      }),
    );
  }
  const workspace = useSdkQuery(
    `${scopeKey}:class:${classId}`,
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
    Boolean(workspace.data) && view === 'schedule',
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
                          ? `${nextActivity.unitTitle} / ${nextActivity.lessonTitle}: ${nextActivity.title}`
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
            <AssessmentPanel
              enrollmentId={workspace.data.progress.classEnrollmentId}
            />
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
                <SchedulePanel
                  sessions={schedule.data.items}
                  complete={schedule.data.complete}
                />
              ) : null}
            </QueryState>
          ),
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

  useRecordRecentDestination(
    useRecentDestinationScope(),
    workspace.data?.registration.title
      ? {
          path: recordPath({ kind: 'class', classId: classId }),
          label: workspace.data.registration.title,
          kind: 'class',
        }
      : null,
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Class"
        title={workspace.data?.registration.title || 'Class workspace'}
        subtitle="Details, pinned curriculum, schedule, learner work, and released outcomes in one Class experience."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link to="/learning">Back to My Learning</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link
                to={`/classes/${encodeURIComponent(classId)}/announcements`}
              >
                Announcements
              </Link>
            </Button>
          </>
        }
      />
      <ClassConnections
        classId={classId}
        surface="learner"
        workspace={session?.workspace}
      />
      {!workspace.loading && !workspace.error && workspace.data ? (
        <ReportingLinks
          reportKeys={[
            'learning-progress',
            'class-assignments',
            'released-grades',
          ]}
          classId={classId}
        />
      ) : null}
      <QueryState
        loading={
          workspace.loading
            ? 'Loading this authorized Class workspace.'
            : undefined
        }
        error={
          workspace.error instanceof Error ? workspace.error.message : undefined
        }
        onRetry={() => void workspace.refetch()}
      >
        {tabs.length ? (
          <ContentTabs
            tabs={tabs}
            selected={
              tabs.find((item) => item.id === searchParams.get('view'))?.id ??
              'overview'
            }
            onChange={(view) => setTab(view)}
            label="Class workspace views"
          />
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
