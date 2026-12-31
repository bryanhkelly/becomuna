import {
  Button,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import type { FormReceipt } from '../lib/assessment-authoring.js';
import {
  plannedWorkText,
  type ClassPlannedWork,
  type useClassPlannedWork,
} from '../lib/planned-work.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { MutationNotice } from './mutation-notice.js';

type Work = ReturnType<typeof useClassPlannedWork>;
type AssignmentState = ClassPlannedWork['assignments'][number]['state'];

const states: Record<
  AssignmentState,
  { label: string; tone: 'neutral' | 'success' | 'attention' }
> = {
  planned: { label: 'Not added', tone: 'neutral' },
  draft: { label: 'Draft', tone: 'attention' },
  published: { label: 'Published', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
};

/** Published work takes its category from the class's rules at that moment. */
function GradingFirst({ data }: { data: ClassPlannedWork }) {
  return data.grading && !data.gradingConfigured ? (
    <Notice tone="attention">
      The course plans how this class is graded. Set the grading rules before
      publishing work, so each piece counts in its planned category.
    </Notice>
  ) : null;
}

/** The course's assignments, which a teacher adds to the class as drafts. */
export function PlannedAssignments({
  classId,
  work,
  onAdded,
}: {
  classId: string;
  work: Work;
  onAdded: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const adding = useSdkMutation<{ addedAssignmentIds: string[] }>();
  const data = work.data;
  if (work.error instanceof Error)
    return <Notice tone="danger">{work.error.message}</Notice>;
  if (!data?.assignments.length) return null;
  const waiting = data.assignments.filter(({ state }) => state === 'planned');
  const add = (assignmentIds: string[]) =>
    void adding.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/planned-work/assignments',
            {
              headers,
              params: { path: { classId } },
              body: { assignmentIds },
            },
          ),
        ),
      {
        intent: assignmentIds.join(),
        refresh: [work.refetch, onAdded],
      },
    );
  return (
    <Panel
      title="Assignments from the course"
      description="Add one as a draft, set its due date, then publish it. Its planned rubric is applied when you publish it with the planned points."
    >
      <Stack>
        <GradingFirst data={data} />
        <MutationNotice
          error={adding.error}
          refreshError={adding.refreshError}
        />
        <RecordList label="Assignments from the course">
          {data.assignments.map((item) => (
            <RecordRow
              key={item.assignmentId}
              title={item.title}
              context={item.lessonTitle}
              detail={plannedWorkText(item, data.grading)}
              status={
                <StatusBadge tone={states[item.state].tone}>
                  {states[item.state].label}
                </StatusBadge>
              }
              actions={
                item.state === 'planned' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Add ${item.title}`}
                    disabled={adding.pending}
                    onClick={() => add([item.assignmentId])}
                  >
                    Add
                  </Button>
                ) : undefined
              }
            />
          ))}
        </RecordList>
        {waiting.length > 1 ? (
          <span>
            <Button
              variant="secondary"
              loading={adding.pending}
              disabled={adding.pending}
              onClick={() => add(waiting.map((item) => item.assignmentId))}
            >
              Add all {waiting.length}
            </Button>
          </span>
        ) : null}
      </Stack>
    </Panel>
  );
}

/** The course's quizzes, ready to be given to the class. */
export function PlannedAssessments({
  work,
  chosen,
  onChoose,
}: {
  work: Work;
  /** The assessment version being given to the class now. */
  chosen: string | undefined;
  onChoose: (form: FormReceipt) => void;
}) {
  const data = work.data;
  if (work.error instanceof Error)
    return <Notice tone="danger">{work.error.message}</Notice>;
  if (!data?.assessments.length) return null;
  return (
    <Panel
      title="Assessments from the course"
      description="Choose one to give to this class. The dates and access are set under Class administration."
    >
      <Stack>
        <GradingFirst data={data} />
        <RecordList label="Assessments from the course">
          {data.assessments.map((item) => (
            <RecordRow
              key={item.assessmentVersionId}
              title={item.title}
              context={item.lessonTitle}
              detail={plannedWorkText(item, data.grading)}
              status={
                item.administrationCount ? (
                  <StatusBadge tone="success">Given</StatusBadge>
                ) : (
                  <StatusBadge>Not given</StatusBadge>
                )
              }
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Choose ${item.title}`}
                  disabled={chosen === item.assessmentVersionId}
                  onClick={() =>
                    onChoose({
                      versionId: item.assessmentVersionId,
                      title: item.title,
                      state: 'published',
                      purpose: item.purpose,
                    })
                  }
                >
                  {chosen === item.assessmentVersionId ? 'Chosen' : 'Choose'}
                </Button>
              }
            />
          ))}
        </RecordList>
      </Stack>
    </Panel>
  );
}
