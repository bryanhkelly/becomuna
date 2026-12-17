import {
  Notice,
  RoomSupervisionRoster,
  Stack,
  type QueryViewState,
  type RoomRosterLearner,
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
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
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

  const learners: RoomRosterLearner[] = (roster.data?.items ?? []).map(
    (item) => ({
      id: item.enrollmentId,
      name: `${item.givenName} ${item.familyName}`,
      status: item.onSite ? 'here' : item.presenceId ? 'departed' : 'expected',
      ...(item.onSite && item.arrivedAt
        ? { sinceLabel: dateTime(item.arrivedAt) }
        : {}),
    }),
  );
  const byId = new Map(
    (roster.data?.items ?? []).map((item) => [item.enrollmentId, item]),
  );
  const state: QueryViewState | undefined = roster.loading
    ? { kind: 'loading', message: 'Loading learner room roster.' }
    : roster.error instanceof Error
      ? { kind: 'error', message: roster.error.message }
      : undefined;

  return (
    <Stack gap="standard">
      <Notice tone="info">
        Learner room presence is separate from staff duty check-in, session
        attendance, and authorized pickup. The roster lists active Class
        enrollees on the same room reservation who may receive room check-in,
        including before the facilitated run opens.
      </Notice>
      {roster.data && !roster.data.complete ? (
        <Notice tone="attention">
          The roster may be incomplete. Load again before checkout decisions.
        </Notice>
      ) : null}
      <RoomSupervisionRoster
        title="Learner room presence"
        learners={learners}
        {...(state ? { state } : {})}
        onRetry={() => void roster.refetch()}
        canRecord
        command={
          mutation.pending
            ? { kind: 'pending' }
            : mutation.result
              ? { kind: 'accepted', detail: mutation.result }
              : { kind: 'idle' }
        }
        onCheckIn={(learner) => {
          const item = byId.get(learner.id);
          if (item) void recordPresence(item, false);
        }}
        onCheckOut={(learner) => {
          const item = byId.get(learner.id);
          if (item) void recordPresence(item, true);
        }}
      />
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </Stack>
  );
}
