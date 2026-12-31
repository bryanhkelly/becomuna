import type { paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { iterateCollection } from '@becomuna/sdk';
import { defineSdkResource, useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

type Ok<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { 'application/json': infer T } } } };
}
  ? T
  : never;

export type DeferralPage =
  Ok<'/api/v1/operations/{operationId}/enrollment-deferrals'>;
export type Deferral = DeferralPage['items'][number];
export type WaitlistPage =
  Ok<'/api/v1/operations/{operationId}/class-waitlists'>;
export type WaitingPerson = WaitlistPage['items'][number];
export type ApplicationProgress =
  Ok<'/api/v1/operations/{operationId}/application-progress'>;
export type ProgressStop = ApplicationProgress['stopped'][number];
export type ProgressPeoplePage =
  Ok<'/api/v1/operations/{operationId}/application-progress/people'>;
export type ProgressPerson = ProgressPeoplePage['items'][number];

/** The six steps, each said exactly. A person counts once in the period. */
export const progressSteps = [
  { label: 'Started an application', short: 'Started' },
  { label: 'Sent the application', short: 'Sent' },
  { label: 'Admitted', short: 'Admitted' },
  { label: 'Accepted the offer', short: 'Accepted' },
  { label: 'Joined a class', short: 'In a class' },
  { label: 'Took part in class', short: 'Took part' },
] as const;

export const progressReasons: Readonly<Record<ProgressStop['reason'], string>> =
  {
    not_sent: 'Has not sent the application',
    withdrew: 'Withdrew the application',
    not_admitted: 'Not admitted',
    admission_waitlist: 'On the admission waitlist',
    decision_postponed: 'Decision postponed',
    question_open: 'Has a question from the school to answer',
    decision_waiting: 'Waiting for a decision from the school',
    deferred: 'Deferred to a later date',
    offer_declined: 'Declined the offer',
    offer_withdrawn: 'The school withdrew the offer',
    offer_expired: 'The offer ran out',
    condition_open: 'A condition of the offer is open',
    offer_waiting: 'Has not answered the offer',
    seat_waiting: 'Waiting for a seat in a class',
    no_class: 'Has not chosen a class',
    left_before_start: 'Left before taking part',
    not_attended: 'The class has met, but they have not taken part',
    class_not_met: 'The class has not met yet',
  };

const deferrals = defineSdkResource<
  [string, string | null, string | null, string | null],
  DeferralPage
>('enrollment-deferrals');

export function useEnrollmentDeferrals(
  operationId: string,
  cursor: string | null,
  about: { offerId?: string; enrollmentId?: string } = {},
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return deferrals.use(
    scopeKey,
    [operationId, about.offerId ?? null, about.enrollmentId ?? null, cursor],
    async (signal) =>
      operationId
        ? unwrap(
            await client.GET(
              '/api/v1/operations/{operationId}/enrollment-deferrals',
              {
                headers,
                signal,
                params: {
                  path: { operationId },
                  query: { ...about, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          )
        : { items: [], nextCursor: null },
  );
}

/** When the reader's own offers and enrollments continue. */
export function useMyEnrollmentDeferrals() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:my-enrollment-deferrals`, async (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/enrollment-deferrals', {
            headers,
            signal,
            params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { signal },
    ),
  );
}

export function useClassWaitlists(operationId: string, cursor: string | null) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:class-waitlists:${operationId}:${cursor ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/operations/{operationId}/class-waitlists', {
          headers,
          signal,
          params: {
            path: { operationId },
            query: cursor ? { cursor } : {},
          },
        }),
      ),
  );
}

export function useApplicationProgress(
  operationId: string,
  period: { from: string; to: string } | null,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:application-progress:${operationId}:${period?.from ?? ''}:${period?.to ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/operations/{operationId}/application-progress',
          {
            headers,
            signal,
            params: { path: { operationId }, query: period ?? {} },
          },
        ),
      ),
  );
}

export function useProgressPeople(
  operationId: string,
  period: { from: string; to: string },
  stop: Pick<ProgressStop, 'step' | 'reason'>,
  cursor: string | null,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:application-progress-people:${operationId}:${period.from}:${period.to}:${stop.step}:${stop.reason}:${cursor ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/operations/{operationId}/application-progress/people',
          {
            headers,
            signal,
            params: {
              path: { operationId },
              query: { ...period, ...stop, ...(cursor ? { cursor } : {}) },
            },
          },
        ),
      ),
  );
}
