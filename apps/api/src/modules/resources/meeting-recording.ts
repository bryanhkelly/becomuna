import type { FastifyInstance } from 'fastify';
import {
  requireResourceInWorkspace,
  withAttributedPrincipal,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireSingleMutationRow } from '../../foundation/errors.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
  recordSchemaOf as record,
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
import type { SchemaTypes } from '../../foundation/schema-types.js';

const downloadSeconds = 300;

function count(value: string | number | null): number | null {
  if (value === null) return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

type Target = repository.RecordingTarget;
type Work<T> = (
  sql: Sql,
  command: repository.EventCommand,
  actorPersonId: string,
  target: Target,
) => Promise<T>;
/** Runs work for one meeting as the caller sees it. */
export type RecordingScope = <T>(
  credential: string,
  subjectId: string,
  work: Work<T>,
) => Promise<T>;

/** Organization events and appointments: the person's own context, no
 * workspace selection, as their video commands. */
export function personalRecordingScope(
  database: Database,
  kind: 'event' | 'appointment',
): RecordingScope {
  return (credential, subjectId, work) =>
    withCommandAttributionBoundary(
      database,
      credential,
      false,
      (sql, principal) =>
        work(
          sql,
          { sessionId: principal.sessionId, digest: principal.digest },
          principal.actorPersonId,
          {
            kind,
            subjectId,
            organizationId: null,
            operationId: null,
            siteId: null,
          },
        ),
    );
}

/** Class Sessions: in the workspace the caller selected, as the session's
 * other video commands. */
export function sessionRecordingScope(database: Database): RecordingScope {
  return (credential, occurrenceId, work) =>
    withAttributedPrincipal(
      database,
      credential,
      false,
      async (sql, principal) => {
        const scope = (await repository.occurrenceScope(sql, occurrenceId))
          .rows[0];
        requireResourceInWorkspace(principal, scope, { participants: true });
        return work(
          sql,
          { sessionId: principal.sessionId, digest: principal.digest },
          principal.actorPersonId,
          {
            kind: 'session',
            subjectId: occurrenceId,
            organizationId: scope.organization_id,
            operationId: scope.operation_id,
            siteId: principal.workspace.selectedSiteId,
          },
        );
      },
    );
}

/**
 * Recording Becomuna-hosted video (migration 0174): organization events,
 * appointments and Class Sessions, of the whole meeting or of its host only
 * (an event's meeting host, an appointment's owner; in a Class Session, the
 * person recording, who may not record the whole session). Only the people who may record a meeting
 * (event organizers, the appointment's owner, a Class Session's managers)
 * start, stop, list and download its recordings; everyone who may join can
 * read whether it is being recorded, so the room tells them. LiveKit Egress
 * uploads the file to the deployment's recording storage. A start or stop the
 * provider refuses rolls back with the transaction, so Becomuna never records
 * what the provider did not accept. Without recording storage, or for a room
 * on another hosted account, nobody can record (503).
 */
export function createMeetingRecordingService(
  scope: RecordingScope,
  binding: NativeLiveKitBinding | undefined,
  egress: LiveKitEgressService | undefined = binding?.recording
    ? createLiveKitEgressService(binding.configuration)
    : undefined,
  storage: RecordingStorage | undefined = binding?.recording
    ? createRecordingStorage(binding.recording)
    : undefined,
) {
  function unavailable(): never {
    throw new ApiError(
      503,
      'unavailable',
      'Recording is not available for this meeting.',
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
    status(credential: string, subjectId: string) {
      return scope(
        credential,
        subjectId,
        async (sql, command, _actor, target) => {
          const row = (
            await repository.meetingRecordingState(sql, command, target)
          ).rows[0];
          if (!row) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const canRecord = row.can_record && egress !== undefined;
          return {
            recording: row.recording,
            mode: row.mode,
            canRecord,
            canRecordMeeting: canRecord && row.room_allowed,
            host: row.host_name,
          };
        },
      );
    },

    start(
      credential: string,
      subjectId: string,
      idempotencyKey: string,
      mode: repository.RecordingMode,
    ) {
      return scope(
        credential,
        subjectId,
        async (sql, command, actor, target) => {
          if (!egress || !storage || !binding) unavailable();
          const recordingId = deterministicId([
            'native-meeting-recording',
            actor,
            target.kind,
            subjectId,
            mode,
            idempotencyKey,
          ]);
          const begun = requireSingleMutationRow(
            (
              await repository.beginMeetingRecording(
                sql,
                command,
                target,
                recordingId,
                mode,
              )
            ).rows,
          );
          // A replay of a command the provider already accepted.
          if (begun.state !== 'starting') {
            return { recordingId, state: begun.state };
          }
          // Egress can only record rooms of the hosted account it calls.
          if (
            begun.provider_connection_id.toLowerCase() !==
            binding.providerConnectionId
          ) {
            unavailable();
          }
          const upload = storage.egressUpload();
          const started =
            begun.mode === 'host' && begun.provider_identity
              ? egress.startParticipantRecording(
                  begun.provider_room_name,
                  begun.provider_identity,
                  begun.object_key,
                  upload,
                )
              : egress.startRoomRecording(
                  begun.provider_room_name,
                  begun.object_key,
                  upload,
                );
          const egressId = await started.catch(providerFailure);
          try {
            await repository.confirmMeetingRecording(
              sql,
              command,
              recordingId,
              egressId,
            );
          } catch (error) {
            // The start rolls back, so the provider must not keep recording
            // a meeting Becomuna has no record of.
            await egress.stopEgress(egressId).catch(() => undefined);
            throw error;
          }
          return { recordingId, state: 'recording' as const };
        },
      );
    },

    stop(credential: string, subjectId: string) {
      return scope(
        credential,
        subjectId,
        async (sql, command, _actor, target) => {
          const row = (
            await repository.stopMeetingRecording(sql, command, target)
          ).rows[0];
          if (row?.egress_id) {
            if (!egress) unavailable();
            await egress.stopEgress(row.egress_id).catch(providerFailure);
          }
          return { stopped: row !== undefined };
        },
      );
    },

    list(credential: string, subjectId: string) {
      return scope(
        credential,
        subjectId,
        async (sql, command, _actor, target) => {
          const rows = (
            await repository.meetingRecordings(sql, command, target)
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
              mode: row.mode,
              recorded: row.recorded_name,
            })),
          };
        },
      );
    },

    download(credential: string, subjectId: string, recordingId: string) {
      return scope(
        credential,
        subjectId,
        async (sql, command, _actor, target) => {
          if (!storage) unavailable();
          const { object_key: key } = requireSingleMutationRow(
            (
              await repository.authorizeMeetingRecordingDownload(
                sql,
                command,
                target,
                recordingId,
              )
            ).rows,
          );
          return {
            url: storage.downloadUrl(key, 'Meeting recording', downloadSeconds),
            expiresInSeconds: downloadSeconds,
          };
        },
      );
    },
  };
}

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
} as const;
const recordingState = {
  type: 'string',
  enum: ['starting', 'recording', 'stopping', 'available', 'failed', 'expired'],
} as const;
const recordingMode = {
  type: 'string',
  enum: ['room', 'host'],
  description: 'The whole meeting, or only its host.',
} as const;
const nullableInteger = { type: ['integer', 'null'], minimum: 0 } as const;
const nullableTime = { type: ['string', 'null'], format: 'date-time' } as const;
const recordingSchema = record({
  recordingId: uuidSchema,
  state: recordingState,
  startedBy: { type: 'string' },
  requestedAt: { type: 'string', format: 'date-time' },
  endedAt: nullableTime,
  durationMs: nullableInteger,
  sizeBytes: nullableInteger,
  expiresAt: nullableTime,
  failure: { type: ['string', 'null'] },
  mode: recordingMode,
  recorded: { type: ['string', 'null'] },
});

