import {
  ActionDialog,
  Button,
  ContentTabs,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
  StatusBadge,
  FileSelectionField,
  Input,
  Textarea,
  Field,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useEffect, useMemo, useState } from 'react';
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { apiHeaders, createApi, requestId, unwrap } from '../lib/api.js';
import { ReportingLinks } from '../components/reporting-links.js';
import { StudyGroupsPanel } from '../components/study-groups-panel.js';
import { InternalMessagesPanel } from '../components/internal-messages-panel.js';
import { useApiContext } from '../lib/api-context.js';
import {
  listPrivateNotes,
  loadClassWorkspace,
  loadRegistration,
  type Assignment,
  type CurriculumActivity,
  type ScheduleSession,
  type Submission,
} from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import {
  nextIncompleteActivity,
  releasedGradeValue,
} from '../lib/learner-rules.js';
import { useSession } from '../lib/session.js';
import { MeetingLaunchButton } from '../components/meeting-launch-button.js';

type AssessmentItem =
  paths['/api/v1/assessment-attempts/{attemptId}/items']['get']['responses'][200]['content']['application/json']['items'][number];

type Client = ReturnType<typeof createApi>;
type Headers = ReturnType<typeof apiHeaders>;

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function dateTime(value: string | null): string {
  if (!value) return 'Not scheduled';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function promptOf(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return 'This prompt could not be displayed.';
  }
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
  const [error, setError] = useState<string>();

  async function startStudy() {
    setPending('start');
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
          {
            headers,
            params: { path: { enrollmentId } },
            body: {
              clientId: crypto.randomUUID(),
              idempotencyKey: requestId(),
            },
          },
        ),
      );
      setStudyId(result.studyId);
      setNotice(`Study session ${result.studyId} started.`);
    } catch (cause) {
      setError(messageOf(cause, 'The study session could not be started.'));
    } finally {
      setPending(undefined);
    }
  }

  async function completeActivity() {
    if (!studyId) return;
    setPending('complete');
    setError(undefined);
    try {
      unwrap(
        await client.POST('/api/v1/study-sessions/{studyId}/activities', {
          headers,
          params: { path: { studyId } },
          body: {
            activityId: activity.activityId,
            eventKey: requestId(),
            kind: 'completed',
            occurredAt: new Date().toISOString(),
            payload: { source: 'becomuna-web', explicit: true },
          },
        }),
      );
      const completion = unwrap(
        await client.POST(
          '/api/v1/study-sessions/{studyId}/activities/{activityId}/completion',
          {
            headers,
            params: { path: { studyId, activityId: activity.activityId } },
            body: { idempotencyKey: requestId() },
          },
        ),
      );
      setNotice(
        `Completion ${completion.completionId} was recorded by the server.`,
      );
      await onComplete();
    } catch (cause) {
      setError(messageOf(cause, 'The activity could not be completed.'));
    } finally {
      setPending(undefined);
    }
  }

  async function endStudy() {
    if (!studyId) return;
    setPending('end');
    setError(undefined);
    try {
      unwrap(
        await client.POST('/api/v1/study-sessions/{studyId}/end', {
          headers,
          params: { path: { studyId } },
        }),
      );
      setStudyId(undefined);
      setNotice(
        'The study session ended. No time was inferred in the browser.',
      );
      await onComplete();
    } catch (cause) {
      setError(messageOf(cause, 'The study session could not be ended.'));
    } finally {
      setPending(undefined);
    }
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
          disabled={Boolean(studyId)}
        >
          Start study
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void completeActivity()}
          loading={pending === 'complete'}
          disabled={!studyId || Boolean(activity.completedAt)}
        >
          Mark activity complete
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void endStudy()}
          loading={pending === 'end'}
          disabled={!studyId}
        >
          End study
        </Button>
      </div>
      {notice ? (
        <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
      ) : null}
      {error ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          {error}
        </WorkspaceNotice>
      ) : null}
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
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const notes = useSdkQuery(
    `${scopeKey}:lesson-notes:${classId}:${lessonId}`,
    (signal) =>
      listPrivateNotes({ api: context, client }, classId, lessonId, signal),
  );
  const [draft, setDraft] = useState('');
  const [initialized, setInitialized] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!initialized && notes.data) {
      setDraft(notes.data[0]?.body || '');
      setInitialized(true);
    }
  }, [initialized, notes.data]);

  async function save() {
    setPending(true);
    setError(undefined);
    try {
      const result = unwrap(
        await client.PUT(
          '/api/v1/class-enrollments/{enrollmentId}/lessons/{lessonId}/note',
          {
            headers,
            params: { path: { enrollmentId, lessonId } },
            body: {
              expectedRevision: notes.data?.[0]?.revision || 0,
              body: draft,
              idempotencyKey: requestId(),
            },
          },
        ),
      );
      setDraft(result.body);
      setNotice(`Private note revision ${result.revision} saved.`);
      await notes.refetch();
    } catch (cause) {
      setError(
        messageOf(
          cause,
          'The private note could not be saved. Your draft is retained.',
        ),
      );
    } finally {
      setPending(false);
    }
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
              onChange={(event) => setDraft(event.target.value)}
            />
          </Field>
          <div>
            <Button type="button" onClick={() => void save()} loading={pending}>
              Save private note
            </Button>
          </div>
          {notice ? (
            <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
          ) : null}
          {error ? (
            <WorkspaceNotice tone="danger" announcement="assertive">
              {error}
            </WorkspaceNotice>
          ) : null}
        </div>
      </QueryState>
    </WorkspacePanel>
  );
}

