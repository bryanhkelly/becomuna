import {
  ActionDialog,
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
  Input,
  Field,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';

function jsonOf(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return 'This authorized scoring value could not be displayed.';
  }
}

function ScoringItem({
  scoringAssignmentId,
  responseId,
  responseRevision,
  maxPoints,
  prompt,
  response,
  scoringKey,
}: {
  scoringAssignmentId: string;
  responseId: string;
  responseRevision: number;
  maxPoints: string;
  prompt: unknown;
  response: unknown;
  scoringKey: unknown;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [points, setPoints] = useState('');
  const [pending, setPending] = useState(false);
  const [receipt, setReceipt] = useState<string>();
  const [error, setError] = useState<string>();

  async function score() {
    setPending(true);
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/assessment-responses/{responseId}/scores', {
          headers,
          params: { path: { responseId } },
          body: {
            scoringAssignmentId,
            expectedRevision: 0,
            points: points.trim(),
            idempotencyKey: requestId(),
          },
        }),
      );
      setReceipt(
        `Score ${result.scoreId} recorded for ${result.points} points at revision ${result.revision}.`,
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The response score could not be recorded.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <li className="review-item">
      <StatusBadge>Response revision {responseRevision}</StatusBadge>
      <strong>Maximum {maxPoints} points</strong>
      <div className="prompt-block">
        <b>Prompt</b>
        <pre>{jsonOf(prompt)}</pre>
      </div>
      <div className="prompt-block">
        <b>Learner response</b>
        <pre>{jsonOf(response)}</pre>
      </div>
      <WorkspacePanel
        title="Authorized scoring key"
        description="Visible only in this authenticated scorer assignment. Do not copy it into learner or shared views."
      >
        <pre className="prompt-block">{jsonOf(scoringKey)}</pre>
      </WorkspacePanel>
      <Field label="Awarded points">
        <Input
          inputMode="decimal"
          value={points}
          onChange={(event) => setPoints(event.target.value)}
        />
      </Field>
      <Button
        type="button"
        onClick={() => void score()}
        loading={pending}
        disabled={!points.trim()}
      >
        Record score
      </Button>
      {receipt ? (
        <WorkspaceNotice tone="success">{receipt}</WorkspaceNotice>
      ) : null}
      {error ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          {error}
        </WorkspaceNotice>
      ) : null}
    </li>
  );
}

export function AssessmentScoringPage() {
  const { scoringAssignmentId = '' } = useParams();
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const confirmation = useBrentwoodConfirmation();
  const [pendingAttempt, setPendingAttempt] = useState<string>();
  const [result, setResult] = useState<string>();
  const [error, setError] = useState<string>();
  const responses = useSdkQuery(
    `${scopeKey}:assessment-scoring:${scoringAssignmentId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
          {
            headers,
            signal,
            params: {
              path: { scoringAssignmentId },
              query: { limit: 100 },
            },
          },
        ),
      ),
  );
  const attemptIds = Array.from(
    new Set(responses.data?.items.map((item) => item.attemptId) || []),
  );

  async function finalize(attemptId: string) {
    if (
      !(await confirmation.ask(
        'Finalize this exact assessment attempt result?',
      ))
    )
      return;
    setPendingAttempt(attemptId);
    setError(undefined);
    try {
      const next = unwrap(
        await client.POST('/api/v1/assessment-attempts/{attemptId}/results', {
          headers,
          params: { path: { attemptId } },
          body: { expectedRevision: 0, idempotencyKey: requestId() },
        }),
      );
      setResult(
        `Result ${next.resultId} finalized: ${next.points} / ${next.maxPoints} at revision ${next.revision}.`,
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The assessment result could not be finalized.',
      );
    } finally {
      setPendingAttempt(undefined);
    }
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Assessment scoring"
        title="Authorized scoring assignment"
        subtitle="Score exact response revisions, preserve answer-key secrecy, and finalize only complete accepted attempts."
        actions={
          <Button asChild variant="secondary">
            <Link to="/">Back to workspace</Link>
          </Button>
        }
      />
      <WorkspaceNotice tone="info">
        Scoring-assignment discovery is not available in the accepted SDK. This
        route requires an exact authorized assignment deep link. Independent
        review and gradebook adoption require separately authorized role and
        result projections before those controls are activated.
      </WorkspaceNotice>
      <QueryState
        loading={
          responses.loading ? 'Loading authorized responses.' : undefined
        }
        error={
          responses.error instanceof Error ? responses.error.message : undefined
        }
        onRetry={() => void responses.refetch()}
        isEmpty={!responses.loading && !responses.data?.items.length}
        empty={<EmptyState title="No responses in this scoring assignment" />}
      >
        <div className="page-stack">
          <WorkspacePanel
            title="Score responses"
            description="The expected score revision starts at zero. Stale or duplicate corrections remain server decisions."
          >
            <ul className="workspace-list">
              {responses.data?.items.map((item) => (
                <ScoringItem
                  key={item.responseId}
                  scoringAssignmentId={scoringAssignmentId}
                  responseId={item.responseId}
                  responseRevision={item.responseRevision}
                  maxPoints={item.maxPoints}
                  prompt={item.prompt}
                  response={item.response}
                  scoringKey={item.scoringKey}
                />
              ))}
            </ul>
          </WorkspacePanel>
          <WorkspacePanel
            title="Finalize attempts"
            description="Finalization is explicit and does not independently review or adopt the result into the Class gradebook."
          >
            <div className="action-row">
              {attemptIds.map((attemptId) => (
                <Button
                  type="button"
                  key={attemptId}
                  onClick={() => void finalize(attemptId)}
                  loading={pendingAttempt === attemptId}
                >
                  Finalize {attemptId}
                </Button>
              ))}
            </div>
          </WorkspacePanel>
        </div>
      </QueryState>
      {result ? (
        <WorkspaceNotice tone="success">{result}</WorkspaceNotice>
      ) : null}
      {error ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          {error}
        </WorkspaceNotice>
      ) : null}
      <ActionDialog {...confirmation.dialog} />
    </PageFrame>
  );
}
