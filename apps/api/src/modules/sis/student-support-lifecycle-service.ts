import {
  requireCommandAttribution,
  requireOperationWorkspace as requireOperation,
  withPrincipal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  ApiError,
  requireMatchingField,
  requireMutationReceipt as receipt,
  requireMutationResult,
} from '../../foundation/errors.js';
import { pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './repository.js';

function commandId(actorId: string, kind: string, key: string): string {
  return deterministicId(['ws05-sis', kind, actorId, key]);
}

export interface SubmitReferralInput {
  operationId: string;
  personId: string;
  classId: string | null;
  reason: string;
  idempotencyKey: string;
}

export interface ReferralTransitionInput {
  operationId: string;
  expectedState: string;
  nextState: string;
  supportPlanId?: string;
  idempotencyKey: string;
}

export interface CreateActionInput {
  operationId: string;
  description: string;
  dueAt: string | null;
  idempotencyKey: string;
}

export interface ActionTransitionInput {
  operationId: string;
  expectedState: string;
  nextState: string;
  idempotencyKey: string;
}

export interface PlanTransitionInput {
  operationId: string;
  expectedState: string;
  nextState: string;
  idempotencyKey: string;
}

export function createStudentSupportLifecycleService(database: Database) {
  return {
    submitReferral(credential: string, body: SubmitReferralInput) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperation(principal, body.operationId);
          const referralId = commandId(
            principal.actorPersonId,
            'support-referral',
            body.idempotencyKey,
          );
          const result = await repository.submitSupportReferral(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            referralId,
            operationId: body.operationId,
            personId: body.personId,
            classId: body.classId,
            reason: body.reason,
          });
          receipt(result.rows[0]?.id, referralId);
          return { referralId, state: 'open' as const };
        },
      );
    },
    referrals(
      credential: string,
      query: { operationId: string; limit?: number; cursor?: string },
    ) {
      const { limit, after } = pageInput(query);
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperation(principal, query.operationId);
          const rows = await repository.mySupportReferrals(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: query.operationId,
            },
            limit + 1,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.referral_id);
          return {
            items: page.items.map((row) => ({
              referralId: row.referral_id,
              personId: row.person_id,
              state: row.state,
              assignedTo: row.assigned_to,
              supportPlanId: row.plan_id,
              reason: row.reason,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    advanceReferral(
      credential: string,
      referralId: string,
      body: ReferralTransitionInput,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperation(principal, body.operationId);
          const eventId = commandId(
            principal.actorPersonId,
            'support-referral-transition',
            body.idempotencyKey,
          );
          const result = await repository.advanceSupportReferral(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
            referralId,
            eventId,
            expectedState: body.expectedState,
            nextState: body.nextState,
            supportPlanId: body.supportPlanId ?? null,
          });
          const row = requireMutationResult(result.rows);
          requireMatchingField(
            row.state,
            body.nextState,
            new ApiError(409, 'conflict', 'The support referral state did not match.'),
          );
          return { referralId, eventId, state: row.state };
        },
      );
    },
    createAction(
      credential: string,
      planId: string,
      body: CreateActionInput,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperation(principal, body.operationId);
          const actionId = commandId(
            principal.actorPersonId,
            'support-action',
            body.idempotencyKey,
          );
          const result = await repository.createSupportAction(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
            planId,
            actionId,
            description: body.description,
            dueAt: body.dueAt,
          });
          receipt(result.rows[0]?.id, actionId);
          return { actionId, state: 'pending' as const };
        },
      );
    },
    actions(
      credential: string,
      planId: string,
      query: { operationId: string; limit?: number; cursor?: string },
    ) {
      const { limit, after } = pageInput(query);
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperation(principal, query.operationId);
          const rows = await repository.mySupportActions(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: query.operationId,
              planId,
            },
            limit + 1,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.action_id);
          return {
            items: page.items.map((row) => ({
              actionId: row.action_id,
              description: row.description,
              dueAt: row.due_at ? row.due_at.toISOString() : null,
              state: row.state,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    advanceAction(
      credential: string,
      planId: string,
      actionId: string,
      body: ActionTransitionInput,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperation(principal, body.operationId);
          const eventId = commandId(
            principal.actorPersonId,
            'support-action-transition',
            body.idempotencyKey,
          );
          const result = await repository.advanceSupportAction(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
            planId,
            actionId,
            eventId,
            expectedState: body.expectedState,
            nextState: body.nextState,
          });
          const row = requireMutationResult(result.rows);
          requireMatchingField(
            row.state,
            body.nextState,
            new ApiError(409, 'conflict', 'The support action state did not match.'),
          );
          return { actionId, eventId, state: row.state };
        },
      );
    },
    advancePlan(
      credential: string,
      planId: string,
      body: PlanTransitionInput,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperation(principal, body.operationId);
          const eventId = commandId(
            principal.actorPersonId,
            'support-plan-transition',
            body.idempotencyKey,
          );
          const result = await repository.advanceSupportPlan(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
            planId,
            eventId,
            expectedState: body.expectedState,
            nextState: body.nextState,
          });
          const row = requireMutationResult(result.rows);
          requireMatchingField(
            row.state,
            body.nextState,
            new ApiError(409, 'conflict', 'The support plan state did not match.'),
          );
          return { supportPlanId: planId, eventId, state: row.state };
        },
      );
    },
  };
}