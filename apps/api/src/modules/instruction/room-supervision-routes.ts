import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireMutationReceipt } from '../../foundation/errors.js';
import {
  errorSchema,
  idempotencyKeySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const text = { type: 'string' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const nullable = <T extends object>(schema: T) =>
  ({ ...schema, nullable: true }) as const;
const shared = { tags: ['Instruction'], security: [{ bearerAuth: [] }] };
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const placementParams = recordSchemaOf({
  organizationId: uuidSchema,
  operationId: uuidSchema,
  assignmentId: uuidSchema,
});

type Placement = {
  organizationId: string;
  operationId: string;
  assignmentId: string;
};
interface PlacementRow {
  assignment_id: string;
  operation_id: string;
  operation_name: string;
  approved: boolean;
  approved_until: Date | null;
  approved_by: string | null;
  clearance: string | null;
  blocker: 'self' | 'minor' | 'role' | 'clearance' | null;
  clearances: {
    qualificationId: string;
    title: string;
    validTo: string | null;
  }[];
}

function credential(request: FastifyRequest, reply: FastifyReply) {
  reply.header('Cache-Control', 'private, no-store');
  return bearerCredential(request.headers.authorization);
}

function session(principal: Principal, path: Placement) {
  return [
    principal.sessionId,
    principal.digest,
    path.organizationId,
    path.operationId,
    path.assignmentId,
  ];
}

/** Who may supervise rooms. The database decides who may approve whom, on
 * which clearance; an approval is what assigning and checking in to a room
 * require. */
export function registerRoomSupervisionRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  app.get(
    '/api/v1/organizations/:organizationId/people/:personId/room-supervision',
    {
      schema: {
        ...shared,
        operationId: 'getPersonRoomSupervision',
        params: recordSchemaOf({
          organizationId: uuidSchema,
          personId: uuidSchema,
        }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                assignmentId: uuidSchema,
                operationId: uuidSchema,
                operationName: text,
                approved: { type: 'boolean' },
                approvedUntil: nullable(timestamp),
                approvedBy: nullable(text),
                clearance: nullable(text),
                /** What stops this manager approving them now. */
                blocker: nullable({
                  type: 'string',
                  enum: ['self', 'minor', 'role', 'clearance', null],
                }),
                clearances: {
                  type: 'array',
                  items: recordSchemaOf({
                    qualificationId: uuidSchema,
                    title: text,
                    validTo: nullable(timestamp),
                  }),
                },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      withActor(
        database,
        credential(request, reply),
        true,
        async (sql, principal) => {
          const { organizationId, personId } = request.params;
          const result = await sql.query<PlacementRow>(
            'SELECT * FROM becomuna_auth.person_room_supervision($1,$2,$3,$4)',
            [principal.sessionId, principal.digest, organizationId, personId],
          );
          return {
            items: result.rows.map((row) => ({
              assignmentId: row.assignment_id,
              operationId: row.operation_id,
              operationName: row.operation_name,
              approved: row.approved,
              approvedUntil: row.approved_until?.toISOString() ?? null,
              approvedBy: row.approved_by,
              clearance: row.clearance,
              blocker: row.blocker,
              clearances: row.clearances.map((item) => ({
                ...item,
                validTo: item.validTo
                  ? new Date(item.validTo).toISOString()
                  : null,
              })),
            })),
          };
        },
      ),
  );
  app.put(
    '/api/v1/organizations/:organizationId/operations/:operationId/staff-assignments/:assignmentId/room-supervision',
    {
      schema: {
        ...shared,
        operationId: 'approveRoomSupervisor',
        params: placementParams,
        body: recordSchemaOf({
          qualificationId: uuidSchema,
          /** Ends sooner when the clearance does. */
          validTo: timestamp,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({ decisionId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      withActor(
        database,
        credential(request, reply),
        false,
        async (sql, principal) => {
          const { params, body } = request;
          const decisionId = deterministicId([
            'room-supervision',
            principal.actorPersonId,
            params.assignmentId,
            body.idempotencyKey,
          ]);
          const result = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.approve_room_supervisor($1,$2,$3,$4,$5,$6,$7,$8) AS id',
            [
              ...session(principal, params),
              decisionId,
              body.qualificationId,
              body.validTo,
            ],
          );
          requireMutationReceipt(result.rows[0]?.id, decisionId);
          return { decisionId };
        },
      ),
  );
  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/staff-assignments/:assignmentId/room-supervision/withdrawal',
    {
      schema: {
        ...shared,
        operationId: 'withdrawRoomSupervisor',
        params: placementParams,
        body: recordSchemaOf({
          reason: { type: 'string', minLength: 1, maxLength: 500 },
        }),
        response: {
          /** On duty: still supervising a room until someone takes over. */
          200: recordSchemaOf({ onDuty: { type: 'boolean' } }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      withActor(
        database,
        credential(request, reply),
        false,
        async (sql, principal) => {
          const result = await sql.query<{ on_duty: boolean }>(
            'SELECT becomuna_auth.withdraw_room_supervisor($1,$2,$3,$4,$5,$6) AS on_duty',
            [...session(principal, request.params), request.body.reason],
          );
          return { onDuty: result.rows[0]?.on_duty === true };
        },
      ),
  );
}
