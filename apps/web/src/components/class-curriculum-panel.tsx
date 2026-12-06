import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import {
  Button,
  EmptyState,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
  Textarea,
  Field,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState } from 'react';
import { createStudyJournal } from '../lib/study-command-journal.js';
import {
  listPrivateNotes,
  type CurriculumActivity,
} from '../lib/learner-data.js';
import {
  formatDateTime as dateTime,
  formatPrompt as promptOf,
} from '../lib/format.js';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { apiHeaders } from '../lib/api.js';
type Client = ReturnType<typeof createApi>;
type Headers = ReturnType<typeof apiHeaders>;

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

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
        intent: JSON.stringify([action, enrollmentId, studyId, activity.activityId]),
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
        const result = unwrap(
          await client.POST(
            '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
            {
              headers,
              params: { path: { enrollmentId } },
              body: attempt,
            },
          ),
        );
        return result.studyId;
      },
      (id) => {
        journal.current.acceptStart(enrollmentId);
        setStudyId(id);
        setNotice(`Study session ${id} started.`);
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
        setNotice(`Completion ${id} was recorded by the server.`);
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
        setNotice(
          'The study session ended. No time was inferred in the browser.',
        );
      },
      true,
    );
  }

  return (
    <WorkspacePanel
      title="Study and completion"
      description="Only explicit events and API-confirmed completion are recorded. Playback and elapsed browser time are not evidence."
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
            !studyId || Boolean(pending || activity.completedAt) || completed.has(activity.activityId)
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
      {notice ? (
        <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
      ) : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </WorkspacePanel>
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
    <WorkspacePanel
      title="Private lesson note"
      description="Visible only through the learner's authorized note projection."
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
          {notice ? (
            <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
          ) : null}
          <MutationNotice
            error={mutation.error}
            refreshError={mutation.refreshError}
          />
        </div>
      </QueryState>
    </WorkspacePanel>
  );
}

export function CurriculumPanel({
  classId,
  enrollmentId,
  activities,
  reload,
}: {
  classId: string;
  enrollmentId: string;
  activities: CurriculumActivity[];
  reload: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const [selectedId, setSelectedId] = useState('');
  const selected =
    activities.find((item) => item.activityId === selectedId) ||
    activities.find((item) => !item.completedAt) ||
    activities[0];
  const [attemptPending, setAttemptPending] = useState(false);
  const [attemptNotice, setAttemptNotice] = useState<string>();
  const [attemptError, setAttemptError] = useState<string>();

  async function startAttempt() {
    setAttemptPending(true);
    setAttemptError(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/course-attempts',
          {
            headers,
            params: { path: { classEnrollmentId: enrollmentId } },
            body: { idempotencyKey: requestId() },
          },
        ),
      );
      setAttemptNotice(
        `Course attempt ${result.attemptNo} started (${result.state}).`,
      );
    } catch (cause) {
      setAttemptError(
        messageOf(cause, 'A new course attempt could not be started.'),
      );
    } finally {
      setAttemptPending(false);
    }
  }

  async function openResource(activityId: string, assetId: string) {
    const result = unwrap(
      await client.POST(
        '/api/v1/classes/{classId}/curriculum/activities/{activityId}/files/{assetId}/download',
        {
          headers,
          params: { path: { classId, activityId, assetId } },
        },
      ),
    );
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }

  if (!activities.length) {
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
        <WorkspacePanel
          title="Curriculum outline"
          description="Activities are shown in pinned lesson and activity order."
        >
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
                  onClick={() => setSelectedId(activity.activityId)}
                >
                  <span>
                    {activity.unitTitle} / {activity.lessonTitle}
                    <br />
                    <strong>{activity.title}</strong>
                  </span>
                </Button>
              </li>
            ))}
          </ol>
        </WorkspacePanel>
        {selected ? (
          <StudyControls
            key={enrollmentId}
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
            <WorkspacePanel
              title={selected.title}
              description={`${selected.kind} activity`}
            >
              <RecordFacts
                columns={1}
                items={[
                  { label: 'Lesson', value: selected.lessonTitle },
                  { label: 'Unit', value: selected.unitTitle },
                  {
                    label: 'Completion',
                    value: selected.completedAt
                      ? `Completed ${dateTime(selected.completedAt)}`
                      : 'Incomplete',
                  },
                ]}
              />
              <pre className="prompt-block">
                {promptOf(selected.configuration)}
              </pre>
              {selected.assetIds.length ? (
                <div className="action-row">
                  {selected.assetIds.map((assetId) => (
                    <Button
                      key={assetId}
                      type="button"
                      variant="outline"
                      onClick={() =>
                        void openResource(selected.activityId, assetId)
                      }
                    >
                      Open authorized resource
                    </Button>
                  ))}
                </div>
              ) : (
                <p>No authorized resource is attached.</p>
              )}
            </WorkspacePanel>
            <LessonNotes
              key={`${selected.lessonId}:${enrollmentId}`}
              classId={classId}
              enrollmentId={enrollmentId}
              lessonId={selected.lessonId}
            />
          </>
        ) : null}
        <WorkspacePanel
          title="Course attempts"
          description="A repeat is a distinct server-authorized attempt, never a duplicate enrollment."
        >
          <Button
            type="button"
            variant="secondary"
            onClick={() => void startAttempt()}
            loading={attemptPending}
          >
            Start course attempt
          </Button>
          {attemptNotice ? (
            <WorkspaceNotice tone="success">{attemptNotice}</WorkspaceNotice>
          ) : null}
          {attemptError ? (
            <WorkspaceNotice tone="danger">{attemptError}</WorkspaceNotice>
          ) : null}
        </WorkspacePanel>
      </aside>
    </div>
  );
}
