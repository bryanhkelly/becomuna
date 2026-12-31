import type { FastifyInstance } from 'fastify';
import {
  classInWorkspace,
  classScope,
  withAttributedPrincipal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireVisibleResult } from '../../foundation/errors.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const text = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const count = { type: 'integer', minimum: 0 } as const;
const measures = {
  learners: count,
  /** Learner places over the counted sessions. */
  expected: count,
  marked: count,
  present: count,
  /** Questions put to the learners who were there, and answered by them. */
  asked: count,
  answered: count,
  /** Learners in the average, which is the gradebook's percentage so far. */
  graded: count,
  averagePercent: { type: 'number', nullable: true },
} as const;

interface Measures {
  learners: number;
  expected: number;
  marked: number;
  present: number;
  asked: number;
  answered: number;
  graded: number;
  averagePercent: number | null;
}

interface ClassRoomMeasures {
  sessions: number;
  complete: boolean;
  gradesShown: boolean;
  overall: Measures;
  rooms: (Measures & {
    spaceId: string | null;
    place: 'room' | 'online' | 'unknown';
    name: string | null;
    siteName: string | null;
    sessions: number;
    connectionTrouble: number;
    equipmentTrouble: number;
    helpCalls: number;
  })[];
}

/** How each room of a class is doing, for the teachers of that class. */
export function registerClassRoomMeasures(
  server: FastifyInstance,
  database: Database,
): void {
  server.withTypeProvider<SchemaTypes>().get(
    '/api/v1/classes/:classId/room-measures',
    {
      schema: {
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        operationId: 'getClassRoomMeasures',
        params: recordSchemaOf({ classId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            /** Finished sessions that count: the latest 40. */
            sessions: count,
            complete: flag,
            gradesShown: flag,
            overall: recordSchemaOf(measures),
            rooms: {
              type: 'array',
              items: recordSchemaOf({
                spaceId: { ...uuidSchema, nullable: true },
                place: { type: 'string', enum: ['room', 'online', 'unknown'] },
                name: { ...text, nullable: true },
                siteName: { ...text, nullable: true },
                sessions: count,
                ...measures,
                /** Sessions in which staff in the room reported this. */
                connectionTrouble: count,
                equipmentTrouble: count,
                helpCalls: count,
              }),
            },
          }),
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const { classId } = request.params;
      return withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql, principal) => {
          const scope = await classScope(sql, classId);
          if (!scope || !classInWorkspace(principal, scope))
            return requireVisibleResult<ClassRoomMeasures>([]);
          const { rows } = await sql.query<{
            measures: ClassRoomMeasures | null;
          }>('SELECT becomuna_auth.class_room_measures($1) AS measures', [
            classId,
          ]);
          return requireVisibleResult(
            rows.flatMap((row) => row.measures ?? []),
          );
        },
      );
    },
  );
}
