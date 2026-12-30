import { Button, Panel } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import { requestId, unwrap } from '../lib/api.js';
import { outstandingWorkKey } from '../lib/class-grade-queries.js';
import { formatDateTime } from '../lib/format.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CollectionState } from './collection-state.js';
import { MutationNotice } from './mutation-notice.js';
import { ReopenWork } from './reopen-work.js';

/**
 * Past-due assigned work with nothing submitted. Recording it as missing
 * releases a "Missing work" outcome, which notifies the learner and the
 * guardians who read their grades.
 */
export function OutstandingWork({ classId }: { classId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const outstanding = useOptionalSdkQuery(
    true,
    outstandingWorkKey(scopeKey, classId),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/outstanding-work', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const mutation = useSdkMutation<unknown>();
  const confirmation = useBrentwoodConfirmation();

  async function recordMissing(item: {
    evaluationId: string;
    title: string;
    givenName: string;
    familyName: string;
    expectedHead: number;
  }) {
    const learner = `${item.givenName} ${item.familyName}`;
    if (
      !(await confirmation.ask(
        `Record "${item.title}" as missing for ${learner}? ${learner} and the guardians who read their grades are notified.`,
      ))
    ) {
      return;
    }
    await mutation.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/evaluations/{evaluationId}/missing-work',
            {
              headers,
              params: {
                path: { classId, evaluationId: item.evaluationId },
              },
              body: {
                expectedHead: item.expectedHead,
                idempotencyKey: requestId(),
              },
            },
          ),
        ),
      {
        intent: `missing-work:${item.evaluationId}:${item.expectedHead}`,
        refresh: [outstanding.refetch],
      },
    );
  }

  return (
    <Panel
      title="Outstanding work"
      description="Assigned work past its due time with nothing submitted. Recording it as missing notifies the learner and their guardians."
    >
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        accepted={
          mutation.accepted ? 'Missing work recorded and released.' : undefined
        }
      />
      <CollectionState
        query={{
          ...outstanding,
          // A refresh keeps the list, so an open form keeps what was typed.
          loading: outstanding.loading && !outstanding.data,
        }}
        itemCount={outstanding.data?.items.length ?? 0}
        loadingLabel="Loading outstanding work."
        emptyLabel="No outstanding work"
        incompleteLabel="More outstanding work may exist than are shown here."
      >
        <ul className="workspace-list">
          {outstanding.data?.items.map((item) => (
            <li key={`${item.evaluationId}:${item.expectedHead}`}>
              <strong>
                {item.title} · {item.givenName} {item.familyName}
              </strong>
              <small>
                {item.dueAt
                  ? `Due ${formatDateTime(item.dueAt)}`
                  : 'No due time'}
                {item.recordedMissing ? ' · Recorded missing' : ''}
              </small>
              {item.recordedMissing ? null : (
                <Button
                  variant="secondary"
                  disabled={mutation.pending}
                  onClick={() => void recordMissing(item)}
                >
                  Record missing
                </Button>
              )}
              <ReopenWork
                classId={classId}
                evaluationId={item.evaluationId}
                learner={`${item.givenName} ${item.familyName}`}
                refresh={outstanding.refetch}
              />
            </li>
          ))}
        </ul>
      </CollectionState>
      <Link to={`/teaching/classes/${classId}?view=period-grades`}>
        Choose when work becomes missing and how it counts
      </Link>
    </Panel>
  );
}
