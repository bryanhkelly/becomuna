import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { requireMutationReceipt } from '../../foundation/errors.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { onSession } from './session-room-routes.js';

const text = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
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

/** Who teaches one class session, and a session held without a connection. The
 * staff of the class are not changed. */
export function registerSessionStaffRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();

  app.get(
    '/api/v1/class-sessions/:occurrenceId/teaching-staff',
    {
      schema: {
        ...shared,
        operationId: 'listSessionTeachingStaff',
        params: occurrenceParams,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                personId: uuidSchema,
                name: text,
                role: text,
                /** The colleague they replace in this session. */
                inPlaceOf: { ...text, nullable: true },
                arrangedAt: { ...timestamp, nullable: true },
                /** The actor may arrange a substitute for them. */
                canReplace: flag,
              }),
            },
          }),
          ...refusals,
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
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            person_id: string;
            person_name: string;
            role: string;
            in_place_of: string | null;
            arranged_at: Date | null;
            can_change: boolean;
          }>('SELECT * FROM becomuna_auth.session_teaching_staff($1)', [
            occurrenceId,
          ]);
          return {
            items: rows.map((row) => ({
              personId: row.person_id,
              name: row.person_name,
              role: row.role,
              inPlaceOf: row.in_place_of,
              arrangedAt: row.arranged_at?.toISOString() ?? null,
              canReplace: row.can_change,
            })),
          };
        },
      );
    },
  );

  app.get(
    '/api/v1/class-sessions/:occurrenceId/substitute-choices',
    {
      schema: {
        ...shared,
        operationId: 'listSessionSubstituteChoices',
        params: occurrenceParams,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                personId: uuidSchema,
                name: text,
                /** Booked for something else at this time. */
                busy: flag,
              }),
            },
            complete: flag,
          }),
          ...refusals,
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
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            person_id: string;
            person_name: string;
            busy: boolean;
          }>('SELECT * FROM becomuna_auth.session_substitute_choices($1)', [
            occurrenceId,
          ]);
          return {
            items: rows.slice(0, 200).map((row) => ({
              personId: row.person_id,
              name: row.person_name,
              busy: row.busy,
            })),
            complete: rows.length <= 200,
          };
        },
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/substitutions',
    {
      schema: {
        ...shared,
        operationId: 'substituteSessionStaff',
        params: occurrenceParams,
        body: recordSchemaOf(
          {
            substitutionId: uuidSchema,
            outgoingId: uuidSchema,
            incomingId: uuidSchema,
            reason,
            acceptBusy: {
              ...flag,
              description: 'Go ahead although the person is booked then.',
            },
          },
          ['acceptBusy'],
        ),
        response: {
          200: recordSchemaOf({ substitutionId: uuidSchema }),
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
            'SELECT becomuna_auth.substitute_session_staff($1,$2,$3,$4,$5,$6,$7,$8) AS id',
            [
              principal.sessionId,
              principal.digest,
              body.substitutionId,
              occurrenceId,
              body.outgoingId,
              body.incomingId,
              body.reason,
              body.acceptBusy ?? false,
            ],
          );
          return {
            substitutionId: requireMutationReceipt(
              rows[0]?.id,
              body.substitutionId,
            ),
          };
        },
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/held-record',
    {
      schema: {
        ...shared,
        operationId: 'recordHeldSession',
        description:
          'Records a session that took place but was never opened, for example because the internet was down. Attendance is taken afterwards.',
        params: occurrenceParams,
        body: recordSchemaOf({
          runId: uuidSchema,
          startedAt: timestamp,
          endedAt: timestamp,
          reason,
        }),
        response: {
          200: recordSchemaOf({ runId: uuidSchema }),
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
            'SELECT becomuna_auth.record_held_session($1,$2,$3,$4,$5,$6,$7) AS id',
            [
              principal.sessionId,
              principal.digest,
              body.runId,
              occurrenceId,
              body.startedAt,
              body.endedAt,
              body.reason,
            ],
          );
          return { runId: requireMutationReceipt(rows[0]?.id, body.runId) };
        },
      );
    },
  );
}
