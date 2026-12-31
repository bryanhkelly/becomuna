import { gradeNumber } from '../lib/grading.js';
import { RubricScoring, type WorkRubric } from './rubric.js';
import {
  addPoints,
  scoreDrafts,
  scoreProblems,
  scoresBody,
  type ScoreDraft,
} from '../lib/rubrics.js';
import { useItemRubricScores } from '../lib/use-rubrics.js';
import { openInNewTab } from '../lib/open-in-new-tab.js';
import {
  ActionDialog,
  Button,
  Notice,
  Panel,
  RecordFacts,
  Input,
  Textarea,
  Field,
} from '@becomuna/brentwood';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { RecordMessageLink } from './messages/message-record.js';
import { AssignmentFilesEditor } from './assignment-files-editor.js';
import { fileName } from '../lib/file-label.js';
import { ReopenWork } from './reopen-work.js';
import { FeedbackInput } from './saved-comments.js';
import { SubmissionComments } from './submission-comments.js';
import { useState } from 'react';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { requestId, unwrap } from '../lib/api.js';
import {
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { formatDateTime } from '../lib/format.js';
import { useKeepDeviceDraft } from '../lib/device-draft.js';
import { useDeviceDraftKey } from '../lib/device-draft-key.js';
import { readDeviceDraft } from '../lib/device-draft-storage.js';
import { useUnsavedChangesRegistration } from '../lib/unsaved-changes.js';
import { RecoveredDraftNotice } from './recovered-draft-notice.js';
import type { paths } from '@becomuna/sdk';
import { messageOf } from '../lib/error-message.js';
import { gradingProblem } from '../lib/grading-problem.js';
type StaffAssignment =
  paths['/api/v1/classes/{classId}/staff-assignments']['get']['responses'][200]['content']['application/json']['items'][number];

export function AssignmentAuthoringPanel({
  classId,
  reload,
  initialDraft,
  plannedPoints,
  assignments,
  onPublished,
}: {
  classId: string;
  /** The class's saved assignments, which carry the files of this draft. */
  assignments: readonly StaffAssignment[];
  reload: () => Promise<void>;
  initialDraft?: StaffAssignment | undefined;
  /** The points the course plans for this draft. */
  plannedPoints?: string | undefined;
  onPublished: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const draftKey = useDeviceDraftKey('assignment');
  const [started] = useState(() => ({
    title: initialDraft?.title || '',
    instructions: initialDraft?.instructions || '',
    dueAt: initialDraft?.dueAt ? localDateTimeInput(initialDraft.dueAt) : '',
  }));
  const [recovered, setRecovered] = useState(() =>
    readDeviceDraft<typeof started>(
      draftKey(initialDraft?.assignmentId ?? `new.${classId}`),
      JSON.stringify(Object.values(started)),
    ),
  );
  const [title, setTitle] = useState(recovered?.title ?? started.title);
  const [instructions, setInstructions] = useState(
    recovered?.instructions ?? started.instructions,
  );
  const [dueAt, setDueAt] = useState(recovered?.dueAt ?? started.dueAt);
  const [maxPoints, setMaxPoints] = useState(plannedPoints ?? '100');
  const [draft, setDraft] = useState<
    { assignmentId: string; revisionId: string; revision: number } | undefined
  >(initialDraft);
  const savedDraft = assignments.find(
    (item) =>
      item.assignmentId === draft?.assignmentId && item.state === 'draft',
  );
  const [owner] = useState(() => Symbol('assignment-authoring'));
  const [saved, setSaved] = useState(() =>
    JSON.stringify(Object.values(started)),
  );
  const snapshot = JSON.stringify([title, instructions, dueAt]);
  const dirty = saved !== snapshot;
  useUnsavedChangesRegistration(owner, dirty);
  useKeepDeviceDraft(
    owner,
    draftKey(draft?.assignmentId ?? `new.${classId}`),
    saved,
    { title, instructions, dueAt },
    dirty,
  );
  const confirmation = useBrentwoodConfirmation();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();

  async function saveDraft() {
    setPending(true);
    setError(undefined);
    try {
      if (!draft) {
        const result = unwrap(
          await client.POST('/api/v1/classes/{classId}/assignments', {
            headers,
            params: { path: { classId } },
            body: {
              title,
              instructions,
              dueAt: dueAt ? localDateTimeInstant(dueAt) : null,
              idempotencyKey: requestId(),
            },
          }),
        );
        setDraft({
          assignmentId: result.assignmentId,
          revisionId: result.revisionId,
          revision: 1,
        });
        setNotice('Draft assignment created.');
      } else {
        const result = unwrap(
          await client.PATCH('/api/v1/assignments/{assignmentId}', {
            headers,
            params: { path: { assignmentId: draft.assignmentId } },
            body: {
              expectedRevision: draft.revision,
              title,
              instructions,
              dueAt: dueAt ? localDateTimeInstant(dueAt) : null,
            },
          }),
        );
        setDraft({
          assignmentId: result.assignmentId,
          revisionId: result.revisionId,
          revision: result.revision,
        });
        setNotice(`Draft revision ${result.revision} was saved.`);
      }
      setRecovered(undefined);
      setSaved(snapshot);
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The assignment draft could not be saved.');
    } finally {
      setPending(false);
    }
  }

  async function publish() {
    if (
      !draft ||
      dirty ||
      !maxPoints.trim() ||
      !Number.isFinite(Number(maxPoints)) ||
      Number(maxPoints) <= 0
    )
      return;
    if (
      !(await confirmation.ask('Publish this exact draft assignment revision?'))
    )
      return;
    setPending(true);
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/assignments/{assignmentId}/publish', {
          headers,
          params: { path: { assignmentId: draft.assignmentId } },
          body: {
            revisionId: draft.revisionId,
            maxPoints: maxPoints.trim(),
            idempotencyKey: requestId(),
          },
        }),
      );
      setRecovered(undefined);
      setNotice(`Assignment published for ${result.recipientCount} learners.`);
      setDraft(undefined);
      setTitle('');
      setInstructions('');
      setDueAt('');
      setSaved(JSON.stringify(['', '', '']));
      await reload();
      onPublished();
    } catch (cause) {
      setError(messageOf(cause) || 'The assignment could not be published.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title="Draft assignment"
      description="Save assignment details before publishing. Maximum points are set when publishing."
    >
      <div className="form-stack">
        {recovered && dirty ? (
          <RecoveredDraftNotice
            onStartOver={() => {
              setRecovered(undefined);
              setTitle(started.title);
              setInstructions(started.instructions);
              setDueAt(started.dueAt);
            }}
          />
        ) : null}
        <Field label="Title">
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <Field label="Instructions">
          <Textarea
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
        </Field>
        <Field label="Due date and time">
          <Input
            type="datetime-local"
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
          />
        </Field>
        <Field label="Maximum points">
          <Input
            inputMode="decimal"
            value={maxPoints}
            onChange={(event) => setMaxPoints(event.target.value)}
          />
        </Field>
        {savedDraft ? (
          <AssignmentFilesEditor
            key={savedDraft.assignmentId}
            classId={classId}
            assignment={savedDraft}
            reload={reload}
          />
        ) : (
          <p>To give learners files, create the draft first.</p>
        )}
        <div className="action-row">
          <Button
            type="button"
            onClick={() => void saveDraft()}
            loading={pending}
            disabled={!title.trim() || !instructions.trim()}
          >
            {draft ? `Save revision ${draft.revision}` : 'Create draft'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void publish()}
            loading={pending}
            disabled={
              !draft ||
              dirty ||
              !maxPoints.trim() ||
              !Number.isFinite(Number(maxPoints)) ||
              Number(maxPoints) <= 0
            }
          >
            Publish draft
          </Button>
        </div>
        {notice ? <Notice tone="success">{notice}</Notice> : null}
        {error ? (
          <Notice tone="danger" announcement="assertive">
            {error}
          </Notice>
        ) : null}
      </div>
      <ActionDialog {...confirmation.dialog} />
    </Panel>
  );
}

