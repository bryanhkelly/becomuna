import type { FastifyInstance } from 'fastify';
import { awardTimeZones } from '../../foundation/award-time-zones.js';
import { awardTimeZone } from './contracts.js';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireVisibleResult } from '../../foundation/errors.js';
import {
  errorSchema,
  instant,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/**
 * A learner's own workspace: their classes, dates, work and awards at every
 * school in one read, and where they last were in each class.
 */

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  422: errorSchema,
} as const;
const security = [{ bearerAuth: [] }];
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const moment = { type: 'string', format: 'date-time' } as const;
const nullableMoment = { ...moment, nullable: true } as const;
const count = { type: 'integer', minimum: 0 } as const;
const minutes = {
  type: 'number',
  minimum: 0,
  description:
    'Learning time a school confirmed and still stands by. Study time that nobody confirmed is not in it.',
} as const;
const zone = {
  type: 'string',
  description: 'The time zone the class, session or due date belongs to.',
} as const;

const nullable = <const T extends object>(schema: T) =>
  ({ ...schema, nullable: true }) as const;

const activity = {
  activityId: uuidSchema,
  title: text,
  lessonTitle: text,
  unitTitle: text,
} as const;

const learningClass = recordSchemaOf({
  classId: uuidSchema,
  classEnrollmentId: uuidSchema,
  enrollmentId: uuidSchema,
  title: text,
  organizationId: uuidSchema,
  organizationName: text,
  programTitle: text,
  state: {
    type: 'string',
    enum: [
      'pending',
      'active',
      'withdrawn',
      'transferred',
      'completed',
      'cancelled',
    ],
  },
  creditMode: text,
  deliveryMode: text,
  startsAt: nullableMoment,
  endsAt: nullableMoment,
  timezone: zone,
  activityCount: count,
  completedActivityCount: count,
  confirmedMinutes: minutes,
  nextActivity: {
    ...nullable(recordSchemaOf(activity)),
    description:
      'What to open to go on: the unfinished activity they were last in, or the next unfinished one. Null when the class cannot be studied now or nothing is left.',
  },
  lastActivity: nullable(recordSchemaOf({ ...activity, at: moment })),
  lastAssignment: nullable(
    recordSchemaOf({
      assignmentId: uuidSchema,
      title: text,
      at: moment,
      open: { type: 'boolean', description: 'It still has to be handed in.' },
    }),
  ),
  lastAssessment: {
    ...nullable(
      recordSchemaOf({
        administrationId: uuidSchema,
        title: text,
        at: moment,
      }),
    ),
    description:
      'The quiz they started, can still finish and worked on last. Null when there is none.',
  },
  nextSession: nullable(
    recordSchemaOf({ startsAt: moment, endsAt: moment, timezone: zone }),
  ),
});

const work = recordSchemaOf({
  kind: { type: 'string', enum: ['assignment', 'assessment'] },
  id: uuidSchema,
  classId: uuidSchema,
  title: text,
  classTitle: text,
  organizationName: text,
  need: {
    type: 'string',
    enum: ['due', 'started', 'past_due', 'missing', 'returned', 'reopened'],
    description:
      'past_due: late but still inside the class’s grace days. returned: sent back by the teacher. reopened: opened again for this learner.',
  },
  overdue: { type: 'boolean' },
  dueAt: nullableMoment,
  timezone: zone,
});

const session = recordSchemaOf({
  id: uuidSchema,
  classId: uuidSchema,
  title: text,
  classTitle: text,
  organizationName: text,
  deliveryMode: text,
  startsAt: moment,
  endsAt: moment,
  timezone: zone,
});

const award = recordSchemaOf({
  issuanceId: uuidSchema,
  title: nullableText,
  kind: text,
  issuerName: nullableText,
  issuedAt: moment,
  expiresAt: nullableMoment,
  timeZone: awardTimeZone,
});

const summarySchema = recordSchemaOf({
  totals: {
    ...recordSchemaOf({
      classes: count,
      active: count,
      completed: count,
      overdue: count,
      work: count,
      sessions: count,
      awards: count,
      confirmedMinutes: minutes,
    }),
    description:
      'Everything there is, in every class: work missed in the last year or due in the next, sessions in the next year, and all valid awards. A list below that is shorter than its total holds the first of them.',
  },
  classes: {
    type: 'array',
    description:
      'One entry for each class, however often they were placed in it: current classes first, at most 100.',
    items: learningClass,
  },
  work: {
    type: 'array',
    description:
      'What they still have to hand in or take, overdue first, then the soonest, at most 20.',
    items: work,
  },
  sessions: {
    type: 'array',
    description: 'Their next class sessions, at most 10.',
    items: session,
  },
  awards: {
    type: 'array',
    description:
      'The latest certificates and badges that are valid, at most 6.',
    items: award,
  },
});

