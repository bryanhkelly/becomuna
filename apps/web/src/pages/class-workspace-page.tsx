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
import { loadClassWorkspace, loadRegistration } from '../lib/learner-data.js';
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
import { useSdkQuery } from '../lib/query.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { confirmLeave } from '../lib/unsaved-changes.js';

export function ClassWorkspacePage() {
  const { classId = '' } = useParams();
  const { client, context, session, scopeKey } = useScopedSdk();
  const [searchParams, setSearchParams] = useSearchParams();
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
      const [data, registration] = await Promise.all([
        loadClassWorkspace(
          { api: context, client },
          classId,
          session.context.representedPersonId,
          signal,
        ),
        loadRegistration({ api: context, client }, classId, signal),
      ]);
      return { ...data, registration };
    },
  );

  const nextActivity = workspace.data
    ? nextIncompleteActivity(workspace.data.activities)
    : undefined;
  const tabs = workspace.data
    ? [
        {
          id: 'overview',
          label: 'Overview',
          content: (
            <div className="page-stack">
              <Notice tone="info">
                This class serves both credit and noncredit learners. Official
                credit and certificates are issued separately.
              </Notice>
              <RecordFacts
                columns={3}
                items={[
                  {
                    label: 'Curriculum',
                    value:
                      workspace.data.curriculum?.courseTitle || 'Not adopted',
                  },
                  {
                    label: 'Pinned',
                    value: workspace.data.curriculum?.pinned ? 'Yes' : 'No',
                  },
                  {
                    label: 'Withdrawn',
                    value: workspace.data.curriculum?.withdrawn ? 'Yes' : 'No',
                  },
                  {
                    label: 'Completed activities',
                    value: `${workspace.data.progress.completedActivityCount} of ${workspace.data.progress.activityCount}`,
                  },
                  {
                    label: 'Verified learning minutes',
                    value: workspace.data.progress.verifiedLearningMinutes,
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
                    : !workspace.data.activitiesComplete
                      ? 'The activity read is incomplete. More activities may remain.'
                      : workspace.data.activities.length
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
            <CurriculumPanel
              classId={classId}
              enrollmentId={workspace.data.progress.classEnrollmentId}
              key={`${scopeKey}:${classId}`}
              activities={workspace.data.activities}
              complete={workspace.data.activitiesComplete}
              requestedActivityId={searchParams.get('activity')}
              onSelect={(id) => setTab('curriculum', id)}
              reload={workspace.refetch}
            />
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
            <SchedulePanel
              sessions={workspace.data.schedule}
              complete={workspace.data.scheduleComplete}
            />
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
          path: `/classes/${classId}`,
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
