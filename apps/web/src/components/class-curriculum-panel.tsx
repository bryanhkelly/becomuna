import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import {
  Button,
  EmptyState,
  QueryState,
  RecordFacts,
  Notice,
  Panel,
  Textarea,
  Field,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState } from 'react';
import { openInNewTab } from '../lib/open-in-new-tab.js';
import { createStudyJournal } from '../lib/study-command-journal.js';
import {
  listPrivateNotes,
  type CurriculumActivity,
} from '../lib/learner-data.js';
import { activityDetails } from '../lib/activity-details.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { createApi, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { selectCurriculumActivity } from '../lib/learner-rules.js';
import { useOpenedPosition } from '../lib/learning-position.js';
import { apiHeaders } from '../lib/api.js';
import { explainNotFound } from '../lib/api-error.js';
import { lessonPlace } from '../lib/lesson-place.js';
type Client = ReturnType<typeof createApi>;
type Headers = ReturnType<typeof apiHeaders>;

function StudyControls({
  client,
  headers,
  enrollmentId,
  activity,
  onComplete,
}: {
  client: Client;
  headers: Headers;
  enrollmentId: string;
  activity: CurriculumActivity;
  onComplete: () => Promise<void>;
}) {
  const [studyId, setStudyId] = useState<string>();
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const mutation = useSdkMutation<string>();
  const journal = useRef(createStudyJournal());
  const inFlight = useRef(false);
  const [completed, setCompleted] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  async function perform(
    action: string,
    command: (key: string) => Promise<string>,
    onAccepted: (receipt: string) => void,
    refresh = false,
  ) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(action);
    setNotice(undefined);
    try {
      await mutation.execute(command, {
        intent: JSON.stringify([
          action,
          enrollmentId,
          studyId,
          activity.activityId,
        ]),
        onAccepted,
        ...(refresh ? { refresh: [onComplete] } : {}),
      });
    } finally {
      inFlight.current = false;
      setPending(undefined);
    }
  }

  async function startStudy() {
    await perform(
      'start',
      async () => {
        const attempt = journal.current.start(enrollmentId);
        const response = await client.POST(
          '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
          {
            headers,
            params: { path: { enrollmentId } },
            body: attempt,
          },
        );
        try {
          return unwrap(response).studyId;
        } catch (error) {
          throw explainNotFound(
            error,
            'Your progress can be recorded only while the class is running: from its first day until it ends. You can read the lessons now.',
          );
        }
      },
      (id) => {
        journal.current.acceptStart(enrollmentId);
        setStudyId(id);
        setNotice(
          'Study started. Mark the activity complete when you finish it.',
        );
      },
    );
  }

  async function completeActivity() {
    if (!studyId || completed.has(activity.activityId)) return;
    const activityId = activity.activityId;
    await perform(
      'complete',
      async () => {
        const attempt = journal.current.completion(studyId, activityId);
        if (!attempt.eventAccepted) {
          unwrap(
            await client.POST('/api/v1/study-sessions/{studyId}/activities', {
              headers,
              params: { path: { studyId } },
              body: {
                activityId,
                eventKey: attempt.eventKey,
                kind: 'completed',
                occurredAt: attempt.occurredAt,
                payload: { source: 'becomuna-web', explicit: true },
              },
            }),
          );
          attempt.eventAccepted = true;
        }
        const completion = unwrap(
          await client.POST(
            '/api/v1/study-sessions/{studyId}/activities/{activityId}/completion',
            {
              headers,
              params: { path: { studyId, activityId } },
              body: { idempotencyKey: attempt.idempotencyKey },
            },
          ),
        );
        return completion.completionId;
      },
      (id) => {
        setCompleted((current) => new Set([...current, activityId]));
        setNotice(`Completion ${id} was recorded.`);
      },
      true,
    );
  }

  async function endStudy() {
    if (!studyId) return;
    await perform(
      'end',
      async () => {
        unwrap(
          await client.POST('/api/v1/study-sessions/{studyId}/end', {
            headers,
            params: { path: { studyId } },
          }),
        );
        return studyId;
      },
      (id) => {
        journal.current.end(id);
        setStudyId(undefined);
        setNotice('Study ended.');
      },
      true,
    );
  }

  return (
    <Panel
      title="Study and completion"
      description="Your progress is saved when you finish an activity. Watching a video alone does not count."
    >
      <div className="action-row">
        <Button
          type="button"
          onClick={() => void startStudy()}
          loading={pending === 'start'}
          disabled={Boolean(studyId || pending)}
        >
          Start study
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void completeActivity()}
          loading={pending === 'complete'}
          disabled={
            !studyId ||
            Boolean(pending || activity.completedAt) ||
            completed.has(activity.activityId)
          }
        >
          Mark activity complete
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void endStudy()}
          loading={pending === 'end'}
          disabled={!studyId || Boolean(pending)}
        >
          End study
        </Button>
      </div>
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </Panel>
  );
}

