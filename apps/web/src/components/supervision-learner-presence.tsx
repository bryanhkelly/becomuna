import {
  DirectoryTable,
  EmptyState,
  Notice,
  Stack,
  StatusBadge,
  Typography,
  type DirectoryColumn,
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

  const columns: readonly DirectoryColumn<RosterItem>[] = [
    {
      id: 'learner',
      title: 'Learner',
      render: (item) => `${item.givenName} ${item.familyName}`,
    },
    {
      id: 'room',
      title: 'Room',
      render: (item) => (
        <StatusBadge>{item.onSite ? 'In room' : 'Not in room'}</StatusBadge>
      ),
    },
    {
      id: 'arrived',
      title: 'Checked in',
      render: (item) => (item.arrivedAt ? dateTime(item.arrivedAt) : '—'),
    },
  ];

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
      <DirectoryTable
        label="Learner room presence"
        caption="Active Class enrollees on this room reservation and whether they are in the room."
        rows={roster.data?.items ?? []}
        columns={columns}
        rowKey={(item) => item.enrollmentId}
        rowLabel={(item) => `${item.givenName} ${item.familyName}`}
        loading={roster.loading ? 'Loading learner room roster.' : false}
        {...(roster.error instanceof Error
          ? { error: roster.error.message }
          : {})}
        onRetry={() => void roster.refetch()}
        empty={
          <EmptyState
            title="No eligible learners"
            description="Confirm the supervised session shares this room event and learners are actively enrolled with room presence authority."
          />
        }
        rowActionsPresentation="inline"
        rowActions={[
          {
            id: 'check-in',
            label: 'Check in',
            allowed: (item) => !item.onSite,
            disabled: () => mutation.pending,
            onClick: (item) => void recordPresence(item, false),
          },
          {
            id: 'check-out',
            label: 'Check out',
            allowed: (item) => item.onSite,
            disabled: () => mutation.pending,
            onClick: (item) => void recordPresence(item, true),
          },
        ]}
      />
      {mutation.result ? (
        <Typography as="p" variant="caption" tone="muted">
          {mutation.result}
        </Typography>
      ) : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </Stack>
  );
}
