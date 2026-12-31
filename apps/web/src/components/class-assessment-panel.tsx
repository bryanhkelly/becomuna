import {
  ActionDialog,
  Button,
  Link,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  QuestionResponseField,
} from '@becomuna/brentwood';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import type { paths } from '@becomuna/sdk';
import { useEffect, useRef, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  answerEmpty,
  answerValue,
  assessmentQuestion,
  type AnswerValue,
} from '../lib/assessment-question.js';
import { formatDateTime } from '../lib/format.js';
import { recordPath } from '../lib/record-routes.js';
import { purposeLabels } from '../lib/assessment-labels.js';
import {
  invalidateSdkQuery,
  refreshSdkResources,
  useSdkQuery,
} from '../lib/query.js';
import { workItemsResource } from '../lib/work-items-resource.js';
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
  // A link to one quiz, from My Learning, the work list, a notice or a
  // teacher, names its administration and shows only that quiz.
  const linked = searchParams.get('administration') ?? '';
  const everything = open.data?.items ?? [];
  const only = everything.find((item) => item.administrationId === linked);
  const available = only ? [only] : everything;
  const [attemptId, setAttemptId] = useState('');
  /** The administration of the attempt on the page. */
  const [attemptOf, setAttemptOf] = useState('');
  const [items, setItems] = useState<AssessmentItem[]>([]);
  const [responses, setResponses] = useState<Record<string, AnswerValue>>({});
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);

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
      setAttemptOf(administrationId);
      setSubmitted(false);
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

  // A quiz that was started opens where it was left. One that was not waits for
  // the learner to start it, because starting can use up their one attempt.
  const resumed = useRef('');
  useEffect(() => {
    if (!only?.attemptId || resumed.current === only.attemptId) return;
    resumed.current = only.attemptId;
    void start(only);
  });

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
      setSubmitted(true);
      setNotice(
        'Submitted. If this was a practice quiz with fixed answers, your score is under Results now. Otherwise your teacher releases it once it is scored.',
      );
      setAttemptId('');
      setItems([]);
      setResponses({});
      void refreshSdkResources(workItemsResource);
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

  // A link to another quiz does not show the one that was open before it.
  const taking = Boolean(attemptId) && (!linked || linked === attemptOf);

  const closed = (
    <Notice tone="attention">
      This assessment is not open to you now. It may have closed, or you may
      have handed it in already.{' '}
      <Link asChild>
        <RouterLink
          to={recordPath({
            kind: 'class',
            classId,
            view: { as: 'learner', tab: 'grades' },
          })}
        >
          See your grades
        </RouterLink>
      </Link>
    </Notice>
  );

  return (
    <Panel
      title={taking && only ? only.title : 'Assessment'}
      description="Assessments your teacher has opened for you in this class."
    >
      {linked && open.data && !only && !submitted && !taking ? closed : null}
      {!taking ? (
        <CollectionState
          query={open}
          itemCount={available.length}
          loadingLabel="Loading assessments."
          emptyLabel="No open assessments"
          emptyDescription="An assessment appears here when your teacher opens it for you."
          incompleteLabel="More assessments may exist."
        >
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
          {only && everything.length > 1 ? (
            <Link asChild>
              <RouterLink
                to={recordPath({
                  kind: 'class',
                  classId,
                  view: { as: 'learner', tab: 'assessment' },
                })}
              >
                All open assessments
              </RouterLink>
            </Link>
          ) : null}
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