function LessonNotes({
  classId,
  enrollmentId,
  lessonId,
}: {
  classId: string;
  enrollmentId: string;
  lessonId: string;
}) {
  const { client, context, headers, scopeKey } = useScopedSdk();
  const notes = useSdkQuery(
    `${scopeKey}:lesson-notes:${classId}:${lessonId}`,
    (signal) =>
      listPrivateNotes({ api: context, client }, classId, lessonId, signal),
  );
  const [draft, setDraft] = useState('');
  const [initialized, setInitialized] = useState(false);
  const mutation = useSdkMutation<{ body: string; revision: number }>();
  const { pending, result } = mutation;
  const notice = result
    ? `Private note revision ${result.revision} saved.`
    : undefined;

  useEffect(() => {
    if (!initialized && notes.data) {
      setDraft(notes.data[0]?.body || '');
      setInitialized(true);
    }
  }, [initialized, notes.data]);

  async function save() {
    if (notes.loading || notes.error || !notes.data) return;
    const expectedRevision = notes.data[0]?.revision || 0;
    await mutation.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.PUT(
            '/api/v1/class-enrollments/{enrollmentId}/lessons/{lessonId}/note',
            {
              headers,
              params: { path: { enrollmentId, lessonId } },
              body: { expectedRevision, body: draft, idempotencyKey },
            },
          ),
        ),
      {
        intent: JSON.stringify([
          enrollmentId,
          lessonId,
          expectedRevision,
          draft,
        ]),
        onAccepted: (receipt) => setDraft(receipt.body),
        refresh: [notes.refetch],
      },
    );
  }

  return (
    <Panel
      title="Private lesson note"
      description="Only you and people allowed to see your notes can read this."
    >
      <QueryState
        loading={notes.loading ? 'Loading your private note.' : undefined}
        error={notes.error instanceof Error ? notes.error.message : undefined}
        onRetry={() => void notes.refetch()}
      >
        <div className="form-stack">
          <Field label="Note">
            <Textarea
              value={draft}
              disabled={pending}
              onChange={(event) => {
                setDraft(event.target.value);
                mutation.reset();
              }}
            />
          </Field>
          <div>
            <Button
              type="button"
              onClick={() => void save()}
              loading={pending}
              disabled={pending || notes.loading || Boolean(notes.error)}
            >
              Save private note
            </Button>
          </div>
          {notice ? <Notice tone="success">{notice}</Notice> : null}
          <MutationNotice
            error={mutation.error}
            refreshError={mutation.refreshError}
          />
        </div>
      </QueryState>
    </Panel>
  );
}

