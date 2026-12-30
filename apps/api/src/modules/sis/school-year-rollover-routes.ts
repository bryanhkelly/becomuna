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
  createSchoolYearRolloverService,
  rolloverActions,
  undoProblems,
} from './school-year-rollover-service.js';

const text = { type: 'string' } as const;
const bool = { type: 'boolean' } as const;
const count = { type: 'integer' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const years = {
  operationId: uuidSchema,
  fromYearId: uuidSchema,
  toYearId: uuidSchema,
} as const;
const grade = {
  type: 'string',
  minLength: 1,
  maxLength: 40,
  pattern: '\\S',
} as const;

export function registerSchoolYearRolloverRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createSchoolYearRolloverService(database);
  app.get(
    '/api/v1/school-year-rollovers/preview',
    {
      schema: {
        ...shared,
        operationId: 'previewSchoolYearRollover',
        summary: 'Every student a year-end rollover would move',
        querystring: recordSchemaOf(years),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                enrollmentId: uuidSchema,
                learnerId: uuidSchema,
                givenName: text,
                familyName: text,
                studentNumber: text,
                programName: text,
                gradeLevel: text,
                /** Already has a grade for the next year. */
                alreadyPlaced: bool,
                /** Classes to finish before the student can graduate. */
                openClasses: count,
                graduationApproved: bool,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.preview(credential(request, reply), request.query),
  );
  app.get(
    '/api/v1/school-year-rollovers',
    {
      schema: {
        ...shared,
        operationId: 'listSchoolYearRollovers',
        summary: 'Past year-end rollovers, newest first',
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                rolloverId: uuidSchema,
                recordedAt: timestamp,
                recordedByName: text,
                fromYear: text,
                toYear: text,
                promoted: count,
                retained: count,
                graduated: count,
                undoneAt: { ...timestamp, nullable: true },
                /** Why it cannot be undone now; null when it can. */
                undoProblem: {
                  type: 'string',
                  enum: [...undoProblems, null],
                  nullable: true,
                },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.list(credential(request, reply), request.query.operationId),
  );
  app.post(
    '/api/v1/school-year-rollovers',
    {
      // Up to 5,000 students at about 200 bytes each.
      bodyLimit: 2 * 1024 * 1024,
      schema: {
        ...shared,
        operationId: 'recordSchoolYearRollover',
        summary: 'Promote, retain or graduate the listed students, or none',
        body: recordSchemaOf({
          ...years,
          entries: {
            type: 'array',
            minItems: 1,
            maxItems: 5000,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['enrollmentId', 'gradeLevel', 'action'],
              properties: {
                enrollmentId: uuidSchema,
                /** The grade the caller saw; refused if it has changed. */
                gradeLevel: text,
                action: { type: 'string', enum: rolloverActions },
                /** Needed to promote. */
                toGradeLevel: grade,
              },
            },
          },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({ rolloverId: uuidSchema, students: count }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.record(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/school-year-rollovers/:rolloverId/undo',
    {
      schema: {
        ...shared,
        operationId: 'undoSchoolYearRollover',
        summary: 'Put every student of a rollover back as they were',
        params: recordSchemaOf({ rolloverId: uuidSchema }),
        response: {
          200: recordSchemaOf({ rolloverId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.undo(credential(request, reply), request.params.rolloverId),
  );
}
