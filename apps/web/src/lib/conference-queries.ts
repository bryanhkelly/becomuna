import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useOptionalSdkQuery, useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Conferences the account booked, attends or organizes. */
export function useConferenceBookings() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:conferences:bookings`, (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/conference-bookings', {
            headers,
            signal,
            params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { maxPages: 10, signal },
    ),
  );
}

/** The conference series the account organizes in its operation. */
export function useConferenceSeries(enabled: boolean) {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled && Boolean(operationId),
    `${scopeKey}:conferences:series`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/conference-series', {
              headers,
              signal,
              params: {
                query: {
                  operationId: operationId ?? '',
                  limit: 99,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
}

/** Appointments a learner's guardian, or the learner, may book. */
export function useConferenceSlots(learnerId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    Boolean(learnerId),
    `${scopeKey}:conferences:slots:${learnerId ?? 'none'}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/conference-slots', {
              headers,
              signal,
              params: {
                query: {
                  learnerId: learnerId ?? '',
                  limit: 99,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
}

export function useConferenceNotes(bookingId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:conferences:notes:${bookingId}`, (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/conference-bookings/{bookingId}/notes', {
            headers,
            signal,
            params: {
              path: { bookingId },
              query: { limit: 99, ...(cursor ? { cursor } : {}) },
            },
          }),
        ),
      { maxPages: 10, signal },
    ),
  );
}

/** The people the account's classes and children connect it to, by id. */
export function useConnectedPeople() {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:me:people`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/people', { signal })),
  );
}

/** The calendars of the classes the account teaches, by name, once each. */
export function useTeachingCalendars(enabled: boolean) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:conferences:calendars`,
    async (signal) => {
      const classes = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/teaching-classes', {
              headers,
              signal,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 4, signal },
      );
      const reads = await Promise.allSettled(
        classes.items.map(async (item) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/study-group-calendars',
              {
                headers,
                signal,
                params: { path: { classId: item.id } },
              },
            ),
          ),
        ),
      );
      const calendars = new Map(
        reads.flatMap((read) =>
          read.status === 'fulfilled'
            ? read.value.items.map((item) => [item.calendarId, item] as const)
            : [],
        ),
      );
      const failed = reads.find((read) => read.status === 'rejected');
      if (!calendars.size && failed) throw failed.reason;
      return [...calendars.values()];
    },
  );
}
