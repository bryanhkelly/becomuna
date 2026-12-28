import { iterateCollection } from '@becomuna/sdk';
import type { paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { formatDateTime } from './format.js';
import {
  scopedResourceKey,
  useOptionalSdkQuery,
  useSdkQuery,
} from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

type Items<P extends keyof paths> = paths[P] extends {
  get: {
    responses: { 200: { content: { 'application/json': { items: infer I } } } };
  };
}
  ? I extends readonly (infer T)[]
    ? T
    : never
  : never;
export type Tutoring = Items<'/api/v1/tutoring'>;
export type MyTutoring = Items<'/api/v1/me/tutoring'>;
export type SessionITutor = Items<'/api/v1/me/tutoring-sessions'>;
export type TutoringPurchase =
  Items<'/api/v1/operations/{operationId}/tutoring-purchases'>;
export type OrganizationTutoring =
  Items<'/api/v1/organizations/{organizationId}/tutoring'>;

/** Where one tutoring package opens in Discover. */
export const tutoringPath = (packageId: string) =>
  `/discover?show=tutoring&tutoring=${encodeURIComponent(packageId)}`;

/** How much tutoring a package is, for example "5 sessions of 45 minutes". */
export const tutoringSize = (item: {
  sessionCount: number;
  sessionMinutes: number;
}) =>
  `${item.sessionCount === 1 ? '1 session' : `${item.sessionCount} sessions`} of ${item.sessionMinutes} minutes`;

/** What a learner has left and what comes next. */
export function tutoringProgress(
  item: Pick<
    MyTutoring,
    'sessionCount' | 'held' | 'tutorName' | 'nextStartsAt'
  >,
) {
  const left = item.sessionCount - item.held;
  return [
    left
      ? `${left} of ${item.sessionCount} sessions left`
      : `All ${item.sessionCount} sessions held`,
    ...(item.tutorName ? [`With ${item.tutorName}`] : []),
    ...(left
      ? [
          item.nextStartsAt
            ? `Next ${formatDateTime(item.nextStartsAt)}`
            : item.tutorName
              ? 'No time is planned yet'
              : 'Your school is finding a tutor',
        ]
      : []),
  ].join(' · ');
}

const page = (cursor?: string | null) => ({
  limit: 50,
  ...(cursor ? { cursor } : {}),
});

/** Tutoring on sale to this person. */
export function useTutoring() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(scopedResourceKey(scopeKey, 'tutoring'), (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/tutoring', {
            headers,
            signal,
            params: { query: page(cursor) },
          }),
        ),
      { signal },
    ),
  );
}

/** Tutoring this person has, or bought for a child. */
export function useMyTutoring() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(scopedResourceKey(scopeKey, 'my-tutoring'), (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/tutoring', {
            headers,
            signal,
            params: { query: page(cursor) },
          }),
        ),
      { signal },
    ),
  );
}

/** Recent and coming sessions this person gives. */
export function useSessionsITutor(enabled: boolean) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:sessions-i-tutor`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/tutoring-sessions', {
              headers,
              signal,
              params: { query: page(cursor) },
            }),
          ),
        { signal },
      ),
  );
}

/** Tutoring people bought here that still needs a tutor, a time or a check. */
export function useTutoringToArrange(enabled: boolean) {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled && Boolean(operationId),
    `${scopeKey}:tutoring-to-arrange:${operationId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/operations/{operationId}/tutoring-purchases',
              {
                headers,
                signal,
                params: { path: { operationId }, query: page(cursor) },
              },
            ),
          ),
        { signal },
      ),
  );
}

export function useOrganizationTutoring(
  organizationId: string,
  enabled = true,
) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:organization-tutoring:${organizationId}:${enabled}`,
    async (signal) =>
      enabled
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/tutoring',
                  {
                    headers: { 'x-becomuna-organization': organizationId },
                    signal,
                    params: { path: { organizationId }, query: page(cursor) },
                  },
                ),
              ),
            { signal },
          )
        : { items: [], complete: true },
  );
}

/** Which online sales were tutoring, and how much of it was held. */
export function useTutoringSales(organizationId: string) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(
    scopedResourceKey(scopeKey, 'tutoring-sales', [organizationId]),
    async (signal) => {
      const result = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/tutoring-sales',
              {
                headers: { 'x-becomuna-organization': organizationId },
                signal,
                params: { path: { organizationId }, query: page(cursor) },
              },
            ),
          ),
        { signal },
      );
      return {
        items: new Map(result.items.map((item) => [item.orderId, item])),
        complete: result.complete,
      };
    },
  );
}
