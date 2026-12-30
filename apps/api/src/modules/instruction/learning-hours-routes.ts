import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  collectionSchemaOf,
  errorSchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createLearningHoursService } from './learning-hours-service.js';

const dateTime = { type: 'string', format: 'date-time' } as const;
const text = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const refusals = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;

const roster = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      participantId: uuidSchema,
      learnerName: text,
      attendanceId: uuidSchema,
      attendanceState: text,
      proposedMinutes: {
        ...integer,
        nullable: true,
        description:
          'The scheduled length for a learner who was present. Null when a person must say how long.',
      },
      timeId: { ...uuidSchema, nullable: true },
      minutes: { ...integer, nullable: true },
      note: { ...text, nullable: true },
      confirmedBy: { ...text, nullable: true },
      confirmedAt: { ...dateTime, nullable: true },
      waiting: {
        type: 'boolean',
        description: 'No decision stands for the current attendance.',
      },
      mayConfirm: { type: 'boolean' },
    }),
  },
});

const entries = {
  type: 'object',
  additionalProperties: false,
  required: ['entries'],
  properties: {
    entries: {
      type: 'array',
      minItems: 1,
      maxItems: 500,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['participantId', 'attendanceId', 'minutes'],
        properties: {
          participantId: uuidSchema,
          attendanceId: uuidSchema,
          previousId: {
            ...uuidSchema,
            nullable: true,
            description: 'The decision this one replaces.',
          },
          minutes: {
            ...integer,
            minimum: 0,
            maximum: 1440,
            description: 'Zero voids the time.',
          },
          reason: { ...text, nullable: true, maxLength: 500 },
        },
      },
    },
  },
} as const;

export function registerLearningHoursRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createLearningHoursService(database);
  const path = '/api/v1/class-sessions/:occurrenceId/learning-hours';
  const params = recordSchemaOf({ occurrenceId: uuidSchema });

  app.get(
    '/api/v1/learning-hours',
    {
      schema: {
        operationId: 'listLearningHoursSessions',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['state'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: {
              ...uuidSchema,
              description:
                'Narrows the list to one operation. Without it, every session the caller may confirm in the selected organization.',
            },
            state: { type: 'string', enum: ['waiting', 'confirmed'] },
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              occurrenceId: uuidSchema,
              classTitle: text,
              startsAt: dateTime,
              endsAt: dateTime,
              siteName: { ...text, nullable: true },
              attended: integer,
              waiting: integer,
              confirmedMinutes: integer,
            }),
          ),
          ...refusals,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.sessions(
        bearerCredential(request.headers.authorization),
        request.query,
      );
    },
  );

  app.get(
    path,
    {
      schema: {
        operationId: 'getSessionLearningHours',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params,
        response: { 200: roster, ...refusals },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.roster(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
      );
    },
  );

  app.post(
    path,
    {
      schema: {
        operationId: 'confirmSessionLearningHours',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params,
        body: entries,
        response: {
          200: recordSchemaOf({ occurrenceId: uuidSchema, decisions: integer }),
          ...refusals,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.confirm(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
        request.body.entries,
      ),
  );
}
