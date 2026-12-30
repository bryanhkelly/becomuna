import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  idempotencyKeySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  officeCredential as credential,
  officeErrors as errors,
  officeShared as shared,
} from './school-office-schemas.js';
import {
  createSchoolLettersService,
  letterCounts,
  letterMethods,
} from './school-letters-service.js';

const text = { type: 'string' } as const;
const nullableText = { ...text, nullable: true } as const;
const count = { type: 'integer' } as const;
const day = { type: 'string', format: 'date' } as const;
const words = <N extends number>(maxLength: N) =>
  ({ type: 'string', minLength: 1, maxLength, pattern: '\\S' }) as const;
const page = {
  operationId: uuidSchema,
  limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
  offset: { type: 'integer', minimum: 0, maximum: 100000, default: 0 },
} as const;
const student = {
  enrollmentId: uuidSchema,
  learnerId: uuidSchema,
  givenName: text,
  familyName: text,
} as const;
const counts = { type: 'string', enum: letterCounts } as const;
const levelReceipt = recordSchemaOf({ levelId: uuidSchema });

export function registerAttendanceLetterRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createSchoolLettersService(database);
  app.get(
    '/api/v1/school-office/attendance-letter-levels',
    {
      schema: {
        ...shared,
        operationId: 'listAttendanceLetterLevels',
        summary: 'The days missed at which the school sends a letter',
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                levelId: uuidSchema,
                name: text,
                counts,
                days: count,
                body: text,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.levels(credential(request, reply), request.query.operationId),
  );
  app.post(
    '/api/v1/school-office/attendance-letter-levels',
    {
      schema: {
        ...shared,
        operationId: 'createAttendanceLetterLevel',
        summary: 'Add a letter for a number of days missed',
        body: recordSchemaOf({
          operationId: uuidSchema,
          name: words(80),
          counts,
          days: { type: 'integer', minimum: 1, maximum: 180 },
          body: words(4000),
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: levelReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.createLevel(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/school-office/attendance-letter-levels/:levelId/retire',
    {
      schema: {
        ...shared,
        operationId: 'retireAttendanceLetterLevel',
        summary: 'Stop using a letter; those already sent are kept',
        params: recordSchemaOf({ levelId: uuidSchema }),
        response: { 200: levelReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.retireLevel(credential(request, reply), request.params.levelId),
  );
  app.get(
    '/api/v1/school-office/attendance-letters/due',
    {
      schema: {
        ...shared,
        operationId: 'listAttendanceLettersDue',
        summary:
          'Students who reached a level this year that no letter answers yet',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: { ...page },
        },
        response: {
          200: recordSchemaOf({
            total: count,
            items: {
              type: 'array',
              items: recordSchemaOf({
                ...student,
                gradeLevel: nullableText,
                levelId: uuidSchema,
                levelName: text,
                missedDays: count,
                excusedDays: count,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.due(credential(request, reply), request.query),
  );
  app.get(
    '/api/v1/school-office/attendance-letters',
    {
      schema: {
        ...shared,
        operationId: 'listAttendanceLetters',
        summary: 'Letters sent, to whom, how and when',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: {
            ...page,
            search: { type: 'string', maxLength: 100 },
            view: { type: 'string', enum: ['all', 'not_sent'], default: 'all' },
          },
        },
        response: {
          200: recordSchemaOf({
            total: count,
            notSent: count,
            items: {
              type: 'array',
              items: recordSchemaOf({
                letterId: uuidSchema,
                ...student,
                levelName: text,
                letterDate: day,
                missedDays: count,
                excusedDays: count,
                body: text,
                deliveries: {
                  type: 'array',
                  items: recordSchemaOf({
                    deliveryId: uuidSchema,
                    method: {
                      type: 'string',
                      enum: ['account', ...letterMethods],
                    },
                    recipientName: text,
                    sentOn: day,
                  }),
                },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.letters(credential(request, reply), request.query),
  );
  app.post(
    '/api/v1/school-office/attendance-letters',
    {
      schema: {
        ...shared,
        operationId: 'sendAttendanceLetters',
        summary:
          'Send letters that are due; any no longer due are left out of the answer',
        body: recordSchemaOf({
          operationId: uuidSchema,
          letters: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: recordSchemaOf({
              enrollmentId: uuidSchema,
              levelId: uuidSchema,
            }),
          },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                letterId: uuidSchema,
                enrollmentId: uuidSchema,
                guardiansTold: count,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.send(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/school-office/attendance-letters/:letterId/deliveries',
    {
      schema: {
        ...shared,
        operationId: 'recordAttendanceLetterDelivery',
        summary: 'Record that a letter was mailed, emailed or handed over',
        params: recordSchemaOf({ letterId: uuidSchema }),
        body: recordSchemaOf({
          method: { type: 'string', enum: letterMethods },
          recipientName: words(200),
          sentOn: day,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({ deliveryId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.recordDelivery(
        credential(request, reply),
        request.params.letterId,
        request.body,
      ),
  );
  app.post(
    '/api/v1/school-office/attendance-letters/:letterId/remove',
    {
      schema: {
        ...shared,
        operationId: 'removeAttendanceLetter',
        summary: 'Take back a letter sent by mistake',
        params: recordSchemaOf({ letterId: uuidSchema }),
        body: recordSchemaOf({ reason: words(500) }),
        response: { 200: recordSchemaOf({ letterId: uuidSchema }), ...errors },
      },
    },
    async (request, reply) =>
      service.removeLetter(
        credential(request, reply),
        request.params.letterId,
        request.body.reason,
      ),
  );
  app.get(
    '/api/v1/me/attendance-letters',
    {
      schema: {
        ...shared,
        operationId: 'listMyAttendanceLetters',
        summary: 'Letters about a child whose attendance the reader may see',
        querystring: recordSchemaOf({ learnerId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                letterId: uuidSchema,
                schoolName: text,
                title: text,
                letterDate: day,
                body: text,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.mine(credential(request, reply), request.query.learnerId),
  );
}
