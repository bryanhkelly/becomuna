import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  withAttributedPrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  requireMutationReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { requireInstructionResourceWorkspace } from './service.js';

const text = { type: 'string' } as const;
const count = { type: 'integer', minimum: 0 } as const;
const flag = { type: 'boolean' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const nullable = <T extends object>(schema: T) =>
  ({ ...schema, nullable: true }) as const;
const listOf = <T extends object>(items: T) =>
  ({ type: 'array', items }) as const;
const reason = { type: 'string', minLength: 1, maxLength: 500 } as const;
const shared = {
  tags: ['Instruction'],
  security: [{ bearerAuth: [] }],
};
const refusals = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;
const commandRefusals = {
  ...refusals,
  409: errorSchema,
  422: errorSchema,
} as const;
const occurrenceParams = recordSchemaOf({ occurrenceId: uuidSchema });

const connection = {
  type: 'string',
  enum: ['connected', 'unstable', 'lost', 'not_used'],
} as const;
const equipment = { type: 'string', enum: ['working', 'problem'] } as const;

/** A person's report. Nothing here is measured from a call. */
const reported = <T extends object>(state: T) =>
  nullable(
    recordSchemaOf({
      state,
      reportedBy: text,
      reportedAt: timestamp,
      /** Older than 15 minutes when it was read. */
      old: flag,
    }),
  );

const overviewSchema = recordSchemaOf({
  occurrenceId: uuidSchema,
  classId: uuidSchema,
  title: text,
  state: text,
  deliveryMode: text,
  startsAt: timestamp,
  endsAt: timestamp,
  timezone: text,
  readAt: timestamp,
  runId: nullable(uuidSchema),
  running: flag,
  /** A lead sees every room, and whoever runs a room sees their own. */
  role: { type: 'string', enum: ['lead', 'room'] },
  /** The actor is on the session's teaching staff. */
  teaches: flag,
  canPlaceStaff: flag,
  /** False when it is too early or too late to show a room its learners. */
  learnersShown: flag,
  explanationNeeded: flag,
  attendanceOpen: flag,
  lead: listOf(text),
  rooms: listOf(
    recordSchemaOf({
      spaceId: uuidSchema,
      name: text,
      siteName: text,
      capacity: nullable({ type: 'integer' }),
      expected: count,
      /** False for someone who only schedules; the two counts are then 0. */
      attendanceShown: flag,
      marked: count,
      present: count,
      staff: listOf(
        recordSchemaOf({
          id: uuidSchema,
          personId: uuidSchema,
          name: text,
          isActor: flag,
          /** When this page was last open on their device. */
          lastContactAt: nullable(timestamp),
          recentlySeen: flag,
        }),
      ),
      connection: reported(connection),
      equipment: reported(equipment),
      helpAskedAt: nullable(timestamp),
    }),
  ),
  learners: listOf(
    recordSchemaOf({
      classEnrollmentId: uuidSchema,
      participantId: nullable(uuidSchema),
      personId: uuidSchema,
      name: text,
      /** Null with `placed` for a learner who joins online. */
      spaceId: nullable(uuidSchema),
      placed: flag,
      canMark: flag,
      attendance: nullable(
        recordSchemaOf({ revisionId: uuidSchema, state: text }),
      ),
    }),
  ),
  /** Learners counted above whose names the actor may not read. */
  unnamedLearners: count,
  /** The latest 50. */
  updates: listOf(
    recordSchemaOf({
      id: uuidSchema,
      at: timestamp,
      spaceId: nullable(uuidSchema),
      by: text,
      connection: nullable(text),
      equipment: nullable(text),
      needsHelp: nullable(flag),
      note: nullable(text),
    }),
  ),
  /** The latest 20 activities of the run, with the answers of each room. */
  activities: listOf(
    recordSchemaOf({
      id: uuidSchema,
      title: text,
      body: text,
      options: listOf(text),
      releasedAt: timestamp,
      closedAt: nullable(timestamp),
      places: listOf(
        recordSchemaOf({
          spaceId: nullable(uuidSchema),
          expected: count,
          answered: count,
          counts: listOf(count),
        }),
      ),
    }),
  ),
});

interface Reported {
  reportedAt: string;
}
interface Overview {
  startsAt: string;
  endsAt: string;
  readAt: string;
  rooms: {
    connection: Reported | null;
    equipment: Reported | null;
    helpAskedAt: string | null;
    staff: { lastContactAt: string | null }[];
  }[];
  updates: { at: string }[];
  activities: { releasedAt: string; closedAt: string | null }[];
}

const instant = (value: string) => new Date(value).toISOString();
const instantOrNull = (value: string | null) => (value ? instant(value) : null);
const report = (value: Reported | null) =>
  value && { ...value, reportedAt: instant(value.reportedAt) };

function overviewDto(value: Overview) {
  return {
    ...value,
    startsAt: instant(value.startsAt),
    endsAt: instant(value.endsAt),
    readAt: instant(value.readAt),
    rooms: value.rooms.map((room) => ({
      ...room,
      connection: report(room.connection),
      equipment: report(room.equipment),
      helpAskedAt: instantOrNull(room.helpAskedAt),
      staff: room.staff.map((person) => ({
        ...person,
        lastContactAt: instantOrNull(person.lastContactAt),
      })),
    })),
    updates: value.updates.map((item) => ({ ...item, at: instant(item.at) })),
    activities: value.activities.map((item) => ({
      ...item,
      releasedAt: instant(item.releasedAt),
      closedAt: instantOrNull(item.closedAt),
    })),
  };
}

type Sql = Parameters<Parameters<typeof withAttributedPrincipal>[3]>[0];

/** Runs work on one class session the actor's workspace may reach. */
export function onSession<T>(
  database: Database,
  request: FastifyRequest,
  reply: FastifyReply,
  occurrenceId: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
): Promise<T> {
  reply.header('Cache-Control', 'private, no-store');
  return withAttributedPrincipal(
    database,
    bearerCredential(request.headers.authorization),
    readOnly,
    async (sql, principal) => {
      await requireInstructionResourceWorkspace(
        sql,
        principal,
        'occurrence',
        occurrenceId,
      );
      return work(sql, principal);
    },
  );
}

/** The rooms of one class session: who runs each, who sits where, and what the
 * room last reported. The database decides who leads the session, who runs
 * which room and who may take a room. */
export function registerSessionRoomRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();

  app.get(
    '/api/v1/class-sessions/:occurrenceId/rooms',
    {
      schema: {
        ...shared,
        operationId: 'getSessionRooms',
        params: occurrenceParams,
        response: { 200: overviewSchema, ...refusals },
      },
    },
    (request, reply) =>
      onSession(
        database,
        request,
        reply,
        request.params.occurrenceId,
        true,
        async (sql) => {
          const { rows } = await sql.query<{ overview: Overview | null }>(
            'SELECT becomuna_auth.session_room_overview($1) AS overview',
            [request.params.occurrenceId],
          );
          const { overview } = requireVisibleResult(
            rows.filter((row) => row.overview !== null),
          );
          return overviewDto(overview as Overview) as never;
        },
      ),
  );

  app.get(
    '/api/v1/class-sessions/:occurrenceId/room-staff-choices',
    {
      schema: {
        ...shared,
        operationId: 'listSessionRoomStaffChoices',
        params: occurrenceParams,
        response: {
          200: recordSchemaOf({
            items: listOf(
              recordSchemaOf({
                personId: uuidSchema,
                name: text,
                /** Booked for something else at this time. */
                busy: flag,
                /** Needs a room supervision approval for this class first. */
                needsApproval: flag,
              }),
            ),
            complete: flag,
          }),
          ...refusals,
        },
      },
    },
    (request, reply) =>
      onSession(
        database,
        request,
        reply,
        request.params.occurrenceId,
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            person_id: string;
            person_name: string;
            busy: boolean;
            needs_approval: boolean;
          }>('SELECT * FROM becomuna_auth.session_room_staff_choices($1)', [
            request.params.occurrenceId,
          ]);
          return {
            items: rows.slice(0, 200).map((row) => ({
              personId: row.person_id,
              name: row.person_name,
              busy: row.busy,
              needsApproval: row.needs_approval,
            })),
            complete: rows.length <= 200,
          };
        },
      ),
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/room-staff',
    {
      schema: {
        ...shared,
        operationId: 'placeSessionRoomStaff',
        params: occurrenceParams,
        body: recordSchemaOf(
          {
            placementId: uuidSchema,
            spaceId: uuidSchema,
            personId: uuidSchema,
            replaces: {
              ...uuidSchema,
              description: 'The placement this person takes over.',
            },
            reason: { ...reason, description: 'Needed when replacing.' },
            acceptBusy: {
              ...flag,
              description: 'Go ahead although the person is booked then.',
            },
            laterSessions: {
              ...flag,
              description:
                'Do the same in the later sessions of the class in this room.',
            },
          },
          ['replaces', 'reason', 'acceptBusy', 'laterSessions'],
        ),
        response: {
          200: recordSchemaOf({
            placementId: uuidSchema,
            /** Null when the same request was already carried out. */
            laterPlaced: nullable(count),
            laterLeft: nullable(count),
          }),
          ...commandRefusals,
        },
      },
    },
    (request, reply) => {
      const { occurrenceId } = request.params;
      const { body } = request;
      return onSession(
        database,
        request,
        reply,
        occurrenceId,
        false,
        async (sql, principal) => {
          const { rows } = await sql.query<{
            placement_id: string;
            later_placed: number | null;
            later_left: number | null;
          }>(
            'SELECT * FROM becomuna_auth.place_session_room_staff($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
            [
              principal.sessionId,
              principal.digest,
              body.placementId,
              occurrenceId,
              body.spaceId,
              body.personId,
              body.replaces ?? null,
              body.reason ?? null,
              body.acceptBusy ?? false,
              body.laterSessions ?? false,
            ],
          );
          const placed = requireVisibleResult(rows);
          requireMutationReceipt(placed.placement_id, body.placementId);
          return {
            placementId: placed.placement_id,
            laterPlaced: placed.later_placed,
            laterLeft: placed.later_left,
          };
        },
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/room-staff/:placementId/end',
    {
      schema: {
        ...shared,
        operationId: 'endSessionRoomStaff',
        params: recordSchemaOf({
          occurrenceId: uuidSchema,
          placementId: uuidSchema,
        }),
        body: recordSchemaOf({ reason }),
        response: {
          200: recordSchemaOf({ placementId: uuidSchema }),
          ...commandRefusals,
        },
      },
    },
    (request, reply) => {
      const { occurrenceId, placementId } = request.params;
      return onSession(
        database,
        request,
        reply,
        occurrenceId,
        false,
        async (sql, principal) => {
          const { rows } = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.end_session_room_staff($1,$2,$3,$4,$5) AS id',
            [
              principal.sessionId,
              principal.digest,
              occurrenceId,
              placementId,
              request.body.reason,
            ],
          );
          return {
            placementId: requireMutationReceipt(rows[0]?.id, placementId),
          };
        },
      );
    },
  );

  app.put(
    '/api/v1/class-sessions/:occurrenceId/learner-rooms',
    {
      schema: {
        ...shared,
        operationId: 'placeSessionLearners',
        params: occurrenceParams,
        body: recordSchemaOf({
          /** Null for learners who join online. */
          spaceId: nullable(uuidSchema),
          classEnrollmentIds: {
            type: 'array',
            minItems: 1,
            maxItems: 500,
            uniqueItems: true,
            items: uuidSchema,
          },
        }),
        response: {
          200: recordSchemaOf({ placed: count }),
          ...commandRefusals,
        },
      },
    },
    (request, reply) => {
      const { occurrenceId } = request.params;
      return onSession(
        database,
        request,
        reply,
        occurrenceId,
        false,
        async (sql, principal) => {
          const { rows } = await sql.query<{ placed: number }>(
            'SELECT becomuna_auth.place_session_learners($1,$2,$3,$4,$5) AS placed',
            [
              principal.sessionId,
              principal.digest,
              occurrenceId,
              request.body.spaceId,
              request.body.classEnrollmentIds,
            ],
          );
          return { placed: requireVisibleResult(rows).placed };
        },
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/room-updates',
    {
      schema: {
        ...shared,
        operationId: 'postSessionRoomUpdate',
        params: occurrenceParams,
        body: {
          ...recordSchemaOf(
            {
              updateId: uuidSchema,
              /** Null for a note to every room, from whoever leads. */
              spaceId: nullable(uuidSchema),
              connection,
              equipment,
              needsHelp: flag,
              note: { type: 'string', minLength: 1, maxLength: 1000 },
            },
            ['connection', 'equipment', 'needsHelp', 'note'],
          ),
          minProperties: 3,
        },
        response: {
          200: recordSchemaOf({ updateId: uuidSchema }),
          ...commandRefusals,
        },
      },
    },
    (request, reply) => {
      const { occurrenceId } = request.params;
      const { body } = request;
      return onSession(
        database,
        request,
        reply,
        occurrenceId,
        false,
        async (sql, principal) => {
          const { rows } = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.post_session_room_update($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
            [
              principal.sessionId,
              principal.digest,
              body.updateId,
              occurrenceId,
              body.spaceId,
              body.connection ?? null,
              body.equipment ?? null,
              body.needsHelp ?? null,
              body.note ?? null,
            ],
          );
          return {
            updateId: requireMutationReceipt(rows[0]?.id, body.updateId),
          };
        },
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/room-contact',
    {
      schema: {
        ...shared,
        operationId: 'recordSessionRoomContact',
        description:
          'The page of a room is open on the device of whoever runs it. It says nothing about a call.',
        params: occurrenceParams,
        response: {
          200: recordSchemaOf({ contactAt: timestamp }),
          ...commandRefusals,
        },
      },
    },
    (request, reply) => {
      const { occurrenceId } = request.params;
      return onSession(
        database,
        request,
        reply,
        occurrenceId,
        false,
        async (sql, principal) => {
          const { rows } = await sql.query<{ contact_at: Date }>(
            'SELECT becomuna_auth.touch_session_room($1,$2,$3) AS contact_at',
            [principal.sessionId, principal.digest, occurrenceId],
          );
          return {
            contactAt: requireVisibleResult(rows).contact_at.toISOString(),
          };
        },
      );
    },
  );
}
