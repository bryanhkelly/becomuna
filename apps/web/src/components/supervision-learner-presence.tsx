import {
  LearnerReleasePanel,
  Notice,
  RoomSupervisionRoster,
  Stack,
  type QueryViewState,
  type RoomRosterLearner,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { iterateCollection } from '@becomuna/sdk';
import { useRef, useState } from 'react';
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
  const [releasing, setReleasing] = useState<RosterItem | null>(null);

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
        { onAccepted: () => roster.refetch() },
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
      // The API resolves departure from the adult rule and the Class age
      // designation; learners who require release go to the release panel.
      departure: item.departure === 'self' ? 'self' : 'release-required',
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
        Learner room presence is separate from staff duty check-in and session
        attendance. The roster lists active Class enrollees on the same room
        reservation who may receive room check-in, including before the
        facilitated run opens. Adults, and learners whose Classes are designated
        without authorized pickup, may leave on their own; every other learner
        leaves only when released to a verified authorized adult.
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
        onRelease={(learner) => {
          const item = byId.get(learner.id);
          if (item?.presenceId) {
            mutation.reset();
            setReleasing(item);
          }
        }}
      />
      {releasing?.presenceId ? (
        <LearnerRelease
          key={releasing.presenceId}
          learner={releasing}
          presenceId={releasing.presenceId}
          onDone={() => {
            setReleasing(null);
            return roster.refetch();
          }}
          onCancel={() => setReleasing(null)}
        />
      ) : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </Stack>
  );
}

/**
 * Release of one learner to a collector the canonical read verifies. The
 * collector list is owner data; an empty list blocks release.
 */
function LearnerRelease({
  learner,
  presenceId,
  onDone,
  onCancel,
}: {
  learner: RosterItem;
  presenceId: string;
  onDone: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const release = useSdkMutation<string>();
  const [authorizationId, setAuthorizationId] = useState('');
  const [verified, setVerified] = useState(false);
  // One event id per release attempt, so a retried confirmation replays.
  const eventId = useRef(requestId());
  const collectors = useSdkQuery(
    `${scopeKey}:room-presence-release-collectors:${presenceId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/room-presence/{presenceId}/release-collectors',
          { headers, signal, params: { path: { presenceId } } },
        ),
      ),
  );
  const items = collectors.data?.items ?? [];
  const chosen = items.find((item) => item.authorizationId === authorizationId);
  const name = `${learner.givenName} ${learner.familyName}`;
  const blockedRelease =
    !collectors.loading && !collectors.error && items.length === 0;

  async function confirm() {
    if (!chosen || !verified || release.pending) return;
    await release.execute(
      async () => {
        unwrap(
          await client.POST(
            '/api/v1/room-presence/{presenceId}/authorized-checkout',
            {
              headers,
              params: { path: { presenceId } },
              body: {
                collectorId: chosen.collectorId,
                authorizationId: chosen.authorizationId,
                eventId: eventId.current,
              },
            },
          ),
        );
        return `${name} was released to ${chosen.givenName} ${chosen.familyName}.`;
      },
      { onAccepted: onDone },
    );
  }

  const error =
    release.error instanceof Error
      ? release.error.message
      : collectors.error instanceof Error
        ? collectors.error.message
        : undefined;

  return (
    <>
      {blockedRelease ? (
        <Notice tone="attention">
          Nobody may collect this learner now. Either no guardian has added an
          adult, which they do in My Family, or a custody hold is in effect.
          Keep the learner with you and contact the site lead.
        </Notice>
      ) : null}
      <LearnerReleasePanel
        learnerName={name}
        adults={items.map((item) => ({
          id: item.authorizationId,
          name: `${item.givenName} ${item.familyName}`,
          ...(item.relationship ? { relationship: item.relationship } : {}),
        }))}
        adultId={authorizationId}
        onAdultChange={(id) => {
          setAuthorizationId(id);
          setVerified(false);
        }}
        verified={verified}
        onVerifiedChange={setVerified}
        command={
          release.pending || collectors.loading
            ? { kind: 'pending' }
            : release.result
              ? { kind: 'accepted', detail: release.result }
              : { kind: 'idle' }
        }
        onConfirm={() => void confirm()}
        onCancel={onCancel}
        {...(error ? { error } : {})}
      />
    </>
  );
}
