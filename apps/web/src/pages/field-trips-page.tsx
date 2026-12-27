import {
  FieldTripsPage as FieldTripsView,
  type FieldTripAttendance,
  type FieldTripInviteDraft,
  type FieldTripProposalDraft,
} from '@becomuna/brentwood/pages';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import {
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

type StaffTrip =
  paths['/api/v1/field-trips']['get']['responses'][200]['content']['application/json']['items'][number];
type LearnerTrip =
  paths['/api/v1/me/field-trips']['get']['responses'][200]['content']['application/json']['items'][number];

function windowLabel(startsAt: string | null, endsAt: string | null) {
  if (!startsAt || !endsAt) return 'Schedule pending';
  return `${formatDateTime(startsAt)} to ${formatDateTime(endsAt)}`;
}

export function FieldTripsPage({ learner = false }: { learner?: boolean }) {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  const [selectedId, setSelectedId] = useState<string>();
  const command = useSdkMutation<unknown>();
  const staffTrips = useSdkQuery(
    `${scopeKey}:field-trips:${operationId ?? 'none'}`,
    async (signal) => {
      if (learner) return { items: [], nextCursor: null };
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.GET('/api/v1/field-trips', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      );
    },
  );
  const learnerTrips = useSdkQuery(
    `${scopeKey}:my-field-trips`,
    async (signal) => {
      if (!learner) return { items: [], nextCursor: null };
      return unwrap(
        await client.GET('/api/v1/me/field-trips', { headers, signal }),
      );
    },
  );
  const selectedTripId =
    selectedId ??
    (learner
      ? learnerTrips.data?.items[0]?.tripId
      : staffTrips.data?.items[0]?.id);
  const detail = useSdkQuery(
    `${scopeKey}:field-trip:${selectedTripId ?? 'none'}`,
    async (signal) => {
      if (!selectedTripId) return null;
      return unwrap(
        await client.GET('/api/v1/field-trips/{tripId}', {
          headers,
          signal,
          params: { path: { tripId: selectedTripId } },
        }),
      );
    },
  );

  const invitable = !learner && detail.data?.state === 'authorized';
  const candidates = useSdkQuery(
    `${scopeKey}:field-trip-candidates:${invitable ? selectedTripId : 'none'}`,
    async (signal) => {
      if (!invitable || !selectedTripId) return { items: [], nextCursor: null };
      return unwrap(
        await client.GET('/api/v1/field-trips/{tripId}/candidates', {
          headers,
          signal,
          params: { path: { tripId: selectedTripId } },
        }),
      );
    },
  );

  const refresh = [
    candidates.refetch,
    learner ? learnerTrips.refetch : staffTrips.refetch,
    detail.refetch,
  ];

  const proposeForm = useAdministrationForm<FieldTripProposalDraft, unknown>({
    initial: {
      title: '',
      destination: '',
      startsAt: '',
      endsAt: '',
      permissionText: '',
      permissionVersion: 'field-trip/v1',
    },
    validate: (draft) =>
      formErrors({
        title: requiredError(draft.title.trim()),
        destination: requiredError(draft.destination.trim()),
        startsAt: requiredError(draft.startsAt),
        endsAt: requiredError(draft.endsAt),
        permissionText: requiredError(draft.permissionText.trim()),
        permissionVersion: requiredError(draft.permissionVersion.trim()),
      }),
    accepted: 'Field trip proposed.',
    submit: async (draft, idempotencyKey) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.POST('/api/v1/field-trips', {
          headers,
          body: {
            operationId,
            title: draft.title.trim(),
            destination: draft.destination.trim(),
            startsAt: localDateTimeInstant(draft.startsAt),
            endsAt: localDateTimeInstant(draft.endsAt),
            permissionText: draft.permissionText.trim(),
            permissionVersion: draft.permissionVersion.trim(),
            idempotencyKey,
          },
        }),
      );
    },
    refresh,
  });

  const inviteForm = useAdministrationForm<FieldTripInviteDraft, unknown>({
    initial: { enrollmentId: '' },
    validate: (draft) =>
      formErrors({ enrollmentId: requiredError(draft.enrollmentId.trim()) }),
    accepted: 'Learner invited.',
    submit: async (draft, idempotencyKey) => {
      if (!selectedTripId) throw new Error('Choose a field trip.');
      return unwrap(
        await client.POST('/api/v1/field-trips/{tripId}/participants', {
          headers,
          params: { path: { tripId: selectedTripId } },
          body: {
            enrollmentId: draft.enrollmentId.trim(),
            idempotencyKey,
          },
        }),
      );
    },
    refresh,
  });

  async function run(action: () => Promise<unknown>) {
    await command.execute(action, { refresh });
  }

  const learnerItems = learnerTrips.data?.items ?? [];
  const learnerTripRows = [
    ...new Map(learnerItems.map((item) => [item.tripId, item])).values(),
  ];
  const staffItems = staffTrips.data?.items ?? [];
  const listQuery = learner ? learnerTrips : staffTrips;
  return (
    <FieldTripsView
      frameId="main-content"
      workspace={{
        trips: queryView(listQuery, 'Loading field trips.'),
        items: learner
          ? learnerTripRows.map((trip: LearnerTrip) => ({
              id: trip.tripId,
              title: trip.title,
              destination: trip.destination,
              state: trip.tripState,
              window: windowLabel(trip.startsAt, trip.endsAt),
              invited: String(
                learnerItems.filter((item) => item.tripId === trip.tripId)
                  .length,
              ),
              confirmed: String(
                learnerItems.filter(
                  (item) =>
                    item.tripId === trip.tripId &&
                    item.participantState === 'confirmed',
                ).length,
              ),
            }))
          : staffItems.map((trip: StaffTrip) => ({
              id: trip.id,
              title: trip.title,
              destination: trip.destination,
              state: trip.state,
              window: windowLabel(trip.startsAt, trip.endsAt),
              invited: String(trip.invited),
              confirmed: String(trip.confirmed),
            })),
        onRetry: () => void listQuery.refetch(),
        ...(selectedTripId ? { selectedId: selectedTripId } : {}),
        onSelect: setSelectedId,
        ...(detail.data
          ? {
              selected: {
                id: detail.data.id,
                title: detail.data.title,
                destination: detail.data.destination,
                state: detail.data.state,
                window: windowLabel(detail.data.startsAt, detail.data.endsAt),
                permissionText:
                  detail.data.permissionText ?? 'No permission statement.',
                participants: learner
                  ? learnerItems
                      .filter((item) => item.tripId === detail.data?.id)
                      .map((item) => ({
                        id: item.participantId,
                        name: `${item.givenName} ${item.familyName}`,
                        state: item.participantState,
                        canDecide: item.canDecide,
                      }))
                  : detail.data.participants.map((participant) => ({
                      id: participant.id,
                      name: `${participant.givenName} ${participant.familyName}`,
                      state: participant.state,
                      canRecordAttendance:
                        detail.data?.state === 'authorized' &&
                        ['confirmed', 'attended', 'absent'].includes(
                          participant.state,
                        ),
                    })),
                canAuthorize: !learner && detail.data.state === 'planned',
                canComplete: !learner && detail.data.state === 'authorized',
              },
            }
          : {}),
        selectedQuery: selectedTripId
          ? queryView(detail, 'Loading the selected trip.')
          : { kind: 'ready', isEmpty: true },
        onRetrySelected: () => void detail.refetch(),
        command: commandState(command, 'Field trip updated.'),
        ...(!learner
          ? {
              proposeForm,
              inviteForm,
              inviteOptions: (candidates.data?.items ?? []).map((item) => ({
                value: item.enrollmentId,
                label: `${item.givenName} ${item.familyName}, ${item.programTitle}`,
              })),
            }
          : {}),
        ...(!learner
          ? {
              onAuthorize: (id: string) =>
                void run(async () =>
                  unwrap(
                    await client.POST(
                      '/api/v1/field-trips/{tripId}/authorization',
                      {
                        headers,
                        params: { path: { tripId: id } },
                        body: {},
                      },
                    ),
                  ),
                ),
              onComplete: (id: string) =>
                void run(async () =>
                  unwrap(
                    await client.POST(
                      '/api/v1/field-trips/{tripId}/completion',
                      {
                        headers,
                        params: { path: { tripId: id } },
                        body: {},
                      },
                    ),
                  ),
                ),
              onRecordAttendance: (
                participantId: string,
                attendance: FieldTripAttendance,
              ) =>
                void run(async () =>
                  unwrap(
                    await client.POST(
                      '/api/v1/field-trip-participants/{participantId}/attendance',
                      {
                        headers,
                        params: { path: { participantId } },
                        body: {
                          state: attendance,
                          idempotencyKey: crypto.randomUUID(),
                        },
                      },
                    ),
                  ),
                ),
            }
          : {
              onSignPermission: (participantId: string) =>
                void run(async () =>
                  unwrap(
                    await client.POST(
                      '/api/v1/field-trip-participants/{participantId}/permission',
                      {
                        headers,
                        params: { path: { participantId } },
                        body: { decision: 'granted' },
                      },
                    ),
                  ),
                ),
              onDeclinePermission: (participantId: string) =>
                void run(async () =>
                  unwrap(
                    await client.POST(
                      '/api/v1/field-trip-participants/{participantId}/permission',
                      {
                        headers,
                        params: { path: { participantId } },
                        body: { decision: 'denied' },
                      },
                    ),
                  ),
                ),
            }),
      }}
    />
  );
}

/** A learner's own invitations. A guardian answers from My Family. */
export function LearnerFieldTripsPage() {
  return <FieldTripsPage learner />;
}
