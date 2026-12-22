import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { errorSchema, uuidSchema } from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { NativeLiveKitBinding } from './native-livekit-account.js';
import { nativeLiveKitAccountResolver } from './native-livekit-account.js';
import { registerClassSessionNativeMediaJoinRoute } from './native-meeting-join-routes.js';
import { createNativeMediaService } from './native-media-service.js';
import { registerOrganizationEventVideoRoutes } from './organization-event-video.js';
import { registerAppointmentVideoRoutes } from './appointment-video.js';
import { registerOrganizationEventRecordingRoutes } from './organization-event-recording.js';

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
const occurrence = record({ occurrenceId: uuidSchema });
const organization = record({ organizationId: uuidSchema });

const meetingStatusSchema = record({
  occurrenceId: uuidSchema,
  meetingKind: { type: 'string', enum: ['none', 'external', 'native'] },
  canJoin: { type: 'boolean' },
  canManage: { type: 'boolean' },
  nativeAvailable: { type: 'boolean' },
});
const nativeMeetingSchema = record({
  occurrenceId: uuidSchema,
  associationId: uuidSchema,
});
const accountSchema = record({
  organizationId: uuidSchema,
  configured: { type: 'boolean' },
  state: { type: 'string', enum: ['inactive', 'active', 'revoked'] },
  activatedAt: { type: ['string', 'null'], format: 'date-time' },
  revokedAt: { type: ['string', 'null'], format: 'date-time' },
});

const usageSchema = record({
  organizationId: uuidSchema,
  periodStart: { type: 'string', format: 'date-time' },
  periodEnd: { type: 'string', format: 'date-time' },
  usedMinutes: { type: 'integer', minimum: 0 },
  monthlyParticipantMinutes: { type: ['integer', 'null'], minimum: 1 },
  state: { type: 'string', enum: ['none', 'within', 'warning', 'reached'] },
  revision: { type: 'integer', minimum: 0 },
});

/** Native (LiveKit) video for Class Sessions (migration 0132) and
 * organization events (0164). Every route is
 * registered; without the hosting binding they answer 503 or report the
 * organization as not configured. */
export function registerNativeMediaRoutes(
  app: FastifyInstance,
  database: Database,
  binding: NativeLiveKitBinding | undefined,
): void {
  const service = createNativeMediaService(database, binding);
  const resolveAccount = binding
    ? nativeLiveKitAccountResolver(binding)
    : undefined;
  registerClassSessionNativeMediaJoinRoute(app, database, resolveAccount);
  registerOrganizationEventVideoRoutes(app, database, binding, resolveAccount);
  registerAppointmentVideoRoutes(app, database, binding, resolveAccount);
  registerOrganizationEventRecordingRoutes(app, database, binding);

  app.get<{ Params: { occurrenceId: string } }>(
    '/api/v1/class-sessions/:occurrenceId/meeting',
    {
      schema: {
        operationId: 'getClassSessionMeeting',
        tags,
        security,
        params: occurrence,
        response: { 200: meetingStatusSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.meetingStatus(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
      );
    },
  );

  app.post<{ Params: { occurrenceId: string } }>(
    '/api/v1/class-sessions/:occurrenceId/native-media',
    {
      schema: {
        operationId: 'provisionClassSessionNativeMedia',
        tags,
        security,
        params: occurrence,
        response: { 200: nativeMeetingSchema, ...errors },
      },
    },
    async (request) =>
      service.provision(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
      ),
  );

  app.post<{ Params: { occurrenceId: string } }>(
    '/api/v1/class-sessions/:occurrenceId/native-media/detach',
    {
      schema: {
        operationId: 'detachClassSessionNativeMedia',
        tags,
        security,
        params: occurrence,
        response: { 200: nativeMeetingSchema, ...errors },
      },
    },
    async (request) =>
      service.detach(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
      ),
  );

  app.get<{ Params: { organizationId: string } }>(
    '/api/v1/organizations/:organizationId/native-media',
    {
      schema: {
        operationId: 'getNativeMediaAccount',
        tags,
        security,
        params: organization,
        response: { 200: accountSchema, ...errors },
      },
    },
    async (request) =>
      service.readAccount(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
      ),
  );

  app.put<{ Params: { organizationId: string } }>(
    '/api/v1/organizations/:organizationId/native-media',
    {
      schema: {
        operationId: 'activateNativeMediaAccount',
        tags,
        security,
        params: organization,
        response: { 200: accountSchema, ...errors },
      },
    },
    async (request) =>
      service.activateAccount(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
      ),
  );

  app.post<{ Params: { organizationId: string } }>(
    '/api/v1/organizations/:organizationId/native-media/revoke',
    {
      schema: {
        operationId: 'revokeNativeMediaAccount',
        tags,
        security,
        params: organization,
        response: { 200: accountSchema, ...errors },
      },
    },
    async (request) =>
      service.revokeAccount(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
      ),
  );

  app.get<{ Params: { organizationId: string } }>(
    '/api/v1/organizations/:organizationId/native-media/usage',
    {
      schema: {
        operationId: 'getNativeMediaUsage',
        tags,
        security,
        params: organization,
        response: { 200: usageSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.readUsage(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
      );
    },
  );

  app.put<{
    Params: { organizationId: string };
    Body: { monthlyParticipantMinutes: number | null; revision: number };
  }>(
    '/api/v1/organizations/:organizationId/native-media/usage',
    {
      schema: {
        operationId: 'setNativeMediaUsageCap',
        tags,
        security,
        params: organization,
        body: record({
          monthlyParticipantMinutes: {
            type: ['integer', 'null'],
            minimum: 1,
            maximum: 100000000,
          },
          revision: { type: 'integer', minimum: 0 },
        }),
        response: { 200: usageSchema, ...errors },
      },
    },
    async (request) =>
      service.setUsageCap(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body.monthlyParticipantMinutes,
        request.body.revision,
      ),
  );
}
