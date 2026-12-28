import {
  Button,
  Drawer,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { readableCode } from '../lib/person-record.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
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
type Lesson = NonNullable<
  ReturnType<typeof useLessonContent>['data']
>['items'][number];

const tooLong = (value: unknown) =>
  formText(value).trim().length > 20_000
    ? 'Use 20,000 characters or fewer.'
    : undefined;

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
        ...lesson.activities.map((activity) => ({
          name: activity.activityId,
          label: `${activity.title} (${readableCode(activity.kind)}): instructions`,
          description: 'Learners read this.',
          type: 'textarea' as const,
          initialValue: activity.instructions ?? '',
          validate: tooLong,
        })),
        {
          name: 'teacherGuide',
          label: 'Teacher guide',
          description: 'Only teachers read this.',
          type: 'textarea',
          initialValue: lesson.teacherGuide ?? '',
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
              activities: lesson.activities.map((activity) => ({
                activityId: activity.activityId,
                instructions:
                  formText(values[activity.activityId]).trim() || null,
              })),
            },
          }),
        )
      }
    />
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
            are. Make a new version to change them.
          </Notice>
        ) : null}
        {query.data?.items.map((lesson) => (
          <Panel
            key={lesson.lessonId}
            title={lesson.title}
            description={lesson.unitTitle}
          >
            {editable && open === lesson.lessonId ? (
              <LessonForm
                lesson={lesson}
                refresh={query.refetch}
                onSaved={() => setOpen('')}
              />
            ) : (
              <Stack>
                {lesson.activities.map((activity) => (
                  <section key={activity.activityId}>
                    <h4>{activity.title}</h4>
                    <p className="prompt-block">
                      {activity.instructions ?? 'No instructions.'}
                    </p>
                  </section>
                ))}
                <section>
                  <h4>Teacher guide</h4>
                  <p className="prompt-block">
                    {lesson.teacherGuide ?? 'No teacher guide.'}
                  </p>
                </section>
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
      description={`Instructions and teacher guides of version ${version?.revision ?? ''}.`}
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
