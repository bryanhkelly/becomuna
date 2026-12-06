import {
  ActionDialog,
  Button,
  WorkspaceNotice,
  WorkspacePanel,
  Input,
  Textarea,
  Field,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { formatPrompt as promptOf } from '../lib/format.js';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSession } from '../lib/session.js';
type AssessmentItem =
  paths['/api/v1/assessment-attempts/{attemptId}/items']['get']['responses'][200]['content']['application/json']['items'][number];
function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function AssessmentPanel({ enrollmentId }: { enrollmentId: string }) {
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
            query: { limit: 99 },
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
