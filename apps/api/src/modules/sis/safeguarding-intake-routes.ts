import type { FastifyInstance } from 'fastify';
import { readRequestSelection } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  createSafeguardingIntakeService,
  type ObservationInput,
  type TransitionInput,
  type TriageInput,
} from './safeguarding-intake-service.js';

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const secured = { tags: ['SIS'], security: [{ bearerAuth: [] }] };
const timestamp = { type: 'string', format: 'date-time' } as const;
const receiptProperties = {
  reportId: uuidSchema,
  receivedAt: timestamp,
  state: { type: 'string', enum: ['received'] },
} as const;
const receipt = recordSchemaOf(receiptProperties);
const intake = collectionSchemaOf(
  recordSchemaOf({
    ...receiptProperties,
    report: { type: 'object', additionalProperties: true },
  }),
);
const collectionQuery = {
  ...pageQuerySchema,
  required: ['operationId'],
  properties: { ...pageQuerySchema.properties, operationId: uuidSchema },
} as const;
const reason = { type: 'string', minLength: 1, maxLength: 4000 } as const;
const triageProperties = {
  operationId: uuidSchema,
  reason,
  idempotencyKey: idempotencyKeySchema,
} as const;
const caseStates = {
  type: 'string',
  enum: ['open', 'triaged', 'investigating', 'resolved', 'closed'],
} as const;

interface IntakeQuery {
  operationId: string;
  limit?: number;
  cursor?: string;
}

/** Do not register until the migration and the operational release gate
 * are accepted. These are the canonical SIS route definitions, not an
 * alternate API or a mock reporting endpoint.
 */
export function registerSafeguardingIntakeRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createSafeguardingIntakeService(database);
  app.post(
    '/api/v1/safeguarding-reports',
    {
      schema: {
        ...secured,
        operationId: 'submitSafeguardingObservation',
        body: recordSchemaOf({
          operationId: uuidSchema,
          personId: uuidSchema,
          contextKind: {
            type: 'string',
            enum: ['self', 'guardian', 'class', 'session'],
          },
          contextId: { ...uuidSchema, nullable: true },
          observedAt: timestamp,
          category: {
            type: 'string',
            enum: [
              'bullying',
              'harassment',
              'violence',
              'abuse_neglect',
              'welfare',
              'medical_danger',
              'other',
            ],
          },
          source: {
            type: 'string',
            enum: ['observed', 'disclosed', 'reported', 'unknown'],
          },
          observation: { type: 'string', minLength: 1, maxLength: 12000 },
          actionTaken: reason,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: receipt, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.submit(
        bearerCredential(request.headers.authorization),
        request.body as ObservationInput,
        readRequestSelection(request.headers).siteId,
      );
    },
  );
  app.get(
    '/api/v1/safeguarding-reports/:reportId/receipt',
    {
      schema: {
        ...secured,
        operationId: 'readSafeguardingReceipt',
        params: recordSchemaOf({ reportId: uuidSchema }),
        response: { 200: receipt, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.receipt(
        bearerCredential(request.headers.authorization),
        (request.params as { reportId: string }).reportId,
      );
    },
  );
  app.get(
    '/api/v1/safeguarding-intake',
    {
      schema: {
        ...secured,
        operationId: 'listSafeguardingIntake',
        querystring: collectionQuery,
        response: { 200: intake, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.queue(
        bearerCredential(request.headers.authorization),
        request.query as IntakeQuery,
        readRequestSelection(request.headers).siteId,
      );
    },
  );
  app.post(
    '/api/v1/safeguarding-reports/:reportId/triage',
    {
      schema: {
        ...secured,
        operationId: 'triageSafeguardingObservation',
        params: recordSchemaOf({ reportId: uuidSchema }),
        body: recordSchemaOf(triageProperties),
        response: {
          200: recordSchemaOf({
            caseId: uuidSchema,
            state: { type: 'string', enum: ['triaged'] },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.triage(
        bearerCredential(request.headers.authorization),
        (request.params as { reportId: string }).reportId,
        request.body as TriageInput,
        readRequestSelection(request.headers).siteId,
      );
    },
  );
  app.get(
    '/api/v1/safeguarding-cases/:caseId/intake',
    {
      schema: {
        ...secured,
        operationId: 'readSafeguardingCaseIntake',
        params: recordSchemaOf({ caseId: uuidSchema }),
        querystring: collectionQuery,
        response: { 200: intake, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.caseIntake(
        bearerCredential(request.headers.authorization),
        (request.params as { caseId: string }).caseId,
        request.query as IntakeQuery,
        readRequestSelection(request.headers).siteId,
      );
    },
  );
  app.post(
    '/api/v1/safeguarding-cases/:caseId/transitions',
    {
      schema: {
        ...secured,
        operationId: 'advanceSafeguardingCase',
        params: recordSchemaOf({ caseId: uuidSchema }),
        body: recordSchemaOf({
          ...triageProperties,
          expectedState: caseStates,
          nextState: caseStates,
        }),
        response: {
          200: recordSchemaOf({
            caseId: uuidSchema,
            eventId: uuidSchema,
            state: caseStates,
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.transition(
        bearerCredential(request.headers.authorization),
        (request.params as { caseId: string }).caseId,
        request.body as TransitionInput,
        readRequestSelection(request.headers).siteId,
      );
    },
  );
}