/** Recording routes for one kind of meeting, under its video path; all
 * registered, answering 503 where recording is not configured. */
function registerRecordingRoutes(
  server: FastifyInstance,
  service: ReturnType<typeof createMeetingRecordingService>,
  options: {
    base: string;
    param: 'eventId' | 'occurrenceId';
    prefix: 'Event' | 'Appointment' | 'ClassSession';
  },
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const { base, param, prefix } = options;
  // The path names one of the two; the schema below requires it.
  const subject = record({ [param]: uuidSchema } as Record<
    'eventId' | 'occurrenceId',
    typeof uuidSchema
  >);
  const id = (params: Record<'eventId' | 'occurrenceId', string>) =>
    params[param];

  app.get(
    `${base}/recording`,
    {
      schema: {
        operationId: `get${prefix}VideoRecording`,
        tags,
        security,
        params: subject,
        response: {
          200: record({
            recording: { type: 'boolean' },
            mode: {
              ...recordingMode,
              type: ['string', 'null'],
              enum: ['room', 'host', null],
            },
            canRecord: { type: 'boolean' },
            canRecordMeeting: { type: 'boolean' },
            host: { type: ['string', 'null'] },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.status(
        bearerCredential(request.headers.authorization),
        id(request.params),
      );
    },
  );

  app.post(
    `${base}/recording`,
    {
      schema: {
        operationId: `start${prefix}VideoRecording`,
        tags,
        security,
        params: subject,
        body: record({
          idempotencyKey: idempotencyKeySchema,
          mode: recordingMode,
        }),
        response: {
          200: record({ recordingId: uuidSchema, state: recordingState }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.start(
        bearerCredential(request.headers.authorization),
        id(request.params),
        request.body.idempotencyKey,
        request.body.mode,
      ),
  );

  app.post(
    `${base}/recording/stop`,
    {
      schema: {
        operationId: `stop${prefix}VideoRecording`,
        tags,
        security,
        params: subject,
        response: {
          200: record({ stopped: { type: 'boolean' } }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.stop(
        bearerCredential(request.headers.authorization),
        id(request.params),
      ),
  );

  app.get(
    `${base}/recordings`,
    {
      schema: {
        operationId: `list${prefix}VideoRecordings`,
        tags,
        security,
        params: subject,
        response: {
          200: record({ items: { type: 'array', items: recordingSchema } }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.list(
        bearerCredential(request.headers.authorization),
        id(request.params),
      );
    },
  );

  app.post(
    `${base}/recordings/:recordingId/download`,
    {
      schema: {
        operationId: `download${prefix}VideoRecording`,
        tags,
        security,
        params: record({ ...subject.properties, recordingId: uuidSchema }),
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
        id(request.params),
        request.params.recordingId,
      );
    },
  );
}

/** Recording routes for organization events, appointments and Class
 * Sessions. */
export function registerMeetingRecordingRoutes(
  server: FastifyInstance,
  database: Database,
  binding: NativeLiveKitBinding | undefined,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  registerRecordingRoutes(
    app,
    createMeetingRecordingService(
      personalRecordingScope(database, 'event'),
      binding,
    ),
    {
      base: '/api/v1/me/calendar/events/:eventId/video',
      param: 'eventId',
      prefix: 'Event',
    },
  );
  registerRecordingRoutes(
    app,
    createMeetingRecordingService(
      personalRecordingScope(database, 'appointment'),
      binding,
    ),
    {
      base: '/api/v1/me/calendar/appointments/:eventId/video',
      param: 'eventId',
      prefix: 'Appointment',
    },
  );
  registerRecordingRoutes(
    app,
    createMeetingRecordingService(sessionRecordingScope(database), binding),
    {
      base: '/api/v1/class-sessions/:occurrenceId/meeting',
      param: 'occurrenceId',
      prefix: 'ClassSession',
    },
  );
}
