import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createClassDatesService } from './class-dates-service.js';
import { acceptedClashes, clashList } from './class-schedule-routes.js';

const text = { type: 'string' } as const;
const date = { type: 'string', format: 'date' } as const;
const dateTime = { type: 'string', format: 'date-time' } as const;
const number = { type: 'integer' } as const;
const lessons = {
  type: 'array',
  items: text,
  description: 'Titles of the lessons, in order.',
} as const;
const clockTime = {
  type: 'string',
  pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
} as const;
const planKey = {
  type: 'string',
  minLength: 1,
  maxLength: 200,
  description:
    'A delivery plan of the course the class uses. Each date gets its next session that has no date yet.',
} as const;
const timezone = {
  type: 'string',
  minLength: 1,
  maxLength: 64,
  description:
    'The clock the times are on. Each date keeps them when clocks change.',
} as const;
const place = {
  type: 'string',
  enum: ['in_person', 'online', null],
  nullable: true,
  description: 'Null when the class has not said.',
} as const;
const slots = {
  type: 'array',
  minItems: 1,
  maxItems: 28,
  description:
    'The weekdays of class with their times. A weekday can have several.',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['weekday', 'startTime'],
    properties: {
      weekday: {
        type: 'integer',
        minimum: 1,
        maximum: 7,
        description: '1 for Monday to 7 for Sunday.',
      },
      startTime: clockTime,
      endTime: {
        ...clockTime,
        description:
          'Left out, a session is as long as the course plans it, or as long as it was.',
      },
      place: {
        type: 'string',
        enum: ['in_person', 'online'],
        description: 'Only for a blended class.',
      },
    },
  },
} as const;
const sessionDate = {
  date,
  startTime: { ...clockTime, description: 'One of the times in slots.' },
} as const;
const dates = {
  type: 'array',
  maxItems: 400,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['date', 'startTime'],
    properties: sessionDate,
  },
} as const;
const sessionTimes = {
  sessionId: uuidSchema,
  expectedStart: {
    ...dateTime,
    description: 'When the session was planned as it was shown.',
  },
  expectedEnd: dateTime,
} as const;
const refusals = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;

