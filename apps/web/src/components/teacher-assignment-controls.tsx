import {
  ActionDialog,
  Button,
  WorkspaceNotice,
  WorkspacePanel,
  Input,
  Textarea,
  Field,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSession } from '../lib/session.js';
function messageOf(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

export function AssignmentAuthoringPanel({
  classId,
  reload,
}: {
  classId: string;
  reload: () => Promise<void>;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [maxPoints, setMaxPoints] = useState('100');
  const [draft, setDraft] = useState<
    { assignmentId: string; revisionId: string; revision: number } | undefined
  >();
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
              dueAt: dueAt ? new Date(dueAt).toISOString() : null,
              idempotencyKey: requestId(),
            },
          }),
        );
        setDraft({
          assignmentId: result.assignmentId,
          revisionId: result.revisionId,
          revision: 1,
        });
        setNotice(`Draft assignment ${result.assignmentId} was created.`);
      } else {
        const result = unwrap(
          await client.PATCH('/api/v1/assignments/{assignmentId}', {
            headers,
            params: { path: { assignmentId: draft.assignmentId } },
            body: {
              expectedRevision: draft.revision,
              title,
              instructions,
              dueAt: dueAt ? new Date(dueAt).toISOString() : null,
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
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The assignment draft could not be saved.');
    } finally {
      setPending(false);
    }
  }

  async function publish() {
    if (!draft || !maxPoints.trim()) return;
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
      setNotice(
        `Assignment published for ${result.recipientCount} authorized recipients.`,
      );
      setDraft(undefined);
      setTitle('');
      setInstructions('');
      setDueAt('');
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The assignment could not be published.');
    } finally {
      setPending(false);
    }
  }

  return (
    <WorkspacePanel
      title="Draft assignment"
      description="Create, revise, and explicitly publish one exact assignment revision. Files remain available only through the canonical upload lifecycle."
    >
      <div className="form-stack">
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
            disabled={!draft || !maxPoints.trim()}
          >
            Publish draft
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
      <ActionDialog {...confirmation.dialog} />
    </WorkspacePanel>
  );
}

export function SubmissionReviewItem({
  submissionId,
  learner,
  state,
  points,
  expectedHead,
  revision,
  reload,
}: {
  submissionId: string;
  learner: string;
  state: string;
  points: string | null;
  expectedHead: number;
  revision: number;
  reload: () => Promise<void>;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [nextPoints, setNextPoints] = useState(points || '');
  const [feedback, setFeedback] = useState('');
  const [revisionId, setRevisionId] = useState<string>();
  const confirmation = useBrentwoodConfirmation();
  const [pending, setPending] = useState<'grade' | 'release'>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();

  async function grade() {
    setPending('grade');
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/submissions/{submissionId}/grades', {
          headers,
          params: { path: { submissionId } },
          body: {
            points: nextPoints.trim(),
            feedback: feedback.trim(),
            expectedHead,
            idempotencyKey: requestId(),
          },
        }),
      );
      setRevisionId(result.revisionId);
      setNotice(`Draft grade revision ${result.revisionId} was finalized.`);
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The submission grade was not recorded.');
    } finally {
      setPending(undefined);
    }
  }

  async function release() {
    if (!revisionId) return;
    if (
      !(await confirmation.ask(
        'Release this exact grade revision to authorized readers?',
      ))
    ) {
      return;
    }
    setPending('release');
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/grade-revisions/{revisionId}/release', {
          headers,
          params: { path: { revisionId } },
        }),
      );
      setNotice(`Grade revision ${result.revisionId} is released.`);
      await reload();
    } catch (cause) {
      setError(messageOf(cause) || 'The grade revision could not be released.');
    } finally {
      setPending(undefined);
    }
  }

  return (
    <li className="review-item">
      <strong>{learner}</strong>
      <span>{state}</span>
      <small>
        Current points {points ?? 'not recorded'} · submission revision{' '}
        {revision}
      </small>
      <div className="review-form">
        <Field label="Points">
          <Input
            inputMode="decimal"
            value={nextPoints}
            onChange={(event) => setNextPoints(event.target.value)}
          />
        </Field>
        <Field label="Feedback">
          <Textarea
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
          />
        </Field>
      </div>
      <div className="action-row">
        <Button
          type="button"
          size="sm"
          onClick={() => void grade()}
          loading={pending === 'grade'}
          disabled={!nextPoints.trim()}
        >
          Save grade draft
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void release()}
          loading={pending === 'release'}
          disabled={!revisionId}
        >
          Release revision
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
      <ActionDialog {...confirmation.dialog} />
    </li>
  );
}