type Class = {
  classId: string;
  classEnrollmentId: string;
  enrollmentId: string;
  title: string;
  organizationId: string;
  organizationName: string;
  programTitle: string;
  state:
    | 'pending'
    | 'active'
    | 'withdrawn'
    | 'transferred'
    | 'completed'
    | 'cancelled';
  creditMode: string;
  deliveryMode: string;
  startsAt: string | null;
  endsAt: string | null;
  timezone: string;
  activityCount: number;
  completedActivityCount: number;
  confirmedMinutes: string;
  nextActivity: Activity | null;
  lastActivity: (Activity & { at: string }) | null;
  lastAssignment: {
    assignmentId: string;
    title: string;
    at: string;
    open: boolean;
  } | null;
  /** Absent until the database has 0316. */
  lastAssessment?: {
    administrationId: string;
    title: string;
    at: string;
  } | null;
  nextSession: { startsAt: string; endsAt: string; timezone: string } | null;
};
type Activity = {
  activityId: string;
  title: string;
  lessonTitle: string;
  unitTitle: string;
};
type Summary = {
  totals: Record<
    | 'classes'
    | 'active'
    | 'completed'
    | 'overdue'
    | 'work'
    | 'sessions'
    | 'awards',
    number
  > & { confirmedMinutes: string };
  classes: Class[];
  work: {
    kind: 'assignment' | 'assessment';
    id: string;
    classId: string;
    title: string;
    classTitle: string;
    organizationName: string;
    need: 'due' | 'started' | 'past_due' | 'missing' | 'returned' | 'reopened';
    overdue: boolean;
    dueAt: string | null;
    timezone: string;
  }[];
  sessions: {
    id: string;
    classId: string;
    title: string;
    classTitle: string;
    organizationName: string;
    deliveryMode: string;
    startsAt: string;
    endsAt: string;
    timezone: string;
  }[];
  awards: {
    issuanceId: string;
    title: string | null;
    kind: string;
    issuerName: string | null;
    issuedAt: string;
    expiresAt: string | null;
  }[];
};

// The summary is one JSON document, so its moments arrive as text.
const at = (value: string) => instant(new Date(value));
const maybeAt = (value: string | null) => (value === null ? null : at(value));

function summaryView(row: Summary, zones: ReadonlyMap<string, string>) {
  return {
    totals: {
      ...row.totals,
      confirmedMinutes: Number(row.totals.confirmedMinutes),
    },
    classes: row.classes.map((item) => ({
      ...item,
      startsAt: maybeAt(item.startsAt),
      endsAt: maybeAt(item.endsAt),
      confirmedMinutes: Number(item.confirmedMinutes),
      lastActivity: item.lastActivity && {
        ...item.lastActivity,
        at: at(item.lastActivity.at),
      },
      lastAssignment: item.lastAssignment && {
        ...item.lastAssignment,
        at: at(item.lastAssignment.at),
      },
      lastAssessment: item.lastAssessment
        ? { ...item.lastAssessment, at: at(item.lastAssessment.at) }
        : null,
      nextSession: item.nextSession && {
        ...item.nextSession,
        startsAt: at(item.nextSession.startsAt),
        endsAt: at(item.nextSession.endsAt),
      },
    })),
    work: row.work.map((item) => ({ ...item, dueAt: maybeAt(item.dueAt) })),
    sessions: row.sessions.map((item) => ({
      ...item,
      startsAt: at(item.startsAt),
      endsAt: at(item.endsAt),
    })),
    awards: row.awards.map((item) => ({
      ...item,
      issuedAt: at(item.issuedAt),
      expiresAt: maybeAt(item.expiresAt),
      timeZone: zones.get(item.issuanceId) ?? null,
    })),
  };
}

/** The signed-in person's learning, as My Learning shows it. */
export function readMyLearning(database: Database, credential: string) {
  return withCommandAttributionBoundary(
    database,
    credential,
    true,
    async (sql, principal) => {
      const { summary } = requireVisibleResult(
        (
          await sql.query<{ summary: Summary }>(
            'SELECT becomuna_auth.my_learning_summary($1, $2) AS summary',
            [principal.sessionId, principal.digest],
          )
        ).rows,
      );
      return summaryView(
        summary,
        await awardTimeZones(
          sql,
          summary.awards.map((item) => item.issuanceId),
        ),
      );
    },
  );
}

export function registerMyLearningRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();

  app.get(
    '/api/v1/me/learning',
    {
      schema: {
        operationId: 'getMyLearning',
        tags: ['Learning'],
        security,
        description:
          'The signed-in person’s learning at every school in one read: their classes and where to go on in each, what is due or overdue, the next sessions, valid awards and confirmed learning time. It ignores the selected workspace. Program progress comes from listMyProgramPathways.',
        response: { 200: summarySchema, ...errors },
      },
    },
    (request) =>
      readMyLearning(database, bearerCredential(request.headers.authorization)),
  );

  app.put(
    '/api/v1/classes/:classId/learning-position',
    {
      schema: {
        operationId: 'saveMyLearningPosition',
        tags: ['Learning'],
        security,
        description:
          'Remembers the lesson activity or assignment the signed-in learner opened in a class they are in, so they can go on from it on any device. Only they can read it, and it is not evidence of study or completion.',
        params: recordSchemaOf({ classId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'id'],
          properties: {
            kind: { type: 'string', enum: ['activity', 'assignment'] },
            id: uuidSchema,
          },
        } as const,
        response: {
          200: recordSchemaOf({ saved: { type: 'boolean' } }),
          ...errors,
        },
      },
    },
    (request) =>
      withCommandAttributionBoundary(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const { kind, id } = request.body;
          return requireVisibleResult(
            (
              await sql.query<{ saved: boolean }>(
                'SELECT becomuna_auth.record_learning_position($1, $2, $3, $4, $5) AS saved',
                [
                  principal.sessionId,
                  principal.digest,
                  request.params.classId,
                  kind === 'activity' ? id : null,
                  kind === 'assignment' ? id : null,
                ],
              )
            ).rows,
          );
        },
      ),
  );
}
