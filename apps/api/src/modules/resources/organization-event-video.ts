import type { FastifyInstance } from 'fastify';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireSingleMutationRow } from '../../foundation/errors.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import type { NativeLiveKitBinding } from './native-livekit-account.js';
import {
  prepareNativeMeetingJoin,
  type NativeLiveKitAccountResolver,
} from './native-meeting-join.js';
import * as repository from './repository.js';

/**
 * Becomuna-hosted video for organization events (migration 0164). Every
 * command takes the calendar event id. Organizers add, remove and present;
 * invitees and registered people of a published event join. Like the
 * event's meeting link, it needs the person's own context but no workspace
 * selection, because invitees reach it from their own calendar. The
 * database decides who may do what; an unrelated person gets 404.
 */
export function createOrganizationEventVideoService(
  database: Database,
  binding: NativeLiveKitBinding | undefined,
  resolveAccount: NativeLiveKitAccountResolver = () =>
    Promise.resolve(undefined),
) {
  const configuredFor = (organizationId: string) =>
    binding?.ownerOrganizationId === organizationId.toLowerCase();

  function command<T>(
    credential: string,
    work: (
      sql: Sql,
      command: repository.EventCommand,
      actorPersonId: string,
    ) => Promise<T>,
  ) {
    // The status read calls the volatile eligibility resolver, so every
    // call runs in a read-write transaction, as for Class Sessions.
    return withCommandAttributionBoundary(
      database,
      credential,
      false,
      (sql, principal) =>
        work(
          sql,
          { sessionId: principal.sessionId, digest: principal.digest },
          principal.actorPersonId,
        ),
    );
  }

  async function readStatus(
    sql: Sql,
    eventCommand: repository.EventCommand,
    eventId: string,
  ) {
    const row = (
      await repository.organizationEventMeetingStatus(
        sql,
        eventCommand,
        eventId,
      )
    ).rows[0];
    if (!row) {
      throw new ApiError(404, 'not_found', 'The resource was not found.');
    }
    return row;
  }

  return {
    status(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const row = await readStatus(sql, eventCommand, eventId);
        return {
          eventId,
          meetingKind: row.meeting_kind,
          canJoin: row.can_join,
          canManage: row.can_manage,
          nativeAvailable:
            row.native_available && configuredFor(row.organization_id),
          startsAt: new Date(row.starts_at).toISOString(),
          endsAt: new Date(row.ends_at).toISOString(),
        };
      });
    },

    add(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        // The status read conceals the event from unrelated people and names
        // its organization; the provisioning command decides the rest.
        const status = await readStatus(sql, eventCommand, eventId);
        if (!configuredFor(status.organization_id)) {
          throw new ApiError(
            503,
            'unavailable',
            'Online video is not available for this organization.',
          );
        }
        const result = await repository.provisionOrganizationEventNativeMeeting(
          sql,
          eventCommand,
          eventId,
        );
        const { id: associationId } = requireSingleMutationRow(result.rows);
        return { eventId, associationId };
      });
    },

    remove(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const result = await repository.detachOrganizationEventNativeMeeting(
          sql,
          eventCommand,
          eventId,
        );
        const { id: associationId } = requireSingleMutationRow(result.rows);
        return { eventId, associationId };
      });
    },

    join(credential: string, eventId: string, idempotencyKey: string) {
      return command(credential, async (sql, eventCommand, actorPersonId) => {
        const requestId = deterministicId([
          'native-event-meeting-join',
          actorPersonId,
          eventId,
          idempotencyKey,
        ]);
        const result =
          await repository.authorizeOrganizationEventNativeMeetingJoin(
            sql,
            eventCommand,
            eventId,
            requestId,
          );
        // An unavailable provider aborts the transaction rather than commit
        // a connection for a credential that was never issued.
        return prepareNativeMeetingJoin(
          requireSingleMutationRow(result.rows),
          actorPersonId,
          resolveAccount,
        );
      });
    },
  };
}

const record = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const security = [{ bearerAuth: [] }];
const tags = ['Resources'];
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
};
const event = record({ eventId: uuidSchema });
const changeSchema = record({
  eventId: uuidSchema,
  associationId: uuidSchema,
});

/** Organization event video routes. Every route is registered; without the
 * hosting binding, adding and joining answer 503. */
export function registerOrganizationEventVideoRoutes(
  app: FastifyInstance,
  database: Database,
  binding: NativeLiveKitBinding | undefined,
  resolveAccount: NativeLiveKitAccountResolver | undefined,
): void {
  const service = createOrganizationEventVideoService(
    database,
    binding,
    resolveAccount,
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/v1/me/calendar/events/:eventId/video',
    {
      schema: {
        operationId: 'getEventVideo',
        tags,
        security,
        params: event,
        response: {
          200: record({
            eventId: uuidSchema,
            meetingKind: {
              type: 'string',
              enum: ['none', 'external', 'native'],
            },
            canJoin: { type: 'boolean' },
            canManage: { type: 'boolean' },
            nativeAvailable: { type: 'boolean' },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.status(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      );
    },
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/v1/me/calendar/events/:eventId/video',
    {
      schema: {
        operationId: 'addEventVideo',
        tags,
        security,
        params: event,
        response: { 200: changeSchema, ...errors },
      },
    },
    async (request) =>
      service.add(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      ),
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/v1/me/calendar/events/:eventId/video/removal',
    {
      schema: {
        operationId: 'removeEventVideo',
        tags,
        security,
        params: event,
        response: { 200: changeSchema, ...errors },
      },
    },
    async (request) =>
      service.remove(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      ),
  );

  app.post<{
    Params: { eventId: string };
    Body: { idempotencyKey: string };
  }>(
    '/api/v1/me/calendar/events/:eventId/video/join',
    {
      schema: {
        operationId: 'joinEventVideo',
        tags,
        security,
        params: event,
        body: record({ idempotencyKey: idempotencyKeySchema }),
        response: {
          200: record({
            connectionId: uuidSchema,
            participation: {
              type: 'string',
              enum: ['viewer', 'participant', 'presenter'],
            },
            serverUrl: { type: 'string' },
            participantToken: { type: 'string' },
            expiresAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      reply.header('Referrer-Policy', 'no-referrer');
      return service.join(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
        request.body.idempotencyKey,
      );
    },
  );
}
