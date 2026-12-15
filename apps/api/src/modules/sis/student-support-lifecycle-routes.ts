import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { sisProjections } from './contracts.js';
import {
  createStudentSupportLifecycleService,
  type ActionTransitionInput,
  type CreateActionInput,
  type PlanTransitionInput,
  type ReferralTransitionInput,
  type SubmitReferralInput,
} from './student-support-lifecycle-service.js';

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const secured = { tags: ['SIS'], security: [{ bearerAuth: [] }] };
const reason = { type: 'string', minLength: 1, maxLength: 4000 } as const;
const operationQuery = {
  ...pageQuerySchema,
  required: ['operationId'],
  properties: { ...pageQuerySchema.properties, operationId: uuidSchema },
} as const;

const referralStates = {
  type: 'string',
  enum: ['open', 'accepted', 'declined', 'in_progress', 'completed', 'closed'],
} as const;
const actionStates = {
  type: 'string',
  enum: ['pending', 'in_progress', 'completed', 'cancelled'],
} as const;
const planStates = {
  type: 'string',
  enum: ['active', 'completed', 'closed'],
} as const;

export function registerStudentSupportLifecycleRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createStudentSupportLifecycleService(database);

  app.post(
    '/api/v1/student-support-referrals',
    {
      schema: {
        ...secured,
        operationId: 'submitStudentSupportReferral',
        body: recordSchemaOf({
          operationId: uuidSchema,
          personId: uuidSchema,
          classId: { ...uuidSchema, nullable: true },
          reason,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: sisProjections.submitStudentSupportReferral,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.submitReferral(
        bearerCredential(request.headers.authorization),
        request.body as SubmitReferralInput,
      );
    },
  );

  app.get(
    '/api/v1/student-support-referrals',
    {
      schema: {
        ...secured,
        operationId: 'listStudentSupportReferrals',
        querystring: operationQuery,
        response: {
          200: sisProjections.studentSupportReferrals,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.referrals(
        bearerCredential(request.headers.authorization),
        request.query as {
          operationId: string;
          limit?: number;
          cursor?: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/student-support-referrals/:referralId/transitions',
    {
      schema: {
        ...secured,
        operationId: 'advanceStudentSupportReferral',
        params: recordSchemaOf({ referralId: uuidSchema }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          expectedState: referralStates,
          nextState: referralStates,
          supportPlanId: { ...uuidSchema, nullable: true },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: sisProjections.advanceStudentSupportReferral,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const params = request.params as { referralId: string };
      return service.advanceReferral(
        bearerCredential(request.headers.authorization),
        params.referralId,
        request.body as ReferralTransitionInput,
      );
    },
  );

  app.post(
    '/api/v1/student-support-plans/:planId/actions',
    {
      schema: {
        ...secured,
        operationId: 'createStudentSupportAction',
        params: recordSchemaOf({ planId: uuidSchema }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          description: reason,
          dueAt: { type: 'string', format: 'date-time', nullable: true },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: sisProjections.createStudentSupportAction, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const params = request.params as { planId: string };
      return service.createAction(
        bearerCredential(request.headers.authorization),
        params.planId,
        request.body as CreateActionInput,
      );
    },
  );

  app.get(
    '/api/v1/student-support-plans/:planId/actions',
    {
      schema: {
        ...secured,
        operationId: 'listStudentSupportActions',
        params: recordSchemaOf({ planId: uuidSchema }),
        querystring: operationQuery,
        response: {
          200: sisProjections.studentSupportActions,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const params = request.params as { planId: string };
      return service.actions(
        bearerCredential(request.headers.authorization),
        params.planId,
        request.query as {
          operationId: string;
          limit?: number;
          cursor?: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/student-support-plans/:planId/actions/:actionId/transitions',
    {
      schema: {
        ...secured,
        operationId: 'advanceStudentSupportAction',
        params: recordSchemaOf({ planId: uuidSchema, actionId: uuidSchema }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          expectedState: actionStates,
          nextState: actionStates,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: sisProjections.advanceStudentSupportAction,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const params = request.params as { planId: string; actionId: string };
      return service.advanceAction(
        bearerCredential(request.headers.authorization),
        params.planId,
        params.actionId,
        request.body as ActionTransitionInput,
      );
    },
  );

  app.post(
    '/api/v1/student-support-plans/:planId/transitions',
    {
      schema: {
        ...secured,
        operationId: 'advanceStudentSupportPlan',
        params: recordSchemaOf({ planId: uuidSchema }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          expectedState: planStates,
          nextState: planStates,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: sisProjections.advanceStudentSupportPlan,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const params = request.params as { planId: string };
      return service.advancePlan(
        bearerCredential(request.headers.authorization),
        params.planId,
        request.body as PlanTransitionInput,
      );
    },
  );
}
