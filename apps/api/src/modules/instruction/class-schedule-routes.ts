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

const clashList = {
  type: 'array',
  items: recordSchemaOf({
    key: {
      ...text,
      description: 'Names this clash when it is accepted.',
    },
    kind: { type: 'string', enum: ['staff', 'closure'] },
    personName: {
      ...text,
      nullable: true,
      description: 'The teacher who is already teaching or booked.',
    },
    title: {
      ...text,
      nullable: true,
      description:
        'The other class or the closure. Null for a booking the caller may not see.',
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

const date = { type: 'string', format: 'date' } as const;
const clockTime = {
  type: 'string',
  pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
} as const;
const patternTimes = {
  firstDate: date,
  lastDate: date,
  startTime: clockTime,
  endTime: clockTime,
  timezone: {
    type: 'string',
    minLength: 1,
    maxLength: 64,
    description:
      'The clock the times are on. Each date keeps them when clocks change.',
  },
} as const;
const patternRequired = [
  'weekdays',
  'firstDate',
  'lastDate',
  'startTime',
  'endTime',
  'timezone',
] as const;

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

  app.get(
    '/api/v1/classes/:classId/session-pattern-check',
    {
      schema: {
        operationId: 'checkClassSessionPattern',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: patternRequired,
          properties: {
            weekdays: {
              type: 'string',
              pattern: '^[1-7](,[1-7]){0,6}$',
              description:
                'Days of the week, 1 for Monday to 7 for Sunday, such as "2,4".',
            },
            ...patternTimes,
          },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                date,
                startsAt: dateTime,
                endsAt: dateTime,
                problem: {
                  type: 'string',
                  nullable: true,
                  enum: [
                    'class_closed',
                    'outside_class',
                    'already_scheduled',
                    'no_teacher',
                    'no_such_time',
                    null,
                  ],
                  description:
                    'Why no session can be placed on this date. Null when one can.',
                },
                clashes: clashList,
              }),
            },
          }),
          ...refusals,
          422: errorSchema,
        },
      },
    },
    (request) =>
      service.patternDates(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.put(
    '/api/v1/classes/:classId/session-patterns/:patternId',
    {
      schema: {
        operationId: 'createClassSessionPattern',
        tags: ['Instruction'],
        description:
          'Creates the sessions of a weekly pattern together, or none of them. The same request again creates nothing more.',
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ classId: uuidSchema, patternId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['calendarId', 'title', ...patternRequired],
          properties: {
            calendarId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 250 },
            weekdays: {
              type: 'array',
              minItems: 1,
              maxItems: 7,
              uniqueItems: true,
              items: { type: 'integer', minimum: 1, maximum: 7 },
            },
            ...patternTimes,
            skipDates: {
              type: 'array',
              maxItems: 366,
              uniqueItems: true,
              items: date,
              description: 'Dates of the pattern that get no session.',
            },
            acceptedClashes,
          },
        },
        response: {
          200: recordSchemaOf({
            patternId: uuidSchema,
            sessions: { type: 'integer' },
            repeated: {
              type: 'boolean',
              description: 'The sessions were already created before.',
            },
          }),
          ...refusals,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    (request) =>
      service.createPattern(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.patternId,
        request.body,
      ),
  );
}