export function CurriculumPanel({
  classId,
  enrollmentId,
  activities,
  language,
  complete,
  requestedActivityId,
  onSelect,
  reload,
}: {
  classId: string;
  enrollmentId: string;
  activities: CurriculumActivity[];
  /** What the course is written in, so a screen reader reads it right. */
  language: string | undefined;
  complete: boolean;
  requestedActivityId: string | null;
  onSelect: (id?: string) => void;
  reload: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const selected = selectCurriculumActivity(activities, requestedActivityId);
  useOpenedPosition(classId, 'activity', selected?.activityId);
  // On a phone the outline is above the activity, so an activity that was asked
  // for is brought into view instead of being searched for.
  const opened = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = opened.current;
    if (!requestedActivityId || !panel) return;
    if (panel.getBoundingClientRect().top > window.innerHeight * 0.7)
      panel.scrollIntoView({ block: 'center' });
  }, [requestedActivityId]);
  const attempt = useSdkMutation<{ attemptNo: number; state: string }>();
  const [studyRevision, setStudyRevision] = useState(0);
  const [resourceError, setResourceError] = useState<string>();

  async function startAttempt() {
    await attempt.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.POST(
            '/api/v1/class-enrollments/{classEnrollmentId}/course-attempts',
            {
              headers,
              params: { path: { classEnrollmentId: enrollmentId } },
              body: { idempotencyKey },
            },
          ),
        ),
      {
        intent: enrollmentId,
        onAccepted: () => setStudyRevision((current) => current + 1),
        refresh: [reload],
      },
    );
  }

  function openResource(activityId: string, assetId: string) {
    setResourceError(undefined);
    openInNewTab(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/curriculum/activities/{activityId}/files/{assetId}/download',
            {
              headers,
              params: { path: { classId, activityId, assetId } },
            },
          ),
        ).url,
    ).catch(() =>
      setResourceError('The resource could not be opened. Try again.'),
    );
  }

  const details = activityDetails(selected?.configuration);

  if (!activities.length && complete && requestedActivityId === null) {
    return (
      <EmptyState
        title="No curriculum activities"
        description="The Class has no learner-visible activities in the pinned curriculum."
      />
    );
  }

  return (
    <div className="learner-layout">
      <div className="page-stack">
        <Panel
          title="Curriculum outline"
          description="Activities are shown in pinned lesson and activity order."
        >
          {!complete ? (
            <Notice tone="attention">
              This activity list is incomplete. Additional activities may exist.
            </Notice>
          ) : null}
          {requestedActivityId !== null && !selected ? (
            <Notice tone="attention">
              The requested activity is not in the authorized activities
              returned for this Class.
              <Button
                type="button"
                variant="secondary"
                onClick={() => onSelect()}
              >
                Return to curriculum outline
              </Button>
            </Notice>
          ) : null}
          <ol className="curriculum-list">
            {activities.map((activity) => (
              <li key={activity.activityId}>
                <Button
                  type="button"
                  variant={
                    activity.activityId === selected?.activityId
                      ? 'outline-selected'
                      : 'outline'
                  }
                  onClick={() => onSelect(activity.activityId)}
                >
                  <span lang={language}>
                    {lessonPlace(activity)}
                    <br />
                    <strong>{activity.title}</strong>
                  </span>
                </Button>
              </li>
            ))}
          </ol>
        </Panel>
        {selected ? (
          <StudyControls
            key={`${enrollmentId}:${studyRevision}`}
            client={client}
            headers={headers}
            enrollmentId={enrollmentId}
            activity={selected}
            onComplete={reload}
          />
        ) : null}
      </div>
      <aside className="rail-stack" aria-label="Selected activity">
        {selected ? (
          <>
            <div ref={opened}>
              <Panel
                title={selected.title}
                description={`${selected.kind} activity`}
              >
                <RecordFacts
                  columns={1}
                  items={[
                    {
                      label: 'Lesson',
                      value: (
                        <span lang={language}>{selected.lessonTitle}</span>
                      ),
                    },
                    {
                      label: 'Unit',
                      value: (
                        <span lang={language}>{selected.unitTitle}</span>
                      ),
                    },
                    {
                      label: 'Completion',
                      value: selected.completedAt
                        ? `Completed ${dateTime(selected.completedAt)}`
                        : 'Incomplete',
                    },
                  ]}
                />
                {details.length ? (
                  <RecordFacts
                    columns={1}
                    items={details.map((item) => ({
                      label: item.label,
                      value: item.href ? (
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {item.value}
                        </a>
                      ) : (
                        <span lang={language}>{item.value}</span>
                      ),
                    }))}
                  />
                ) : null}
                {resourceError ? (
                  <Notice tone="danger">{resourceError}</Notice>
                ) : null}
                {selected.assetIds.length ? (
                  <div className="action-row">
                    {selected.assetIds.map((assetId, index) => (
                      <Button
                        key={assetId}
                        type="button"
                        variant="outline"
                        onClick={() =>
                          openResource(selected.activityId, assetId)
                        }
                      >
                        {selected.assetIds.length > 1
                          ? `Open file ${index + 1}`
                          : 'Open file'}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p>No file is attached.</p>
                )}
              </Panel>
            </div>
            <LessonNotes
              key={`${selected.lessonId}:${enrollmentId}`}
              classId={classId}
              enrollmentId={enrollmentId}
              lessonId={selected.lessonId}
            />
          </>
        ) : null}
        <Panel
          title="Course attempts"
          description="Take the class again as a new attempt."
        >
          <Button
            type="button"
            variant="secondary"
            onClick={() => void startAttempt()}
            loading={attempt.pending}
            disabled={attempt.pending}
          >
            Start course attempt
          </Button>
          {attempt.result ? (
            <Notice tone="success">
              Course attempt {attempt.result.attemptNo} started (
              {attempt.result.state}).
            </Notice>
          ) : null}
          <MutationNotice
            error={attempt.error}
            refreshError={attempt.refreshError}
          />
        </Panel>
      </aside>
    </div>
  );
}
