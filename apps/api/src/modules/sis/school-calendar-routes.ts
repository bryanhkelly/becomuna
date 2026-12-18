import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { createSchoolCalendarService } from './school-calendar-service.js';

const date = { type: 'string', format: 'date' } as const;
const closureKind = {
  type: 'string',
  enum: ['holiday', 'weather', 'staff_day', 'other'],
} as const;

const schoolCalendarProjection = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    parentId: { ...uuidSchema, nullable: true },
    kind: {
      type: 'string',
      enum: ['year', 'term', 'grading_period', 'closure'],
    },
    name: { type: 'string' },
    closureKind: { ...closureKind, nullable: true },
    startsOn: date,
    endsOn: date,
    cancelledSessions: { type: 'integer', nullable: true },
    withdrawnAt: { type: 'string', format: 'date-time', nullable: true },
  }),
);

const closureParams = {
  type: 'object',
  additionalProperties: false,
  required: ['closureId'],
  properties: { closureId: uuidSchema },
} as const;

const commandErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;

export function registerSchoolCalendarRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createSchoolCalendarService(database);
  app.get(
    '/api/v1/school-calendar',
    {
      schema: {
        operationId: 'listSchoolCalendar',
        tags: ['SIS'],
        summary: 'Years, terms, grading periods and closures of an operation',
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'from', 'to'],
          properties: { operationId: uuidSchema, from: date, to: date },
        },
        response: {
          200: schoolCalendarProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.schoolCalendar(
        bearerCredential(request.headers.authorization),
        request.query as { operationId: string; from: string; to: string },
      );
    },
  );
  app.put(
    '/api/v1/school-closures/:closureId',
    {
      schema: {
        operationId: 'declareSchoolClosure',
        tags: ['SIS'],
        summary:
          'Declare days with no classes and cancel the class sessions in them',
        security: [{ bearerAuth: [] }],
        params: closureParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'name',
            'kind',
            'startsOn',
            'endsOn',
            'timezone',
          ],
          properties: {
            operationId: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 120 },
            kind: closureKind,
            startsOn: date,
            endsOn: date,
            timezone: { type: 'string', minLength: 1, maxLength: 100 },
          },
        },
        response: {
          200: recordSchemaOf({
            closureId: uuidSchema,
            cancelledSessions: { type: 'integer' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.declareClosure(
        bearerCredential(request.headers.authorization),
        (request.params as { closureId: string }).closureId,
        request.body as {
          operationId: string;
          name: string;
          kind: 'holiday' | 'weather' | 'staff_day' | 'other';
          startsOn: string;
          endsOn: string;
          timezone: string;
        },
      ),
  );
  app.post(
    '/api/v1/school-closures/:closureId/withdrawal',
    {
      schema: {
        operationId: 'withdrawSchoolClosure',
        tags: ['SIS'],
        summary: 'Withdraw a closure; cancelled class sessions stay cancelled',
        security: [{ bearerAuth: [] }],
        params: closureParams,
        response: {
          200: recordSchemaOf({
            closureId: uuidSchema,
            withdrawnAt: { type: 'string', format: 'date-time' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.withdrawClosure(
        bearerCredential(request.headers.authorization),
        (request.params as { closureId: string }).closureId,
      ),
  );
}
