import {
  ActionDialog,
  Button,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Textarea,
  Field,
} from '@becomuna/brentwood';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatDateTime, formatPrompt as promptOf } from '../lib/format.js';
import { purposeLabels } from '../lib/assessment-labels.js';
import { useSdkQuery } from '../lib/query.js';
import { CollectionState } from './collection-state.js';
import { requestId, unwrap } from '../lib/api.js';

type OpenAssessment =
  paths['/api/v1/classes/{classId}/my-assessments']['get']['responses'][200]['content']['application/json']['items'][number];
type AssessmentItem =
  paths['/api/v1/assessment-attempts/{attemptId}/items']['get']['responses'][200]['content']['application/json']['items'][number];
function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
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
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [submitOpen, setSubmitOpen] = useState(false);

  async function start({ administrationId, accessGrantId }: OpenAssessment) {
    setPending(administrationId);
    setError(undefined);
    try {
      const attempt = unwrap(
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
            item.response == null ? '' : promptOf(item.response),
          ]),
        ),
      );
      setNotice('Assessment started.');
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
                    aria-label={`Start ${item.title}`}
                  >
                    Start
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
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {error ? (
        <Notice tone="danger" announcement="assertive">
          {error}
        </Notice>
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
    </Panel>
  );
}