function CurriculumPanel({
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
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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

function AssignmentFiles({
  classId,
  assignmentId,
}: {
  classId: string;
  assignmentId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const files = useSdkQuery(
    `${scopeKey}:assignment-files:${classId}:${assignmentId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
          {
            headers,
            signal,
            params: { path: { classId, assignmentId } },
          },
        ),
      ),
  );
  async function download(assetId: string) {
    const result = unwrap(
      await client.POST(
        '/api/v1/classes/{classId}/assignments/{assignmentId}/files/{assetId}/download',
        {
          headers,
          params: { path: { classId, assignmentId, assetId } },
        },
      ),
    );
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }
  return (
    <QueryState
      loading={files.loading ? 'Loading assignment resources.' : undefined}
      error={files.error instanceof Error ? files.error.message : undefined}
      onRetry={() => void files.refetch()}
    >
      <div className="inline-actions">
        {files.data?.items.map((file) => (
          <Button
            key={file.assetId}
            type="button"
            variant="outline"
            onClick={() => void download(file.assetId)}
          >
            Open resource ({file.contentType})
          </Button>
        ))}
        {!files.data?.items.length ? (
          <span>No authorized assignment files.</span>
        ) : null}
      </div>
    </QueryState>
  );
}

async function uploadAttachment(
  client: Client,
  headers: Headers,
  operationId: string,
  assignmentRevisionId: string,
  file: File,
): Promise<string> {
  const digest = Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', await file.arrayBuffer()),
    ),
  )
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
  const begin = unwrap(
    await client.POST('/api/v1/files/uploads/batch', {
      headers,
      body: {
        operationId,
        files: [
          {
            contentType: file.type || 'application/octet-stream',
            size: file.size,
            sha256: digest,
            idempotencyKey: requestId(),
            assignmentRevisionId,
          },
        ],
      },
    }),
  );
  const upload = begin.items[0];
  if (!upload?.upload)
    throw new Error('No authorized upload target was returned.');
  const response = await fetch(upload.upload.url, {
    method: 'PUT',
    headers: upload.upload.headers,
    body: file,
  });
  if (!response.ok) throw new Error('The file upload was not accepted.');
  unwrap(
    await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
      {
        headers,
        params: { path: { operationId, uploadId: upload.uploadId } },
      },
    ),
  );
  return upload.uploadId;
}

function AssignmentSubmission({
  classId,
  assignment,
  submissions,
  refresh,
}: {
  classId: string;
  assignment: Assignment;
  submissions: Submission[];
  refresh: () => Promise<void>;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [response, setResponse] = useState('');
  const [file, setFile] = useState<File>();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const own = submissions.filter(
    (item) => item.assignmentId === assignment.assignmentId,
  );

  async function submit() {
    setPending(true);
    setError(undefined);
    try {
      const uploadIds = file
        ? [
            await uploadAttachment(
              client,
              headers,
              context.operationId,
              assignment.revisionId,
              file,
            ),
          ]
        : [];
      const result = unwrap(
        await client.POST('/api/v1/assignments/{assignmentId}/submissions', {
          headers,
          params: { path: { assignmentId: assignment.assignmentId } },
          body: {
            response: { text: response },
            ...(uploadIds.length ? { uploadIds } : {}),
            idempotencyKey: requestId(),
          },
        }),
      );
      setResponse('');
      setFile(undefined);
      setNotice(`Submission ${result.submissionId} is ${result.state}.`);
      await refresh();
    } catch (cause) {
      setError(
        messageOf(
          cause,
          'The submission could not be created. Your draft is retained.',
        ),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <WorkspacePanel
      title={assignment.title}
      description={
        assignment.dueAt ? `Due ${dateTime(assignment.dueAt)}` : 'No due date'
      }
    >
      <p>{assignment.instructions}</p>
      <AssignmentFiles
        classId={classId}
        assignmentId={assignment.assignmentId}
      />
      {own.length ? (
        <div className="page-stack">
          {own.map((item) => (
            <p key={item.id}>
              Submission <code>{item.id}</code>:{' '}
              <StatusBadge>{item.state}</StatusBadge>
              {item.releasedAt ? `, released ${dateTime(item.releasedAt)}` : ''}
            </p>
          ))}
        </div>
      ) : (
        <p>No owned submission is currently returned.</p>
      )}
      {!context.operationId ? (
        <WorkspaceNotice tone="attention">
          A file attachment requires a selected operation. Text-only submission
          remains available through the server.
        </WorkspaceNotice>
      ) : null}
      <div className="form-stack">
        <Field label="Submission response">
          <Textarea
            value={response}
            onChange={(event) => setResponse(event.target.value)}
          />
        </Field>
        <FileSelectionField
          label="Attachment"
          file={file ?? null}
          onChange={(selected) => setFile(selected ?? undefined)}
          disabled={!context.operationId}
        />
        <div>
          <Button
            type="button"
            onClick={() => void submit()}
            loading={pending}
            disabled={!response.trim() && !file}
          >
            Submit assignment
          </Button>
        </div>
        {notice ? (
          <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
        ) : null}
        {error ? (
          <WorkspaceNotice tone="danger" announcement="assertive">
            {error}
          </WorkspaceNotice>
        ) : null}
      </div>
    </WorkspacePanel>
  );
}

function AssignmentsPanel({ classId }: { classId: string }) {
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const data = useSdkQuery(
    `${scopeKey}:assignments:${classId}`,
    async (signal) => {
      const [assignments, submissions] = await Promise.all([
        client.GET('/api/v1/classes/{classId}/assignments', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 100 } },
        }),
        client.GET('/api/v1/classes/{classId}/submissions', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 100 } },
        }),
      ]);
      return {
        assignments: unwrap(assignments).items,
        submissions: unwrap(submissions).items.filter(
          (item) =>
            item.learnerPersonId === session?.context.representedPersonId,
        ),
      };
    },
  );
  return (
    <QueryState
      loading={
        data.loading ? 'Loading assignments and your submissions.' : undefined
      }
      error={data.error instanceof Error ? data.error.message : undefined}
      onRetry={() => void data.refetch()}
      isEmpty={!data.loading && data.data?.assignments.length === 0}
      empty={<EmptyState title="No assignments published" />}
    >
      <div className="page-stack">
        {data.data?.assignments.map((assignment) => (
          <AssignmentSubmission
            key={assignment.assignmentId}
            classId={classId}
            assignment={assignment}
            submissions={data.data?.submissions || []}
            refresh={data.refetch}
          />
        ))}
      </div>
    </QueryState>
  );
}

function AssessmentPanel({ enrollmentId }: { enrollmentId: string }) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [administrationId, setAdministrationId] = useState('');
  const [attemptId, setAttemptId] = useState('');
  const [items, setItems] = useState<AssessmentItem[]>([]);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [submitOpen, setSubmitOpen] = useState(false);

  async function start() {
    setPending('start');
    setError(undefined);
    try {
      const attempt = unwrap(
        await client.POST(
          '/api/v1/assessment-administrations/{administrationId}/attempts',
          {
            headers,
            params: { path: { administrationId } },
            body: { enrollmentId, idempotencyKey: requestId() },
          },
        ),
      );
      const next = unwrap(
        await client.GET('/api/v1/assessment-attempts/{attemptId}/items', {
          headers,
          params: {
            path: { attemptId: attempt.attemptId },
            query: { limit: 100 },
          },
        }),
      );
      setAttemptId(attempt.attemptId);
      setItems(next.items);
      setResponses(
        Object.fromEntries(
          next.items.map((item) => [
            item.itemId,
            item.response == null ? '' : promptOf(item.response),
          ]),
        ),
      );
      setNotice(`Assessment attempt ${attempt.attemptId} started.`);
    } catch (cause) {
      setError(messageOf(cause, 'The assessment could not be started.'));
    } finally {
      setPending(undefined);
    }
  }

  async function save(item: AssessmentItem) {
    setPending(item.itemId);
    setError(undefined);
    try {
      const raw = responses[item.itemId] || '';
      let response: Record<string, unknown>;
      try {
        response = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        response = { value: raw };
      }
      unwrap(
        await client.POST(
          '/api/v1/assessment-attempts/{attemptId}/items/{itemId}/responses',
          {
            headers,
            params: { path: { attemptId, itemId: item.itemId } },
            body: {
              expectedRevision: item.responseRevision,
              response,
              idempotencyKey: requestId(),
            },
          },
        ),
      );
      setItems((current) =>
        current.map((candidate) =>
          candidate.itemId === item.itemId
            ? {
                ...candidate,
                responseRevision: candidate.responseRevision + 1,
                response,
              }
            : candidate,
        ),
      );
      setNotice(`Response saved for item ${item.position}.`);
    } catch (cause) {
      setError(
        messageOf(cause, 'The response was not saved. Your draft is retained.'),
      );
    } finally {
      setPending(undefined);
    }
  }

  async function submit() {
    setPending('submit');
    setError(undefined);
    try {
      unwrap(
        await client.POST('/api/v1/assessment-attempts/{attemptId}/submit', {
          headers,
          params: { path: { attemptId } },
        }),
      );
      setSubmitOpen(false);
      setNotice(
        'The assessment was submitted. A score is not inferred from the submission receipt.',
      );
    } catch (cause) {
      setError(messageOf(cause, 'The assessment could not be submitted.'));
    } finally {
      setPending(undefined);
    }
  }

  return (
    <WorkspacePanel
      title="Assessment"
      description="Open an exact authorized administration. Learner discovery of administrations is not exposed by the accepted contract."
    >
      <WorkspaceNotice tone="attention">
        No assessment administration list or result projection is available to
        this learner client. Use only an administration identifier delivered by
        an accepted authorized route; unsupported practice, accommodation,
        retry, and replay policy remains an owner handoff.
      </WorkspaceNotice>
      {!attemptId ? (
        <div className="form-stack">
          <Field label="Authorized administration ID">
            <Input
              value={administrationId}
              onChange={(event) => setAdministrationId(event.target.value)}
            />
          </Field>
          <div>
            <Button
              type="button"
              onClick={() => void start()}
              loading={pending === 'start'}
              disabled={!administrationId}
            >
              Start assessment
            </Button>
          </div>
        </div>
      ) : (
        <div className="page-stack">
          {items.map((item) => (
            <article className="activity-item" key={item.itemId}>
              <h3>Item {item.position}</h3>
              <pre className="prompt-block">{promptOf(item.prompt)}</pre>
              <Field label="Response">
                <Textarea
                  value={responses[item.itemId] || ''}
                  onChange={(event) =>
                    setResponses((current) => ({
                      ...current,
                      [item.itemId]: event.target.value,
                    }))
                  }
                />
              </Field>
              <div className="action-row">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void save(item)}
                  loading={pending === item.itemId}
                >
                  Save response
                </Button>
              </div>
            </article>
          ))}
          <Button
            type="button"
            onClick={() => setSubmitOpen(true)}
            disabled={!items.length}
          >
            Submit assessment
          </Button>
        </div>
      )}
      {notice ? (
        <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
      ) : null}
      {error ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          {error}
        </WorkspaceNotice>
      ) : null}
      <ActionDialog
        open={submitOpen}
        title="Submit assessment?"
        description="Submission is final only as defined by the server's current administration policy. A receipt does not imply a score or release."
        confirmLabel="Submit assessment"
        pending={pending === 'submit'}
        pendingLabel="Submitting"
        onConfirm={() => void submit()}
        onClose={() => setSubmitOpen(false)}
      />
    </WorkspacePanel>
  );
}

export function GradesPanel({ classId }: { classId: string }) {
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const grades = useSdkQuery(
    `${scopeKey}:gradebook:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
          {
            headers,
            signal,
            params: {
              path: {
                learnerId: session?.context.representedPersonId || '',
                classId,
              },
              query: { limit: 100 },
            },
          },
        ),
      ),
  );
  return (
    <QueryState
      loading={grades.loading ? 'Loading released gradebook items.' : undefined}
      error={grades.error instanceof Error ? grades.error.message : undefined}
      onRetry={() => void grades.refetch()}
      isEmpty={!grades.loading && grades.data?.items.length === 0}
      empty={
        <EmptyState
          title="No released gradebook items"
          description="Draft results and withheld grades are not exposed here."
        />
      }
    >
      <div className="page-stack">
        {grades.data?.items.map((item) => (
          <WorkspacePanel
            key={item.id}
            title={item.title}
            description={
              item.releasedAt
                ? `Released ${dateTime(item.releasedAt)}`
                : 'Release timestamp unavailable'
            }
          >
            <RecordFacts
              columns={3}
              items={[
                { label: 'Points', value: releasedGradeValue(item.points) },
                { label: 'Maximum', value: item.maxPoints || 'Not specified' },
                { label: 'Feedback', value: item.feedback || 'None' },
              ]}
            />
          </WorkspacePanel>
        ))}
      </div>
    </QueryState>
  );
}

function SchedulePanel({ sessions }: { sessions: ScheduleSession[] }) {
  if (!sessions.length)
    return (
      <EmptyState
        title="No scheduled sessions"
        description="Self-paced and independent learning can exist without scheduled sessions."
      />
    );
  return (
    <div className="page-stack">
      {sessions.map((session) => (
        <WorkspacePanel
          key={session.id}
          title={session.title || 'Class session'}
          description={`${session.deliveryMode} · ${session.state}`}
        >
          <RecordFacts
            columns={2}
            items={[
              { label: 'Scheduled start', value: dateTime(session.startsAt) },
              { label: 'Scheduled end', value: dateTime(session.endsAt) },
              { label: 'Actual start', value: dateTime(session.actualStart) },
              { label: 'Actual end', value: dateTime(session.actualEnd) },
            ]}
          />
          <MeetingLaunchButton
            occurrenceId={session.id}
            schedule={session}
            audience="learner"
          />
        </WorkspacePanel>
      ))}
    </div>
  );
}

function TracksPanel({
  classId,
  enrollmentId,
}: {
  classId: string;
  enrollmentId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const tracks = useSdkQuery(`${scopeKey}:tracks:${classId}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/classes/{classId}/instructional-tracks', {
        headers,
        signal,
        params: { path: { classId } },
      }),
    ),
  );
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  async function choose(trackAdoptionId: string) {
    setPending(trackAdoptionId);
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/track-selections',
          {
            headers,
            params: { path: { classEnrollmentId: enrollmentId } },
            body: { trackAdoptionId, idempotencyKey: requestId() },
          },
        ),
      );
      setNotice(`Track selection ${result.selectionId} was recorded.`);
    } catch (cause) {
      setError(messageOf(cause, 'The track could not be selected.'));
    } finally {
      setPending(undefined);
    }
  }
  return (
    <QueryState
      loading={tracks.loading ? 'Loading instructional tracks.' : undefined}
      error={tracks.error instanceof Error ? tracks.error.message : undefined}
      onRetry={() => void tracks.refetch()}
      isEmpty={!tracks.loading && tracks.data?.items.length === 0}
      empty={<EmptyState title="No instructional tracks" />}
    >
      <div className="class-grid">
        {tracks.data?.items.map((track) => (
          <article className="class-card" key={track.trackAdoptionId}>
            <h2>{track.title}</h2>
            <p>
              Choice: {track.learnerChoiceEnabled ? 'available' : 'assigned'};
              switching: {track.switchingEnabled ? 'enabled' : 'locked'}
            </p>
            <Button
              type="button"
              disabled={!track.learnerChoiceEnabled}
              loading={pending === track.trackAdoptionId}
              onClick={() => void choose(track.trackAdoptionId)}
            >
              Choose track
            </Button>
          </article>
        ))}
      </div>
      {notice ? (
        <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
      ) : null}
      {error ? <WorkspaceNotice tone="danger">{error}</WorkspaceNotice> : null}
    </QueryState>
  );
}

function EnrollmentAccessPanel({ enrollmentId }: { enrollmentId: string }) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function withdraw() {
    setPending(true);
    setError(undefined);
    try {
      unwrap(
        await client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/withdrawal',
          {
            headers,
            params: { path: { classEnrollmentId: enrollmentId } },
          },
        ),
      );
      setOpen(false);
      await navigate('/learning', { replace: true });
    } catch (cause) {
      setError(
        messageOf(cause, 'The Class enrollment could not be withdrawn.'),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <WorkspacePanel
      title="Enrollment access"
      description="Withdrawal is persisted by the enrollment command. Authorized historical records remain separate."
    >
      <Button type="button" variant="destructive" onClick={() => setOpen(true)}>
        Withdraw from Class
      </Button>
      {error ? <WorkspaceNotice tone="danger">{error}</WorkspaceNotice> : null}
      <ActionDialog
        open={open}
        title="Withdraw from this Class?"
        description="Current restricted access will be rechecked by the API. Authorized historical records are not deleted."
        confirmLabel="Withdraw"
        destructive
        pending={pending}
        pendingLabel="Withdrawing"
        onConfirm={() => void withdraw()}
        onClose={() => setOpen(false)}
      />
    </WorkspacePanel>
  );
}

export function ClassWorkspacePage() {
  const { classId = '' } = useParams();
  const { context } = useApiContext();
  const { session, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [searchParams, setSearchParams] = useSearchParams();
  function setTab(view: string) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (view === 'overview') next.delete('view');
      else next.set('view', view);
      return next;
    });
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
              <WorkspaceNotice tone="info">
                This native Class uses one learning model for credit and
                noncredit participation. Official credit and credential issuance
                are separate business records.
              </WorkspaceNotice>
              <RecordFacts
                columns={3}
                items={[
                  {
                    label: 'Curriculum',
                    value:
                      workspace.data.curriculum.courseTitle || 'Not adopted',
                  },
                  {
                    label: 'Pinned',
                    value: workspace.data.curriculum.pinned ? 'Yes' : 'No',
                  },
                  {
                    label: 'Withdrawn',
                    value: workspace.data.curriculum.withdrawn ? 'Yes' : 'No',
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
              <WorkspacePanel
                title="Resume"
                description={
                  nextActivity
                    ? 'The next curriculum activity with no authoritative completion evidence.'
                    : 'All returned activities have completion evidence.'
                }
              >
                <p>
                  {nextActivity
                    ? `${nextActivity.unitTitle} / ${nextActivity.lessonTitle}: ${nextActivity.title}`
                    : 'No incomplete activity is currently returned.'}
                </p>
                {nextActivity ? (
                  <Button type="button" onClick={() => setTab('curriculum')}>
                    Open next activity
                  </Button>
                ) : null}
              </WorkspacePanel>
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
              activities={workspace.data.activities}
              reload={workspace.refetch}
            />
          ),
        },
        {
          id: 'assignments',
          label: 'Assignments',
          content: <AssignmentsPanel classId={classId} />,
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
          content: <SchedulePanel sessions={workspace.data.schedule} />,
        },
        {
          id: 'messages',
          label: 'Messages',
          content: (
            <InternalMessagesPanel
              key={`${scopeKey}:${classId}`}
              classId={classId}
            />
          ),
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

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Native Class"
        title={workspace.data?.registration.title || 'Class workspace'}
        subtitle="Details, pinned curriculum, schedule, learner work, and released outcomes in one Class experience."
        actions={
          <Button asChild variant="secondary">
            <Link to="/learning">Back to My Learning</Link>
          </Button>
        }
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
            onChange={setTab}
            label="Class workspace views"
          />
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