export function registerClassDateRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createClassDatesService(database);
  const params = recordSchemaOf({ classId: uuidSchema });
  const common = {
    tags: ['Instruction'],
    security: [{ bearerAuth: [] }],
  };

  app.get(
    '/api/v1/classes/:classId/date-setup',
    {
      schema: {
        ...common,
        operationId: 'getClassDateSetup',
        description:
          'The delivery plans of the course the class uses, with what has a date, and the sessions to come.',
        params,
        response: {
          200: recordSchemaOf({
            deliveryMode: text,
            plans: {
              type: 'array',
              items: recordSchemaOf({
                key: text,
                mode: text,
                sessions: {
                  type: 'array',
                  items: recordSchemaOf({
                    number,
                    title: text,
                    minutes: number,
                    lessons,
                    startsAt: {
                      ...dateTime,
                      nullable: true,
                      description: 'Null while it has no date.',
                    },
                  }),
                },
              }),
            },
            upcoming: {
              type: 'array',
              items: recordSchemaOf({
                sessionId: uuidSchema,
                title: text,
                startsAt: dateTime,
                endsAt: dateTime,
                place,
                planned: {
                  type: 'boolean',
                  description: 'It holds a session of the delivery plan.',
                },
                changeable: { type: 'boolean' },
                room: { ...text, nullable: true },
                lessons,
              }),
            },
            upcomingComplete: { type: 'boolean' },
          }),
          ...refusals,
        },
      },
    },
    (request) =>
      service.setup(
        bearerCredential(request.headers.authorization),
        request.params.classId,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/date-checks',
    {
      schema: {
        ...common,
        operationId: 'checkClassDates',
        description:
          'Every date of a request before anything changes: new sessions, or present sessions that move when sessionIds is given.',
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['slots', 'firstDate', 'timezone'],
          properties: {
            slots,
            firstDate: date,
            lastDate: date,
            sessions: {
              type: 'integer',
              minimum: 1,
              maximum: 200,
              description: 'Stop after this many sessions.',
            },
            timezone,
            skipDates: {
              ...dates,
              description: 'Dates and times that get no session.',
            },
            includeDates: {
              ...dates,
              description:
                'Dates and times on closed days that get a session anyway.',
            },
            planKey,
            sessionIds: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              uniqueItems: true,
              items: uuidSchema,
              description: 'The present sessions that move, not with planKey.',
            },
            spaceId: {
              ...uuidSchema,
              description: 'A room for the sessions that are not online.',
            },
          },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                date,
                startTime: clockTime,
                startsAt: dateTime,
                endsAt: dateTime,
                place,
                chosen: {
                  type: 'boolean',
                  description:
                    'It gets a session. A closed day does not unless it was asked for.',
                },
                problem: {
                  type: 'string',
                  nullable: true,
                  enum: [
                    'class_closed',
                    'outside_class',
                    'already_scheduled',
                    'no_teacher',
                    'no_such_time',
                    'in_the_past',
                    'staff_not_assigned',
                    'room_taken',
                    'room_too_small',
                    null,
                  ],
                  description:
                    'Why no session can be then. Null when one can. With room_taken, clashes say what holds the room.',
                },
                clashes: clashList,
                plannedSession: {
                  ...number,
                  nullable: true,
                  description: 'Its number in the delivery plan.',
                },
                title: { ...text, nullable: true },
                minutes: {
                  ...number,
                  nullable: true,
                  description: 'How long the course plans it.',
                },
                lessons,
                sessionId: { ...uuidSchema, nullable: true },
                movesFrom: { ...dateTime, nullable: true },
                movesFromEnd: { ...dateTime, nullable: true },
              }),
            },
          }),
          ...refusals,
          422: errorSchema,
        },
      },
    },
    (request) =>
      service.check(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body,
      ),
  );

  app.put(
    '/api/v1/classes/:classId/session-patterns/:patternId',
    {
      schema: {
        ...common,
        operationId: 'createClassDates',
        description:
          'Creates the sessions on these dates together, or none of them. The same request again creates nothing more.',
        params: recordSchemaOf({ classId: uuidSchema, patternId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['slots', 'dates', 'timezone'],
          properties: {
            calendarId: {
              ...uuidSchema,
              description:
                'Left out, the calendar of the school, which is made when it has none.',
            },
            title: {
              type: 'string',
              minLength: 1,
              maxLength: 250,
              description:
                'For sessions without a planned title. Left out, the title of the class.',
            },
            slots,
            dates: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['date', 'startTime'],
                properties: {
                  ...sessionDate,
                  plannedSession: {
                    ...number,
                    description:
                      'The planned session it was shown with. Another one by now refuses the request.',
                  },
                },
              },
            },
            timezone,
            planKey,
            spaceId: uuidSchema,
            acceptedClashes,
          },
        },
        response: {
          200: recordSchemaOf({
            patternId: uuidSchema,
            sessions: number,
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
      service.create(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.patternId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/date-changes',
    {
      schema: {
        ...common,
        operationId: 'changeClassDates',
        description:
          'Moves sessions that have not begun together, or none of them. Their lessons and rooms go with them.',
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['slots', 'sessions', 'timezone'],
          properties: {
            slots,
            sessions: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              items: {
                type: 'object',
                additionalProperties: false,
                required: [
                  'date',
                  'startTime',
                  'sessionId',
                  'expectedStart',
                  'expectedEnd',
                ],
                properties: { ...sessionTimes, ...sessionDate },
              },
            },
            timezone,
            acceptedClashes,
          },
        },
        response: {
          200: recordSchemaOf({ changed: number }),
          ...refusals,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    (request) =>
      service.change(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/lesson-order-checks',
    {
      schema: {
        ...common,
        operationId: 'checkClassLessonOrder',
        description:
          'Which planned session each date would hold if lessons moved along, with these sessions cancelled.',
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['cancelSessionIds'],
          properties: {
            cancelSessionIds: {
              type: 'array',
              maxItems: 200,
              uniqueItems: true,
              items: uuidSchema,
            },
          },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                plannedSession: number,
                title: text,
                lessons,
                sessionId: { ...uuidSchema, nullable: true },
                startsAt: {
                  ...dateTime,
                  nullable: true,
                  description: 'Null when no date is left for it.',
                },
                moves: { type: 'boolean' },
              }),
            },
          }),
          ...refusals,
        },
      },
    },
    (request) =>
      service.lessonOrder(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body.cancelSessionIds,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/date-cancellations',
    {
      schema: {
        ...common,
        operationId: 'cancelClassDates',
        description:
          'Cancels sessions that have not begun together. With moveLessons, planned lessons move along to the dates that remain; without sessions it only does that.',
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['sessions', 'moveLessons'],
          properties: {
            sessions: {
              type: 'array',
              maxItems: 200,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['sessionId', 'expectedStart', 'expectedEnd'],
                properties: sessionTimes,
              },
            },
            moveLessons: { type: 'boolean' },
          },
        },
        response: {
          200: recordSchemaOf({
            cancelled: number,
            lessonsMoved: number,
            withoutDate: {
              ...number,
              description: 'Planned sessions that have no date now.',
            },
          }),
          ...refusals,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    (request) =>
      service.cancel(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/staff-clashes',
    {
      schema: {
        ...common,
        operationId: 'listClassStaffClashes',
        description:
          'The sessions to come during which a person on the staff of the school is already teaching or booked.',
        params,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['personId'],
          properties: { personId: uuidSchema, from: dateTime, to: dateTime },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                sessionId: uuidSchema,
                title: text,
                startsAt: dateTime,
                endsAt: dateTime,
                otherTitle: {
                  ...text,
                  nullable: true,
                  description:
                    'The other class. Null for a booking the caller may not see.',
                },
              }),
            },
          }),
          ...refusals,
        },
      },
    },
    (request) =>
      service.staffClashes(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );
}
