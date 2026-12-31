import {
  ActionDialog,
  Button,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  QuestionResponseField,
} from '@becomuna/brentwood';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  answerEmpty,
  answerValue,
  assessmentQuestion,
  type AnswerValue,
} from '../lib/assessment-question.js';
import { formatDateTime } from '../lib/format.js';
import { purposeLabels } from '../lib/assessment-labels.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { assessmentResultsKey } from './class-assessment-results.js';
import { CollectionState } from './collection-state.js';
import { requestId, unwrap } from '../lib/api.js';
import { messageOf } from '../lib/error-message.js';

type OpenAssessment =
  paths['/api/v1/classes/{classId}/my-assessments']['get']['responses'][200]['content']['application/json']['items'][number];
type AssessmentItem =
  paths['/api/v1/assessment-attempts/{attemptId}/items']['get']['responses'][200]['content']['application/json']['items'][number];
function questionOf(item: AssessmentItem) {
  return assessmentQuestion({
    id: item.itemId,
    position: item.position,
    prompt: item.prompt,
    maxPoints: item.maxPoints,
  });
}
export function AssessmentPanel({
  classId,
  enrollmentId,
}: {
  classId: string;
  enrollmentId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const open = useSdkQuery(
    `${scopeKey}:class:${classId}:open-assessments`,
    async (signal) => ({
      items: unwrap(
        await client.GET('/api/v1/classes/{classId}/my-assessments', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ).items,
      complete: true,
    }),
  );
  const [searchParams] = useSearchParams();
  // A teacher's learner assessment link names the administration.
  const linked = searchParams.get('administration') ?? '';
  const available = [...(open.data?.items ?? [])].sort(
    (a, b) =>
      Number(b.administrationId === linked) -
      Number(a.administrationId === linked),
  );
  const [attemptId, setAttemptId] = useState('');
  const [items, setItems] = useState<AssessmentItem[]>([]);
  const [responses, setResponses] = useState<Record<string, AnswerValue>>({});
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [submitOpen, setSubmitOpen] = useState(false);

  async function start({
    administrationId,
    accessGrantId,
    attemptId: started,
  }: OpenAssessment) {
    setPending(administrationId);
    setError(undefined);
    try {
      const attempt = started
        ? { attemptId: started }
        : unwrap(
            await client.POST(
              '/api/v1/assessment-administrations/{administrationId}/attempts',
              {
                headers,
                params: { path: { administrationId } },
                body: {
                  enrollmentId,
                  ...(accessGrantId ? { grantId: accessGrantId } : {}),
                  idempotencyKey: requestId(),
                },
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
            answerValue(questionOf(item), item.response),
          ]),
        ),
      );
      setNotice(
        started ? 'Your saved answers are shown below.' : 'Assessment started.',
      );
    } catch (cause) {
      setError(messageOf(cause, 'The assessment could not be started.'));
    } finally {
      setPending(undefined);
    }
  }

  const answerOf = (item: AssessmentItem) =>
    responses[item.itemId] ?? answerValue(questionOf(item), item.response);
  const unsaved = (item: AssessmentItem) =>
    JSON.stringify(answerOf(item)) !==
    JSON.stringify(answerValue(questionOf(item), item.response));

  async function save(item: AssessmentItem): Promise<boolean> {
    setPending(item.itemId);
    setError(undefined);
    try {
      const response = { value: answerOf(item) };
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
      setNotice(`Answer ${item.position} saved.`);
      return true;
    } catch (cause) {
      setError(
        messageOf(
          cause,
          `Answer ${item.position} was not saved. It is still on this page.`,
        ),
      );
      return false;
    } finally {
      setPending(undefined);
    }
  }

  async function submit() {
    // Answers still on the page are part of the work being submitted, and a
    // question left blank is recorded as blank.
    for (const item of items.filter(
      (candidate) => unsaved(candidate) || candidate.responseRevision === 0,
    )) {
      if (!(await save(item))) {
        setSubmitOpen(false);
        return;
      }
    }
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
        'Submitted. If this was a practice quiz with fixed answers, your score is under Results now. Otherwise your teacher releases it once it is scored.',
      );
      setAttemptId('');
      setItems([]);
      setResponses({});
      await Promise.allSettled([
        open.refetch(),
        invalidateSdkQuery(assessmentResultsKey(scopeKey, classId)),
      ]);
    } catch (cause) {
      setError(messageOf(cause, 'The assessment could not be submitted.'));
    } finally {
      setPending(undefined);
    }
  }

  return (
    <Panel
      title="Assessment"
      description="Assessments your teacher has opened for you in this class."
    >
      {!attemptId ? (
        <CollectionState
          query={open}
          itemCount={available.length}
          loadingLabel="Loading assessments."
          emptyLabel="No open assessments"
          emptyDescription="An assessment appears here when your teacher opens it for you."
          incompleteLabel="More assessments may exist."
        >
          {linked &&
          !available.some((item) => item.administrationId === linked) ? (
            <Notice tone="attention">
              The assessment in this link is not open to you.
            </Notice>
          ) : null}
          <RecordList label="Open assessments" presentation="plain">
            {available.map((item) => (
              <RecordRow
                key={item.administrationId}
                title={item.title}
                context={purposeLabels[item.purpose]}
                detail={
                  item.closesAt
                    ? `Closes ${formatDateTime(item.closesAt)}`
                    : 'No closing time'
                }
                actions={
                  <Button
                    type="button"
                    onClick={() => void start(item)}
                    loading={pending === item.administrationId}
                    disabled={Boolean(pending)}
                    aria-label={`${item.attemptId ? 'Continue' : 'Start'} ${item.title}`}
                  >
                    {item.attemptId ? 'Continue' : 'Start'}
                  </Button>
                }
              />
            ))}
          </RecordList>
        </CollectionState>
      ) : (
        <div className="page-stack">
          {items.map((item) => (
            <article className="activity-item" key={item.itemId}>
              <QuestionResponseField
                question={questionOf(item)}
                value={answerOf(item)}
                onValueChange={(value) =>
                  setResponses((current) => ({
                    ...current,
                    [item.itemId]: value as AnswerValue,
                  }))
                }
              />
              <div className="action-row">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void save(item)}
                  loading={pending === item.itemId}
                  disabled={
                    Boolean(pending) ||
                    !unsaved(item) ||
                    (item.responseRevision === 0 && answerEmpty(answerOf(item)))
                  }
                  aria-label={`Save answer ${item.position}`}
                >
                  Save answer
                </Button>
              </div>
            </article>
          ))}
          <div className="action-row">
            <Button
              type="button"
              onClick={() => setSubmitOpen(true)}
              disabled={!items.length || Boolean(pending)}
            >
              Submit assessment
            </Button>
          </div>
        </div>
      )}
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {error ? (
        <Notice tone="danger" announcement="assertive">
          {error}
        </Notice>
      ) : null}
      <ActionDialog
        open={submitOpen}
        title="Submit assessment?"
        description={
          items.some((item) => answerEmpty(answerOf(item)))
            ? 'Some questions have no answer. You cannot change your answers after submitting.'
            : 'You cannot change your answers after submitting.'
        }
        confirmLabel="Submit assessment"
        pending={Boolean(pending)}
        pendingLabel="Submitting"
        onConfirm={() => void submit()}
        onClose={() => setSubmitOpen(false)}
      />
    </Panel>
  );
}
