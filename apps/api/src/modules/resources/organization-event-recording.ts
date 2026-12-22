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
import {
  createLiveKitEgressService,
  LiveKitEgressError,
  type LiveKitEgressService,
} from '../../foundation/livekit-egress.js';
import {
  createRecordingStorage,
  type RecordingStorage,
} from '../../foundation/recording-storage.js';
import type { NativeLiveKitBinding } from './native-livekit-account.js';
import * as repository from './repository.js';

const downloadSeconds = 300;

function count(value: string | number | null): number | null {
  if (value === null) return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

/**
 * Recording an organization event's Becomuna-hosted video (migration 0174).
 * Only organizers start, stop, list and download recordings; everyone who
 * may join the meeting can read whether it is being recorded, so the room
 * tells them. LiveKit Egress uploads the file to the deployment's recording
 * storage. A start or stop the provider refuses rolls back with the
 * transaction, so Becomuna never records what the provider did not accept.
 * Without recording storage, nobody can record (503).
 */
export function createOrganizationEventRecordingService(
  database: Database,
  binding: NativeLiveKitBinding | undefined,
  egress: LiveKitEgressService | undefined = binding?.recording
    ? createLiveKitEgressService(binding.configuration)
    : undefined,
  storage: RecordingStorage | undefined = binding?.recording
    ? createRecordingStorage(binding.recording)
    : undefined,
) {
  function command<T>(
    credential: string,
    work: (
      sql: Sql,
      command: repository.EventCommand,
      actorPersonId: string,
    ) => Promise<T>,
  ) {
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

  function unavailable(): never {
    throw new ApiError(
      503,
      'unavailable',
      'Recording is not available for this organization.',
    );
  }

  /** The provider refused or could not be reached. */
  function providerFailure(error: unknown): never {
    if (error instanceof LiveKitEgressError) {
      throw new ApiError(
        503,
        'unavailable',
        'The video service could not change the recording. Try again.',
      );
    }
    throw error;
  }

  return {
    status(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const row = (
          await repository.organizationEventRecordingState(
            sql,
            eventCommand,
            eventId,
          )
        ).rows[0];
        if (!row) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return {
          eventId,
          recording: row.recording,
          canRecord: row.can_record && egress !== undefined,
        };
      });
    },

    start(credential: string, eventId: string, idempotencyKey: string) {
      return command(credential, async (sql, eventCommand, actorPersonId) => {
        if (!egress || !storage) unavailable();
        const recordingId = deterministicId([
          'native-event-recording',
          actorPersonId,
          eventId,
          idempotencyKey,
        ]);
        const begun = requireSingleMutationRow(
          (
            await repository.beginOrganizationEventRecording(
              sql,
              eventCommand,
              eventId,
              recordingId,
            )
          ).rows,
        );
        // A replay of a command the provider already accepted.
        if (begun.state !== 'starting') {
          return { eventId, recordingId, state: begun.state };
        }
        const egressId = await egress
          .startRoomRecording(
            begun.provider_room_name,
            begun.object_key,
            storage.egressUpload(),
          )
          .catch(providerFailure);
        await repository.confirmOrganizationEventRecording(
          sql,
          eventCommand,
          eventId,
          recordingId,
          egressId,
        );
        return { eventId, recordingId, state: 'recording' as const };
      });
    },

    stop(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const row = (
          await repository.stopOrganizationEventRecording(
            sql,
            eventCommand,
            eventId,
          )
        ).rows[0];
        if (row?.egress_id) {
          if (!egress) unavailable();
          await egress.stopEgress(row.egress_id).catch(providerFailure);
        }
        return { eventId, stopped: row !== undefined };
      });
    },

    list(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const rows = (
          await repository.organizationEventRecordings(
            sql,
            eventCommand,
            eventId,
          )
        ).rows;
        return {
          items: rows.map((row) => ({
            recordingId: row.recording_id,
            state: row.state,
            startedBy: row.started_by_name,
            requestedAt: row.requested_at.toISOString(),
            endedAt: row.ended_at?.toISOString() ?? null,
            durationMs: count(row.duration_ms),
            sizeBytes: count(row.size_bytes),
            expiresAt: row.expires_at?.toISOString() ?? null,
            failure: row.failure,
          })),
        };
      });
    },

    download(credential: string, eventId: string, recordingId: string) {
      return command(credential, async (sql, eventCommand) => {
        if (!storage) unavailable();
        const { object_key: key } = requireSingleMutationRow(
          (
            await repository.authorizeOrganizationEventRecordingDownload(
              sql,
              eventCommand,
              eventId,
              recordingId,
            )
          ).rows,
        );
        return {
          url: storage.downloadUrl(key, 'Meeting recording', downloadSeconds),
          expiresInSeconds: downloadSeconds,
        };
      });
    },
  };
}

