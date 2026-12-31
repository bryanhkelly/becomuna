import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createClassScheduleService } from './class-schedule-service.js';

const dateTime = { type: 'string', format: 'date-time' } as const;
const text = { type: 'string' } as const;
const refusals = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;

export const clashList = {
  type: 'array',
  items: recordSchemaOf({
    key: {
      ...text,
      description: 'Names this clash when it is accepted.',
    },
    kind: { type: 'string', enum: ['staff', 'closure', 'room'] },
    personName: {
      ...text,
      nullable: true,
      description: 'The teacher who is already teaching or booked.',
    },
    title: {
      ...text,
      nullable: true,
      description:
        'The other class, the closure or what holds the room. Null for a booking the caller may not see.',
    },
    startsAt: { ...dateTime, nullable: true },
    endsAt: { ...dateTime, nullable: true },
    timezone: { ...text, nullable: true },
  }),
} as const;

/** The clashes a person has seen and goes ahead with. */
export const acceptedClashes = {
  type: 'array',
  maxItems: 1000,
  uniqueItems: true,
  items: { type: 'string', minLength: 1, maxLength: 64 },
  description:
    'Keys of the clashes the caller has seen and accepts. A clash that is not named refuses the request; accepted ones are recorded.',
} as const;

export function registerClassScheduleRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createClassScheduleService(database);
  const params = recordSchemaOf({ classId: uuidSchema });

  app.get(
    '/api/v1/classes/:classId/schedule-check',
    {
      schema: {
        operationId: 'checkClassSessionTime',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['startsAt', 'endsAt'],
          properties: {
            startsAt: dateTime,
            endsAt: dateTime,
            occurrenceId: {
              ...uuidSchema,
              description: 'The session being moved.',
            },
          },
        },
        response: {
          200: recordSchemaOf({ clashes: clashList }),
          ...refusals,
          422: errorSchema,
        },
      },
    },
    (request) =>
      service.check(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );
}
