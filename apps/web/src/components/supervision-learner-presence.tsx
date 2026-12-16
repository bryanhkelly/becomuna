import {
  Button,
  EmptyState,
  Notice,
  QueryState,
  StatusBadge,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { iterateCollection } from '@becomuna/sdk';
import { useRef } from 'react';
import { requestId, unwrap } from '../lib/api.js';
import { MutationNotice } from './mutation-notice.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useSdkQuery } from '../lib/query.js';
import { formatDateTime as dateTime } from '../lib/format.js';

type RosterItem =
  paths['/api/v1/supervision-blocks/{blockId}/presence/roster']['get']['responses'][200]['content']['application/json']['items'][number];

export function SupervisionLearnerPresence({ blockId }: { blockId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const mutation = useSdkMutation<string>();
  const busy = useRef(false);
  const pendingArrivals = useRef(new Map<string, string>());

  const roster = useSdkQuery(
    `${scopeKey}:supervision-block-roster:${blockId}`,
    async (signal) =>
      iterateCollection<RosterItem>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/supervision-blocks/{blockId}/presence/roster',
              {
                headers,
                signal,
                params: {
                  path: { blockId },
                  query: { limit: 100, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal, maxPages: 20 },
      ),
  );

  async function recordPresence(item: RosterItem, depart: boolean) {
    if (busy.current) return;
    const presenceId = depart
      ? item.presenceId
      : (pendingArrivals.current.get(item.enrollmentId) ?? requestId());
    if (!presenceId) return;
    if (!depart) pendingArrivals.current.set(item.enrollmentId, presenceId);
    busy.current = true;
    const path = depart
      ? '/api/v1/supervision-blocks/{blockId}/presence/check-out'
      : '/api/v1/supervision-blocks/{blockId}/presence/check-in';
    try {
      await mutation.execute(
        async () => {
          const result = unwrap(
            await client.POST(path, {
              headers,
              params: { path: { blockId } },
              body: { enrollmentId: item.enrollmentId, presenceId },
            }),
          );
          if (!depart) pendingArrivals.current.delete(item.enrollmentId);
          return `${item.givenName} ${item.familyName} is ${
            result.state === 'present' ? 'checked in' : 'checked out'
          }.`;
        },
        { onAccepted: () => void roster.refetch() },
      );
    } finally {
      busy.current = false;
    }
  }

  return (
    <div className="page-stack">
      <Notice tone="info">
        Learner room presence is separate from staff duty check-in, session
        attendance, and authorized pickup. The roster lists active Class
        enrollees on the same room reservation who may receive room check-in,
        including before the facilitated run opens.
      </Notice>
      <QueryState
        loading={roster.loading ? 'Loading learner room roster.' : undefined}
        error={roster.error instanceof Error ? roster.error.message : undefined}
        onRetry={() => void roster.refetch()}
        isEmpty={!roster.loading && !roster.data?.items.length}
        empty={
          <EmptyState
            title="No eligible learners"
            description="Confirm the supervised session shares this room event and learners are actively enrolled with room presence authority."
          />
        }
      >
        {roster.data && !roster.data.complete ? (
          <Notice tone="attention">
            The roster may be incomplete. Load again before checkout decisions.
          </Notice>
        ) : null}
        <ul className="workspace-list">
          {roster.data?.items.map((item) => (
            <li key={item.enrollmentId}>
              <strong>{`${item.givenName} ${item.familyName}`}</strong>
              <StatusBadge>
                {item.onSite ? 'In room' : 'Not in room'}
              </StatusBadge>
              {item.arrivedAt ? (
                <small>Checked in {dateTime(item.arrivedAt)}</small>
              ) : null}
              <div className="action-row">
                {item.onSite ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={mutation.pending}
                    disabled={mutation.pending}
                    onClick={() => void recordPresence(item, true)}
                  >
                    Check out
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    loading={mutation.pending}
                    disabled={mutation.pending}
                    onClick={() => void recordPresence(item, false)}
                  >
                    Check in
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </QueryState>
      {mutation.result ? <small>{mutation.result}</small> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </div>
  );
}