export function SubmissionReviewItem({
  classId,
  assignmentId,
  submissionRevisionId,
  assignmentTitle,
  responseText,
  submittedAt,
  attachments,
  savedFeedback,
  releasableGradeRevisionId,
  submissionId,
  evaluationId,
  latest,
  learnerPersonId,
  rubric,
  learner,
  state,
  points,
  expectedHead,
  revision,
  reload,
  notice,
  onNotice,
}: {
  classId: string;
  assignmentId: string;
  submissionRevisionId: string;
  assignmentTitle: string;
  responseText: string | null;
  submittedAt: string | null;
  attachments: {
    assetId: string;
    contentType: string;
    fileName: string | null;
  }[];
  savedFeedback: string | null;
  releasableGradeRevisionId: string | null;
  submissionId: string;
  evaluationId: string | null;
  /** The learner has sent nothing newer for this assignment. */
  latest: boolean;
  learnerPersonId: string;
  /** The criteria this work is scored on, in place of one number. */
  rubric: WorkRubric | undefined;
  learner: string;
  state: string;
  points: string | null;
  expectedHead: number;
  revision: number;
  reload: () => Promise<void>;
  /** Held by the page: saving a grade rebuilds this item with its new state. */
  notice: string | undefined;
  onNotice: (notice: string) => void;
}) {
  const { client, headers } = useScopedSdk();
  const [typedPoints, setTypedPoints] = useState(points || '');
  const recorded = useItemRubricScores(classId, rubric?.itemId);
  const [typedScores, setTypedScores] = useState<ScoreDraft[]>();
  const scores = rubric
    ? (typedScores ??
      scoreDrafts(
        rubric.criteria,
        recorded.data?.items.find(
          (row) => row.learnerPersonId === learnerPersonId,
        )?.scores,
      ))
    : [];
  const nextPoints = rubric
    ? String(addPoints(scores.map((score) => score.points)))
    : typedPoints;
  const [feedback, setFeedback] = useState(savedFeedback || '');
  const [reason, setReason] = useState('');
  const [owner] = useState(() => Symbol('submission-grade'));
  const [saved, setSaved] = useState(() =>
    JSON.stringify([points || '', savedFeedback || '']),
  );
  const snapshot = JSON.stringify([
    rubric ? (typedScores ?? points ?? '') : typedPoints,
    feedback,
  ]);
  const dirty = snapshot !== saved;
  useUnsavedChangesRegistration(owner, dirty);
  const revisionId = releasableGradeRevisionId;
  const confirmation = useBrentwoodConfirmation();
  const [pending, setPending] = useState<'grade' | 'release'>();
  const [error, setError] = useState<string>();
  const [commenting, setCommenting] = useState(false);

  async function grade() {
    setPending('grade');
    setError(undefined);
    try {
      unwrap(
        await client.POST('/api/v1/submissions/{submissionId}/grades', {
          headers,
          params: { path: { submissionId } },
          body: {
            points: nextPoints.trim(),
            ...(rubric ? { rubricScores: scoresBody(scores) } : {}),
            feedback: feedback.trim(),
            ...(expectedHead ? { reason: reason.trim() } : {}),
            expectedHead,
            idempotencyKey: requestId(),
          },
        }),
      );
      setSaved(snapshot);
      onNotice('Grade saved, ready for release.');
      await Promise.all([reload(), rubric ? recorded.refetch() : undefined]);
    } catch (cause) {
      setError(gradingProblem(cause));
    } finally {
      setPending(undefined);
    }
  }

  async function release() {
    if (!revisionId || dirty) return;
    if (
      !(await confirmation.ask(
        'Release this grade to the learner and their guardians?',
      ))
    ) {
      return;
    }
    setPending('release');
    setError(undefined);
    try {
      unwrap(
        await client.POST('/api/v1/grade-revisions/{revisionId}/release', {
          headers,
          params: { path: { revisionId } },
        }),
      );
      onNotice(`The grade for ${learner} is released.`);
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The grade revision could not be released.');
    } finally {
      setPending(undefined);
    }
  }

  async function download(assetId: string) {
    try {
      await openInNewTab(
        async () =>
          unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/submission-revisions/{revisionId}/files/{assetId}/download',
              {
                headers,
                params: {
                  path: { classId, revisionId: submissionRevisionId, assetId },
                },
              },
            ),
          ).url,
      );
    } catch (cause) {
      setError(messageOf(cause) || 'The attachment could not be opened.');
    }
  }

  return (
    <li className="review-item">
      <strong>
        {learner} · {assignmentTitle}
      </strong>
      <span>
        {state}
        {submittedAt ? ` · ${formatDateTime(submittedAt)}` : ''}
      </span>
      {responseText !== null ? (
        <RecordFacts
          items={[{ label: 'Submitted response', value: responseText }]}
        />
      ) : null}
      {attachments.map((file) => (
        <Button
          key={file.assetId}
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void download(file.assetId)}
        >
          Open {fileName(file, 'attachment')}
        </Button>
      ))}
      {responseText || attachments.length ? (
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-expanded={commenting}
            onClick={() => setCommenting((open) => !open)}
          >
            {commenting ? 'Hide comments' : 'Comment on this work'}
          </Button>
        </div>
      ) : null}
      {commenting ? (
        <SubmissionComments
          classId={classId}
          revisionId={submissionRevisionId}
          responseText={responseText}
          attachments={attachments}
        />
      ) : null}
      <div className="action-row">
        <RecordMessageLink
          record={{ kind: 'assignment', id: assignmentId }}
          personId={learnerPersonId}
          classId={classId}
        >
          Message {learner}
        </RecordMessageLink>
      </div>
      <small>
        Current points {points ? gradeNumber(points) : 'not recorded'} ·
        submission revision {revision}
      </small>
      {rubric && recorded.error ? (
        <Notice tone="attention">
          Scores already given on the criteria could not be loaded. Reload
          before changing this grade.
        </Notice>
      ) : null}
      {rubric ? (
        <RubricScoring
          criteria={rubric.criteria}
          drafts={scores}
          disabled={!recorded.data || Boolean(pending)}
          onChange={setTypedScores}
        />
      ) : null}
      <div className="review-form">
        {rubric ? null : (
          <Field label="Points">
            <Input
              inputMode="decimal"
              value={typedPoints}
              onChange={(event) => setTypedPoints(event.target.value)}
            />
          </Field>
        )}
        <Field label="Feedback">
          <FeedbackInput value={feedback} onChange={setFeedback} />
        </Field>
        {expectedHead ? (
          <Field
            label="Reason for the change"
            description="An earlier grade is on record. Say why it changes."
          >
            <Input
              value={reason}
              maxLength={1000}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        ) : null}
      </div>
      <div className="action-row">
        <Button
          type="button"
          size="sm"
          onClick={() => void grade()}
          loading={pending === 'grade'}
          disabled={
            (rubric &&
              (!recorded.data ||
                Object.keys(scoreProblems(rubric.criteria, scores)).length >
                  0)) ||
            !nextPoints.trim() ||
            !Number.isFinite(Number(nextPoints)) ||
            Number(nextPoints) < 0 ||
            (expectedHead > 0 && !reason.trim()) ||
            Boolean(pending)
          }
        >
          Save grade draft
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void release()}
          loading={pending === 'release'}
          disabled={!revisionId || dirty || Boolean(pending)}
        >
          Release revision
        </Button>
      </div>
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {error ? (
        <Notice tone="danger" announcement="assertive">
          {error}
        </Notice>
      ) : null}
      {evaluationId && latest ? (
        <ReopenWork
          classId={classId}
          evaluationId={evaluationId}
          submissionId={submissionId}
          learner={learner}
          refresh={reload}
        />
      ) : null}
      <ActionDialog {...confirmation.dialog} />
    </li>
  );
}
