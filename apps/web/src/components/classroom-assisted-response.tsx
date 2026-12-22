import {
  Button,
  Field,
  Select,
  Textarea,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { useId, useMemo, useState } from 'react';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import type { ClassroomState } from '../lib/classroom-state.js';
import { useSession } from '../lib/session.js';

type Participant = {
  id: string;
  givenName: string;
  familyName: string;
};

type Attempt = {
  participantId: string;
  answer: string;
  responseId: string;
  submissionId: string;
};

/** Record a learner's actual answer with explicit staff attribution, not attendance. */
export function ClassroomAssistedResponse({
  activity,
  participants,
  enabled,
  onAccepted,
}: {
  activity: ClassroomState['activities'][number];
  participants: readonly Participant[];
  enabled: boolean;
  /** Rereads the session; its promise rejects when the reread fails. */
  onAccepted: () => void | Promise<void>;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const id = useId();
  const [participantId, setParticipantId] = useState('');
  const [answer, setAnswer] = useState('');
  const [attempt, setAttempt] = useState<Attempt>();
  const [pending, setPending] = useState(false);
  const [receipt, setReceipt] = useState<string>();
  const [error, setError] = useState('');

  const valid =
    participants.some((participant) => participant.id === participantId) &&
    answer.trim().length > 0 &&
    answer.trim().length <= 4000 &&
    (!activity.options.length || activity.options.includes(answer));

  async function submit() {
    if (!enabled || activity.closedAt || !valid || pending || receipt) return;
    const next = attempt ?? {
      participantId,
      answer: answer.trim(),
      responseId: requestId(),
      submissionId: requestId(),
    };
    setAttempt(next);
    setPending(true);
    setError('');
    try {
      unwrap(
        await client.POST('/api/v1/activity-releases/{releaseId}/responses', {
          headers,
          params: { path: { releaseId: activity.id } },
          body: {
            participantId: next.participantId,
            responseId: next.responseId,
            submissionId: next.submissionId,
            response: { answer: next.answer },
            assisted: true,
          },
        }),
      );
      setReceipt(next.responseId);
      await Promise.resolve(onAccepted()).catch(() =>
        setError(
          'Response recorded, but the session could not be reloaded. Refresh the session to see it.',
        ),
      );
    } catch {
      setError(
        'Response not confirmed. Retry the same submission; do not record a different answer until the receipt is reconciled.',
      );
      await Promise.resolve(onAccepted()).catch(() => undefined);
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title="Record an assisted response"
      description="For a learner without a device, record only the answer they actually provide. This is not an attendance or grade decision."
    >
      <p>{activity.title}</p>
      <p>{activity.body}</p>
      {receipt ? (
        <>
          <Notice tone="success">
            Assisted response accepted. Receipt: {receipt}
          </Notice>
          <Button
            type="button"
            variant="secondary"
            disabled={!enabled || Boolean(activity.closedAt)}
            onClick={() => {
              setParticipantId('');
              setAnswer('');
              setAttempt(undefined);
              setReceipt(undefined);
              setError('');
            }}
          >
            Record another learner response
          </Button>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Field label="Learner" required>
            <Select
              id={id + '-learner'}
              value={participantId}
              required
              disabled={!enabled || Boolean(attempt) || pending}
              onChange={(event) => setParticipantId(event.target.value)}
            >
              <option value="">Select a learner</option>
              {participants.map((participant) => (
                <option key={participant.id} value={participant.id}>
                  {participant.givenName} {participant.familyName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Learner's answer" required>
            {activity.options.length ? (
              <Select
                id={id + '-answer'}
                value={answer}
                required
                disabled={!enabled || Boolean(attempt) || pending}
                onChange={(event) => setAnswer(event.target.value)}
              >
                <option value="">Select the learner's answer</option>
                {activity.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            ) : (
              <Textarea
                id={id + '-answer'}
                value={answer}
                required
                maxLength={4000}
                disabled={!enabled || Boolean(attempt) || pending}
                onChange={(event) => setAnswer(event.target.value)}
              />
            )}
          </Field>
          <Button
            type="submit"
            disabled={
              !enabled || !valid || pending || Boolean(activity.closedAt)
            }
            loading={pending}
          >
            {attempt ? 'Retry assisted response' : 'Record assisted response'}
          </Button>
        </form>
      )}
      {error && (
        <Notice tone="danger" announcement="assertive">
          {error}
        </Notice>
      )}
    </Panel>
  );
}