const record = (properties: Record<string, unknown>) => ({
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
const recordingState = {
  type: 'string',
  enum: ['starting', 'recording', 'stopping', 'available', 'failed', 'expired'],
};
const nullableInteger = { type: ['integer', 'null'], minimum: 0 };
const nullableTime = { type: ['string', 'null'], format: 'date-time' };

/** Organization event recording routes; all registered, answering 503
 * where recording storage is not configured. */
export function registerOrganizationEventRecordingRoutes(
  app: FastifyInstance,
  database: Database,
  binding: NativeLiveKitBinding | undefined,
): void {
  const service = createOrganizationEventRecordingService(database, binding);
  const base = '/api/v1/me/calendar/events/:eventId/video';

  app.get<{ Params: { eventId: string } }>(
    `${base}/recording`,
    {
      schema: {
        operationId: 'getEventVideoRecording',
        tags,
        security,
        params: event,
        response: {
          200: record({
            eventId: uuidSchema,
            recording: { type: 'boolean' },
            canRecord: { type: 'boolean' },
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

  app.post<{ Params: { eventId: string }; Body: { idempotencyKey: string } }>(
    `${base}/recording`,
    {
      schema: {
        operationId: 'startEventVideoRecording',
        tags,
        security,
        params: event,
        body: record({ idempotencyKey: idempotencyKeySchema }),
        response: {
          200: record({
            eventId: uuidSchema,
            recordingId: uuidSchema,
            state: recordingState,
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.start(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
        request.body.idempotencyKey,
      ),
  );

  app.post<{ Params: { eventId: string } }>(
    `${base}/recording/stop`,
    {
      schema: {
        operationId: 'stopEventVideoRecording',
        tags,
        security,
        params: event,
        response: {
          200: record({ eventId: uuidSchema, stopped: { type: 'boolean' } }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.stop(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      ),
  );

  app.get<{ Params: { eventId: string } }>(
    `${base}/recordings`,
    {
      schema: {
        operationId: 'listEventVideoRecordings',
        tags,
        security,
        params: event,
        response: {
          200: record({
            items: {
              type: 'array',
              items: record({
                recordingId: uuidSchema,
                state: recordingState,
                startedBy: { type: 'string' },
                requestedAt: { type: 'string', format: 'date-time' },
                endedAt: nullableTime,
                durationMs: nullableInteger,
                sizeBytes: nullableInteger,
                expiresAt: nullableTime,
                failure: { type: ['string', 'null'] },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.list(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      );
    },
  );

  app.post<{ Params: { eventId: string; recordingId: string } }>(
    `${base}/recordings/:recordingId/download`,
    {
      schema: {
        operationId: 'downloadEventVideoRecording',
        tags,
        security,
        params: record({ eventId: uuidSchema, recordingId: uuidSchema }),
        response: {
          200: record({
            url: { type: 'string' },
            expiresInSeconds: { type: 'integer', minimum: 1 },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      reply.header('Referrer-Policy', 'no-referrer');
      return service.download(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
        request.params.recordingId,
      );
    },
  );
}
