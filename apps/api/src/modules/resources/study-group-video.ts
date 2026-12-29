import type { FastifyInstance } from 'fastify';
import {
  withAttributedPrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireSingleMutationRow } from '../../foundation/errors.js';
import {
  errorSchema,
  idempotencyKeySchema,
  instant,
  recordSchemaOf as record,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  hostedVideoJoinSchema,
  hostedVideoStatus,
} from './appointment-video.js';
import type { NativeLiveKitBinding } from './native-livekit-account.js';
import {
  prepareNativeMeetingJoin,
  type NativeLiveKitAccountResolver,
} from './native-meeting-join.js';
import * as repository from './repository.js';

/**
 * Becomuna-hosted video for a study group session (migration 0243). The
 * class's teaching staff add, remove and present; members who may take part
 * join. The database decides who may do what; anyone else gets 404.
 */
export function createStudyGroupVideoService(
  database: Database,
  binding: NativeLiveKitBinding | undefined,
  resolveAccount: NativeLiveKitAccountResolver = () =>
    Promise.resolve(undefined),
) {
  const configuredFor = (organizationId: string) =>
    binding?.ownerOrganizationId === organizationId.toLowerCase();

  function command<T>(
    credential: string,
    readOnly: boolean,
    work: (
      sql: Sql,
      command: repository.EventCommand,
      principal: Principal,
    ) => Promise<T>,
  ) {
    return withAttributedPrincipal(
      database,
      credential,
      readOnly,
      (sql, principal) =>
        work(
          sql,
          { sessionId: principal.sessionId, digest: principal.digest },
          principal,
        ),
    );
  }

  async function readStatus(
    sql: Sql,
    eventCommand: repository.EventCommand,
    path: repository.StudyGroupSessionPath,
  ) {
    return requireSingleMutationRow(
      (await repository.studyGroupSessionMeetingState(sql, eventCommand, path))
        .rows,
    );
  }

  return {
    status(credential: string, path: repository.StudyGroupSessionPath) {
      return command(credential, true, async (sql, eventCommand) => {
        const row = await readStatus(sql, eventCommand, path);
        return {
          occurrenceId: path.occurrenceId,
          meetingKind: row.meeting_kind,
          canJoin: row.can_join,
          canManage: row.can_manage,
          nativeAvailable:
            row.native_available && configuredFor(row.organization_id),
          startsAt: instant(row.starts_at),
          endsAt: instant(row.ends_at),
        };
      });
    },

    add(credential: string, path: repository.StudyGroupSessionPath) {
      return command(credential, false, async (sql, eventCommand) => {
        const status = await readStatus(sql, eventCommand, path);
        // A member who may only join is refused as such, below, whether or
        // not the organization has video.
        if (status.can_manage && !configuredFor(status.organization_id)) {
          throw new ApiError(
            503,
            'unavailable',
            'Online video is not available for this organization.',
          );
        }
        const { id: associationId } = requireSingleMutationRow(
          (
            await repository.provisionStudyGroupSessionNativeMeeting(
              sql,
              eventCommand,
              path,
            )
          ).rows,
        );
        return { occurrenceId: path.occurrenceId, associationId };
      });
    },

    remove(credential: string, path: repository.StudyGroupSessionPath) {
      return command(credential, false, async (sql, eventCommand) => {
        const { id: associationId } = requireSingleMutationRow(
          (
            await repository.detachStudyGroupSessionNativeMeeting(
              sql,
              eventCommand,
              path,
            )
          ).rows,
        );
        return { occurrenceId: path.occurrenceId, associationId };
      });
    },

    join(
      credential: string,
      path: repository.StudyGroupSessionPath,
      idempotencyKey: string,
    ) {
      return command(
        credential,
        false,
        async (sql, eventCommand, { actorPersonId }) => {
          const requestId = deterministicId([
            'study-group-video-join',
            actorPersonId,
            path.occurrenceId,
            idempotencyKey,
          ]);
          // An unavailable provider or a reached usage cap aborts the
          // transaction rather than commit a connection for a credential that
          // was never issued.
          const row = requireSingleMutationRow(
            (
              await repository.authorizeStudyGroupSessionMeetingJoin(
                sql,
                eventCommand,
                path,
                requestId,
              )
            ).rows,
          );
          await repository.requireNativeMediaUsageAvailable(
            sql,
            eventCommand,
            row.connection_id,
          );
          return prepareNativeMeetingJoin(row, actorPersonId, resolveAccount);
        },
      );
    },
  };
}

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;
const shared = {
  tags: ['Resources'],
  security: [{ bearerAuth: [] }],
  params: record({
    classId: uuidSchema,
    groupId: uuidSchema,
    occurrenceId: uuidSchema,
  }),
};
const changeSchema = record({
  occurrenceId: uuidSchema,
  associationId: uuidSchema,
});

/** Study group video routes. Every route is registered; without the hosting
 * binding, adding and joining answer 503. */
export function registerStudyGroupVideoRoutes(
  server: FastifyInstance,
  database: Database,
  binding: NativeLiveKitBinding | undefined,
  resolveAccount: NativeLiveKitAccountResolver | undefined,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createStudyGroupVideoService(
    database,
    binding,
    resolveAccount,
  );
  const prefix =
    '/api/v1/classes/:classId/study-groups/:groupId/sessions/:occurrenceId/video';

  app.get(
    prefix,
    {
      schema: {
        ...shared,
        operationId: 'getStudyGroupSessionVideo',
        response: {
          200: record({ occurrenceId: uuidSchema, ...hostedVideoStatus }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.status(
        bearerCredential(request.headers.authorization),
        request.params,
      );
    },
  );

  app.post(
    prefix,
    {
      schema: {
        ...shared,
        operationId: 'addStudyGroupSessionVideo',
        response: { 200: changeSchema, ...errors },
      },
    },
    async (request) =>
      service.add(
        bearerCredential(request.headers.authorization),
        request.params,
      ),
  );

  app.post(
    `${prefix}/removal`,
    {
      schema: {
        ...shared,
        operationId: 'removeStudyGroupSessionVideo',
        response: { 200: changeSchema, ...errors },
      },
    },
    async (request) =>
      service.remove(
        bearerCredential(request.headers.authorization),
        request.params,
      ),
  );

  app.post(
    `${prefix}/join`,
    {
      schema: {
        ...shared,
        operationId: 'joinStudyGroupSessionVideo',
        body: record({ idempotencyKey: idempotencyKeySchema }),
        response: { 200: hostedVideoJoinSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      reply.header('Referrer-Policy', 'no-referrer');
      return service.join(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body.idempotencyKey,
      );
    },
  );
}
