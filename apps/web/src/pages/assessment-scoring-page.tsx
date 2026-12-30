import { Button, Notice, RecordFacts, Typography } from '@becomuna/brentwood';
import { AssessmentScoringPage as AssessmentScoringView } from '@becomuna/brentwood/pages';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AssessmentResultGovernance,
  type FinalizedResult,
} from '../components/assessment-result-governance.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { recordPath } from '../lib/record-routes.js';
import {
  answerText,
  assessmentQuestion,
  scoringKeyFacts,
  pointsText,
} from '../lib/assessment-question.js';
import { requestId, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { recordWindow } from '../lib/window-state.js';

type ScoreDraft = {
  points: string;
  pending?: boolean | undefined;
  receipt?: string | undefined;
  error?: string | undefined;
};

export function AssessmentScoringPage() {
  const { scoringAssignmentId = '' } = useParams();
  const { client, headers, scopeKey } = useScopedSdk();
  const organizationId = useDirectoryOrganization();
  const classId = useSearchParams()[0].get('classId') ?? '';
  const [finalized, setFinalized] = useState<FinalizedResult[]>([]);
  const [selected, setSelected] = useState('');
  const [scores, setScores] = useState<Record<string, ScoreDraft>>({});
  const [pendingAttempt, setPendingAttempt] = useState<string>();
  const [scoringKeys, setScoringKeys] = useState(false);
  const [keyNotice, setKeyNotice] = useState<string>();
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
              query: { limit: 99 },
            },
          },
        ),
      ),
  );
  const items = responses.data?.items ?? [];
  const attemptIds = Array.from(new Set(items.map((item) => item.attemptId)));
  const updateScore = (responseId: string, next: Partial<ScoreDraft>) =>
    setScores((current) => ({
      ...current,
      [responseId]: {
        points: '',
        ...current[responseId],
        ...next,
      },
    }));

  async function scoreFromKey() {
    setScoringKeys(true);
    setError(undefined);
    setResult(undefined);
    try {
      const { scored, remaining } = unwrap(
        await client.POST(
          '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/key-scores',
          { headers, params: { path: { scoringAssignmentId } } },
        ),
      );
      setKeyNotice(
        `${scored} ${scored === 1 ? 'answer' : 'answers'} scored from the key. ${
          remaining ? `${remaining} left for you to score.` : 'None left.'
        }`,
      );
      await responses.refetch();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The answers could not be scored from the key.',
      );
    } finally {
      setScoringKeys(false);
    }
  }

  async function score(responseId: string) {
    const current = items.find((item) => item.responseId === responseId);
    const points = scores[responseId]?.points ?? '';
    updateScore(responseId, { pending: true, error: undefined });
    try {
      const recorded = unwrap(
        await client.POST('/api/v1/assessment-responses/{responseId}/scores', {
          headers,
          params: { path: { responseId } },
          body: {
            scoringAssignmentId,
            expectedRevision: current?.scoreRevision ?? 0,
            points: points.trim(),
            idempotencyKey: requestId(),
          },
        }),
      );
      updateScore(responseId, {
        receipt: `${pointsText(recorded.points)} recorded.`,
      });
      await responses.refetch().catch(() => undefined);
    } catch (cause) {
      updateScore(responseId, {
        error:
          cause instanceof Error
            ? cause.message
            : 'The response score could not be recorded.',
      });
    } finally {
      updateScore(responseId, { pending: false });
    }
  }

  async function finalize(attemptId: string) {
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
        `Result ${next.resultId} finalized: ${Number(next.points)} / ${Number(next.maxPoints)} at revision ${next.revision}.`,
      );
      setFinalized((current) => [
        ...current.filter((item) => item.resultId !== next.resultId),
        {
          resultId: next.resultId,
          label: `Attempt ${attemptId}`,
          points: next.points,
          maxPoints: next.maxPoints,
        },
      ]);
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
    <AssessmentScoringView
      frameId="main-content"
      title="Scoring assignment"
      context="Score exact response revisions, preserve answer-key secrecy, and finalize only complete accepted attempts."
      actions={
        <>
          <Button
            type="button"
            onClick={() => void scoreFromKey()}
            loading={scoringKeys}
            disabled={scoringKeys || !items.length}
          >
            Score choice and number answers
          </Button>
          <Button asChild variant="secondary">
            {classId ? (
              <Link
                to={recordPath({
                  kind: 'class',
                  classId,
                  view: { as: 'teaching', tab: 'assessments' },
                })}
              >
                Back to Class assessments
              </Link>
            ) : (
              <Link to="/">Back to workspace</Link>
            )}
          </Button>
        </>
      }
      notices={
        <Notice tone="info">
          Scoring-assignment discovery is not available in the accepted SDK.
          This route requires an exact authorized assignment link, offered from
          the Class Assessments view when a scorer is appointed. Review and
          gradebook adoption of finalized results follow below.
        </Notice>
      }
      notice={
        <>
          <Notice tone="info">
            Choice and number answers with a clear key can be scored together.
            Check the rest yourself; a score you gave is never replaced.
          </Notice>
          {keyNotice ? (
            <Notice tone="success" announcement="polite">
              {keyNotice}
            </Notice>
          ) : null}
          <AssessmentResultGovernance
            results={finalized}
            organizationId={organizationId}
            classId={classId || undefined}
          />
        </>
      }
      state={recordWindow(
        responses,
        (data) =>
          data.items.map((item) => {
            const draft = scores[item.responseId];
            const question = assessmentQuestion({
              id: item.responseId,
              position: item.itemPosition,
              prompt: item.prompt,
            });
            return {
              id: item.responseId,
              label: `Item ${item.itemPosition}`,
              revision: `Response revision ${item.responseRevision}`,
              learner: `Attempt ${item.attemptId}`,
              prompt: (
                <>
                  <p>{question.title}</p>
                  {question.instructions ? (
                    <p>{question.instructions}</p>
                  ) : null}
                  {'options' in question.response ? (
                    <ul>
                      {question.response.options.map((option) => (
                        <li key={option.id}>{option.label}</li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ),
              response: (
                <p className="prompt-block">
                  {answerText(question, item.response)}
                </p>
              ),
              scoringKey: (
                <>
                  <Typography as="p">
                    Visible only in this authenticated scorer assignment. Do not
                    copy it into learner or shared views.
                  </Typography>
                  <RecordFacts
                    columns={1}
                    items={scoringKeyFacts(item.scoringKey)}
                  />
                </>
              ),
              status:
                item.points !== null
                  ? { label: 'Scored', tone: 'success' as const }
                  : { label: 'Not scored', tone: 'neutral' as const },
              maxPoints: Number(item.maxPoints),
              points:
                draft?.points ??
                (item.points === null ? '' : String(Number(item.points))),
              scoreAllowed: true,
              ...(draft?.pending ? { pending: true } : {}),
              ...(draft?.receipt ? { receipt: draft.receipt } : {}),
              ...(draft?.error ? { error: draft.error } : {}),
            };
          }),
        'The responses could not be loaded.',
      )}
      onRetry={() => void responses.refetch()}
      selected={selected || items[0]?.responseId || ''}
      onSelect={setSelected}
      onPointsChange={(responseId, points) =>
        updateScore(responseId, { points, error: undefined })
      }
      onRecordScore={(responseId) => void score(responseId)}
      attempts={attemptIds.map((attemptId) => ({
        id: attemptId,
        label: attemptId,
        finalizeAllowed: true,
        pending: pendingAttempt === attemptId,
      }))}
      confirmFinalize
      onFinalize={(attemptId) => void finalize(attemptId)}
      {...(result
        ? { finalizeCommand: { kind: 'accepted', detail: result } }
        : error
          ? { finalizeCommand: { kind: 'failed', detail: error } }
          : {})}
    />
  );
}
