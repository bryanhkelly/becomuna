import {
  Button,
  Drawer,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
  Link as TextLink,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { readableCode } from '../lib/person-record.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { openInNewTab } from '../lib/open-in-new-tab.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CourseAbout } from './course-about.js';
import { CoursePlannedWorkPanels } from './course-planned-work.js';
import { SessionPlans } from './lesson-session-plans.js';
import { OperationForm, formText } from './operation-form.js';

function useLessonContent(courseVersionId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:lesson-content:${courseVersionId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/curriculum/versions/{courseVersionId}/lessons',
          { headers, signal, params: { path: { courseVersionId } } },
        ),
      ),
  );
}
type LessonContent = NonNullable<ReturnType<typeof useLessonContent>['data']>;
type Lesson = LessonContent['items'][number];

const tooLong = (value: unknown) =>
  formText(value).trim().length > 20_000
    ? 'Use 20,000 characters or fewer.'
    : undefined;

const linkProblem = (value: unknown) => {
  const link = formText(value).trim();
  return link && (link.length > 2_000 || !/^https:\/\/[^\s<>"]+$/.test(link))
    ? 'Enter a full web address that starts with https://.'
    : undefined;
};
const linkField = (activityId: string) => `${activityId}-link`;

function LessonForm({
  lesson,
  refresh,
  onSaved,
}: {
  lesson: Lesson;
  refresh: () => Promise<void>;
  onSaved: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const [revision] = useState(lesson.revision);
  return (
    <OperationForm
      compact
      draftKey={lesson.lessonId}
      fields={[
        ...lesson.activities.flatMap((activity) => [
          {
            name: activity.activityId,
            label: `${activity.title} (${readableCode(activity.kind)}): instructions`,
            description: 'Learners read this.',
            type: 'textarea' as const,
            initialValue: activity.instructions ?? '',
            validate: tooLong,
          },
          {
            name: linkField(activity.activityId),
            label: `${activity.title}: link`,
            description: 'A web page or video for learners to open. Optional.',
            type: 'text' as const,
            initialValue: activity.link ?? '',
            validate: linkProblem,
          },
        ]),
        {
          name: 'teacherGuide',
          label: 'Teacher guide',
          description: 'Only teachers read this.',
          type: 'textarea',
          initialValue: lesson.teacherGuide ?? '',
          validate: tooLong,
        },
        {
          name: 'facilitatorGuide',
          label: 'Facilitator guide',
          description:
            'For whoever runs the room when the teacher is online or away. Only staff read this. Optional.',
          type: 'textarea',
          initialValue: lesson.facilitatorGuide ?? '',
          validate: tooLong,
        },
      ]}
      submitLabel="Save lesson"
      successLabel="Lesson saved."
      refresh={[refresh]}
      onSuccess={onSaved}
      onSubmit={async (values) =>
        unwrap(
          await client.PUT('/api/v1/curriculum/lessons/{lessonId}/content', {
            headers,
            params: { path: { lessonId: lesson.lessonId } },
            body: {
              expectedRevision: revision,
              teacherGuide: formText(values['teacherGuide']).trim() || null,
              facilitatorGuide:
                formText(values['facilitatorGuide']).trim() || null,
              activities: lesson.activities.map((activity) => ({
                activityId: activity.activityId,
                instructions:
                  formText(values[activity.activityId]).trim() || null,
                link:
                  formText(values[linkField(activity.activityId)]).trim() ||
                  null,
              })),
            },
          }),
        )
      }
    />
  );
}

/** What staff need for a lesson, apart from what learners get. */
function StaffFiles({ lesson }: { lesson: Lesson }) {
  const { client, headers } = useScopedSdk();
  const [error, setError] = useState('');
  if (!lesson.staffFiles.length) return null;
  return (
    <section>
      <h4>Staff files</h4>
      <p>Learners cannot open these.</p>
      <RecordList label={`Staff files for ${lesson.title}`}>
        {lesson.staffFiles.map((file) => (
          <RecordRow
            key={file.assetId}
            title={file.title}
            detail={readableCode(file.kind)}
          >
            <Button
              type="button"
              variant="outline"
              aria-label={`Open ${file.title}`}
              onClick={() => {
                setError('');
                openInNewTab(
                  async () =>
                    unwrap(
                      await client.POST(
                        '/api/v1/curriculum/lessons/{lessonId}/staff-files/{assetId}/download',
                        {
                          headers,
                          params: {
                            path: {
                              lessonId: lesson.lessonId,
                              assetId: file.assetId,
                            },
                          },
                        },
                      ),
                    ).url,
                ).catch(() =>
                  setError('The file could not be opened. Try again.'),
                );
              }}
            >
              Open
            </Button>
          </RecordRow>
        ))}
      </RecordList>
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </section>
  );
}

/** What each lesson says; written only where the version is still open. */
function Lessons({
  courseVersionId,
  writing,
}: {
  courseVersionId: string;
  writing: boolean;
}) {
  const query = useLessonContent(courseVersionId);
  const [open, setOpen] = useState('');
  const editable = writing && query.data?.editable === true;
  return (
    <QueryState
      state={queryView(query, 'Loading lessons.')}
      onRetry={() => void query.refetch()}
    >
      <Stack>
        {writing && query.data && !editable ? (
          <Notice tone="info">
            This version is approved or published, so its lessons stay as they
            are. To change an imported course, import the next revision of its
            plan.
          </Notice>
        ) : null}
        {query.data ? <CourseAbout course={query.data.course} /> : null}
        {query.data ? <SessionPlans content={query.data} /> : null}
        {writing ? (
          <CoursePlannedWorkPanels courseVersionId={courseVersionId} />
        ) : null}
        {query.data?.items.map((lesson) => (
          <Panel
            key={lesson.lessonId}
            title={lesson.title}
            description={`${lesson.unitTitle}${lesson.required ? '' : ' · Optional'}`}
          >
            {editable && open === lesson.lessonId ? (
              <LessonForm
                lesson={lesson}
                refresh={query.refetch}
                onSaved={() => setOpen('')}
              />
            ) : (
              <Stack>
                {lesson.objectives.length ? (
                  <section>
                    <h4>Objectives</h4>
                    <ul>
                      {lesson.objectives.map((objective, index) => (
                        <li key={index}>{objective}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                {lesson.activities.map((activity) => (
                  <section key={activity.activityId}>
                    <h4>{activity.title}</h4>
                    <p className="prompt-block">
                      {activity.instructions ??
                        (activity.link ? '' : 'No instructions.')}
                    </p>
                    {activity.link ? (
                      <TextLink href={activity.link}>{activity.link}</TextLink>
                    ) : null}
                  </section>
                ))}
                <section>
                  <h4>Teacher guide</h4>
                  <p className="prompt-block">
                    {lesson.teacherGuide ?? 'No teacher guide.'}
                  </p>
                </section>
                {lesson.facilitatorGuide ? (
                  <section>
                    <h4>Facilitator guide</h4>
                    <p className="prompt-block">{lesson.facilitatorGuide}</p>
                  </section>
                ) : null}
                <StaffFiles lesson={lesson} />
                {editable ? (
                  <span>
                    <Button
                      type="button"
                      variant="outline"
                      aria-label={`Write ${lesson.title}`}
                      onClick={() => setOpen(lesson.lessonId)}
                    >
                      Write
                    </Button>
                  </span>
                ) : null}
              </Stack>
            )}
          </Panel>
        ))}
      </Stack>
    </QueryState>
  );
}

export function LessonContentDrawer({
  version,
  onClose,
}: {
  version: { courseVersionId: string; revision: number } | null;
  onClose: () => void;
}) {
  return (
    <Drawer
      open={version !== null}
      size="wide"
      title="Lessons"
      description={`Sessions, objectives, instructions, guides and staff files of version ${version?.revision ?? ''}.`}
      onClose={onClose}
    >
      {version ? (
        <Lessons
          key={version.courseVersionId}
          courseVersionId={version.courseVersionId}
          writing
        />
      ) : null}
    </Drawer>
  );
}

/** For a class's teachers: the lessons of the curriculum the class uses. */
export function ClassLessonGuides({ classId }: { classId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const curriculum = useSdkQuery(
    `${scopeKey}:class-curriculum:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/curriculum', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
  const courseVersionId = curriculum.data?.courseVersionId;
  return (
    <QueryState
      state={queryView(curriculum, 'Loading the class curriculum.')}
      onRetry={() => void curriculum.refetch()}
    >
      {courseVersionId ? (
        <Lessons courseVersionId={courseVersionId} writing={false} />
      ) : (
        <EmptyState
          title="No curriculum yet"
          description="Lesson guides appear once this class uses a curriculum."
        />
      )}
    </QueryState>
  );
}
