import { Button, Notice, RecordFacts, Typography } from '@becomuna/brentwood';
import { AssessmentScoringPage as AssessmentScoringView } from '@becomuna/brentwood/pages';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AssessmentResultGovernance } from '../components/assessment-result-governance.js';
import { iterateCollection } from '@becomuna/sdk';
import {
  attemptLabel,
  isChangedSince,
  resultStepLabels,
  stepsToFinish,
} from '../lib/assessment-governance.js';
import { classResultsKey } from '../lib/class-grade-queries.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { recordPath } from '../lib/record-routes.js';
import {
  answerText,
  assessmentQuestion,
  scoringKeyFacts,
  pointsText,
} from '../lib/assessment-question.js';
import { requestId, unwrap } from '../lib/api.js';
import {
  invalidateSdkQuery,
  refreshSdkResources,
  useSdkQuery,
} from '../lib/query.js';
import { workItemsResource } from '../lib/work-items-resource.js';
import { recordWindow } from '../lib/window-state.js';

/** Shown only while there are some, so that the answers come first. */
const resultsToFinish = [...stepsToFinish];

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
  const [selected, setSelected] = useState('');
  const [scores, setScores] = useState<Record<string, ScoreDraft>>({});
  const [pendingAttempt, setPendingAttempt] = useState<string>();
  const [scoringKeys, setScoringKeys] = useState(false);
  const [keyNotice, setKeyNotice] = useState<string>();
  const [result, setResult] = useState<string>();
  const [error, setError] = useState<string>();
  const responses = useSdkQuery(
    `${scopeKey}:assessment-scoring:${scoringAssignmentId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
              {
                headers,
                signal,
                params: {
                  path: { scoringAssignmentId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 40, signal },
      ),
  );
  // One attempt after the other, each in the order of its questions.
  const items = [...(responses.data?.items ?? [])].sort(
    (a, b) =>
      a.attemptId.localeCompare(b.attemptId) || a.itemPosition - b.itemPosition,
  );
  const firstOpen = items.find((item) => item.points === null) ?? items[0];
  // Each attempt with its answers, and the newest result they were read with.
  const attempts = Array.from(
    new Map(items.map((item) => [item.attemptId, item.attemptResult])),
    ([id, final]) => ({
      id,
      final,
      scored: items.every(
        (item) => item.attemptId !== id || item.points !== null,
      ),
    }),
  );
  const returned = attempts.filter(({ final }) => final?.step === 'returned');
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
    setResult(undefined);
    try {
      const next = unwrap(
        await client.POST('/api/v1/assessment-attempts/{attemptId}/results', {
          headers,
          params: { path: { attemptId } },
          body: {
            // The result this page shows, so that a newer one is never missed.
            expectedRevision:
              attempts.find(({ id }) => id === attemptId)?.final?.revision ?? 0,
            idempotencyKey: requestId(),
          },
        }),
      );
      setResult(
        `${attemptLabel(attemptId)} is final: ${pointsText(next.points)} of ${pointsText(next.maxPoints)}.`,
      );
      void refreshSdkResources(workItemsResource);
      await Promise.allSettled([
        responses.refetch(),
        invalidateSdkQuery(classResultsKey(scopeKey, classId)),
      ]);
    } catch (cause) {
      if (isChangedSince(cause))
        await Promise.allSettled([
          responses.refetch(),
          invalidateSdkQuery(classResultsKey(scopeKey, classId)),
        ]);
      setError(
        isChangedSince(cause)
          ? 'Someone else changed this result, so nothing was saved. The page now shows the newest scores. Check them, then make the result final.'
          : cause instanceof Error
            ? cause.message
            : 'The result could not be made final.',
      );
    } finally {
      setPendingAttempt(undefined);
    }
  }

  return (
    <AssessmentScoringView
      frameId="main-content"
      title="Score answers"
      context="Score every answer of an attempt, then make its result final. A teacher of the class reviews it before the learner sees it."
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
      notice={
        <>
          {returned.map(({ id, final }) => (
            <Notice key={id} tone="attention">
              {attemptLabel(id)} was returned: {final?.returnReason} Correct the
              scores, then make the result final again.
            </Notice>
          ))}
          <Notice tone="info">
            Choice and number answers with a clear key can be scored together.
            Check the rest yourself; a score you gave is never replaced.
          </Notice>
          {keyNotice ? (
            <Notice tone="success" announcement="polite">
              {keyNotice}
            </Notice>
          ) : null}
          {classId ? (
            <AssessmentResultGovernance
              organizationId={organizationId}
              classId={classId}
              steps={resultsToFinish}
            />
          ) : null}
        </>
      }
      state={recordWindow(
        responses,
        () =>
          items.map((item) => {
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
              learner: attemptLabel(item.attemptId),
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
                    Only people who score this can see it. Do not share it with
                    learners.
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
        (data) =>
          data.complete
            ? undefined
            : 'There are more answers than are shown here.',
      )}
      onRetry={() => void responses.refetch()}
      selected={selected || firstOpen?.responseId || ''}
      onSelect={setSelected}
      onPointsChange={(responseId, points) =>
        updateScore(responseId, { points, error: undefined })
      }
      onRecordScore={(responseId) => void score(responseId)}
      attempts={attempts.map(({ id, final, scored }) => ({
        id,
        label: `${attemptLabel(id)}${
          final
            ? ` · ${resultStepLabels[final.step]}, ${pointsText(final.points)} of ${pointsText(final.maxPoints)}${final.scoresChanged ? ' · Scores changed since' : ''}`
            : scored
              ? ' · Ready to make final'
              : ' · Answers left to score'
        }`,
        // Final once, and again only after a return or a changed score.
        finalizeAllowed:
          scored &&
          (!final || final.step === 'returned' || final.scoresChanged),
        pending: pendingAttempt === id,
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
