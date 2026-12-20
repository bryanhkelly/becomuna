import { iterateCollection, type paths } from '@becomuna/sdk';
import { unwrap } from '../../lib/api.js';
import { useSdkQuery } from '../../lib/query.js';
import type {
  ActionState,
  PlanState,
  ReferralState,
} from '../../lib/student-support.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';

export type SupportReferral =
  paths['/api/v1/student-support-referrals']['get']['responses'][200]['content']['application/json']['items'][number];
export type SupportAction =
  paths['/api/v1/student-support-plans/{planId}/actions']['get']['responses'][200]['content']['application/json']['items'][number];
export interface SupportPlan {
  planId: string;
  state: PlanState;
  goals: Record<string, unknown>;
}

const planStates = new Set<string>(['active', 'completed', 'closed']);

/**
 * The referrals the coordinator may work: unassigned ones and their own.
 * Every consumer shares one key, so a change made anywhere refreshes all.
 * Without coordinator authority (`enabled` false) it reads nothing.
 */
export function useSupportReferrals(operationId: string, enabled = true) {
  const { client, headers, scopeKey } = useScopedSdk();
  const key = `${scopeKey}:support-referrals:${operationId}`;
  return useSdkQuery(enabled ? key : `${key}:not-authorized`, (signal) =>
    // Only support coordinators may read the caseload.
    !enabled
      ? Promise.resolve({ items: [], complete: true, nextCursor: null })
      : iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET('/api/v1/student-support-referrals', {
                headers,
                signal,
                params: {
                  query: {
                    operationId,
                    limit: 100,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              }),
            ),
          { maxPages: 10, signal },
        ),
  );
}

/** The learner's support plans the viewer is authorized to read. */
export function useLearnerSupportPlans(operationId: string, personId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:support-plans:${operationId}:${personId}`,
    async (signal): Promise<SupportPlan[]> => {
      const response = unwrap(
        await client.GET('/api/v1/restricted-student-records', {
          headers,
          signal,
          params: { query: { operationId, personId } },
        }),
      );
      if (response.personId !== personId)
        throw new Error('The returned learner does not match this record.');
      return response.records
        .filter(
          (record) =>
            record.recordType === 'support_plan' &&
            planStates.has(record.state),
        )
        .map((record) => ({
          planId: record.recordId,
          state: record.state as PlanState,
          goals: record.details,
        }));
    },
  );
}

/** A support plan's actions. Only the plan owner may read them. */
export function useSupportActions(operationId: string, planId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:support-actions:${operationId}:${planId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/student-support-plans/{planId}/actions', {
              headers,
              signal,
              params: {
                path: { planId },
                query: {
                  operationId,
                  limit: 100,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 5, signal },
      ),
  );
}

export type { ActionState, ReferralState };
