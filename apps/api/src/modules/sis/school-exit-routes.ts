import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { exitReasons } from '../../foundation/exit-reasons.js';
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
import { createSchoolLettersService } from './school-letters-service.js';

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
const standardReason = { type: 'string', enum: exitReasons } as const;
const codeReceipt = recordSchemaOf({ codeId: uuidSchema });

export function registerSchoolExitRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createSchoolLettersService(database);
  app.get(
    '/api/v1/school-office/exit-codes',
    {
      schema: {
        ...shared,
        operationId: 'listExitCodes',
        summary: "The school's own codes for why a student left",
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                codeId: uuidSchema,
                code: text,
                name: text,
                standardReason,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.codes(credential(request, reply), request.query.operationId),
  );
  app.post(
    '/api/v1/school-office/exit-codes',
    {
      schema: {
        ...shared,
        operationId: 'createExitCode',
        summary: 'Add a state code and the standard reason it means',
        body: recordSchemaOf({
          operationId: uuidSchema,
          code: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9.-]{0,9}$' },
          name: words(120),
          standardReason,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: codeReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.createCode(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/school-office/exit-codes/:codeId/retire',
    {
      schema: {
        ...shared,
        operationId: 'retireExitCode',
        summary: 'Stop offering a state code; students who left keep it',
        params: recordSchemaOf({ codeId: uuidSchema }),
        response: { 200: codeReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.retireCode(credential(request, reply), request.params.codeId),
  );
  app.get(
    '/api/v1/school-office/exits',
    {
      schema: {
        ...shared,
        operationId: 'listSchoolExits',
        summary: 'Students who left in a period, and why',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'from', 'to'],
          properties: {
            ...page,
            from: day,
            to: day,
            view: {
              type: 'string',
              enum: ['all', 'needs_reason'],
              default: 'all',
            },
          },
        },
        response: {
          200: recordSchemaOf({
            total: count,
            needsReason: count,
            items: {
              type: 'array',
              items: recordSchemaOf({
                ...student,
                gradeLevel: nullableText,
                programName: text,
                leftOn: day,
                kind: { type: 'string', enum: ['withdrawn', 'transferred'] },
                standardReason: { ...standardReason, nullable: true },
                code: nullableText,
                codeName: nullableText,
                destination: nullableText,
                needsReason: { type: 'boolean' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.exits(credential(request, reply), request.query),
  );
}
