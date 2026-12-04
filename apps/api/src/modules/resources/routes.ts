import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { ResourceAccessKeys } from '../../foundation/resource-access.js';
import { createResourceService } from './service.js';

const record = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const base = '/api/v1/organizations/:organizationId';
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
const organization = { organizationId: uuidSchema };
const resource = { ...organization, resourceId: uuidSchema };
const event = { ...organization, eventId: uuidSchema };

interface OrganizationParams {
  organizationId: string;
}
interface ResourceParams extends OrganizationParams {
  resourceId: string;
}
interface EventParams extends OrganizationParams {
  eventId: string;
}

export function registerResourceRoutes(
  app: FastifyInstance,
  database: Database,
  accessKeys?: ResourceAccessKeys,
): void {
  const service = createResourceService(database, accessKeys);

  app.post<{
    Params: OrganizationParams;
    Body: { url: string; idempotencyKey: string };
  }>(
    base + '/external-resources',
    {
      schema: {
        operationId: 'registerExternalResource',
        tags,
        security,
        params: record(organization),
        body: record({
          url: { type: 'string', minLength: 1, maxLength: 4096 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: record({ resourceId: uuidSchema, versionId: uuidSchema }),
          ...errors,
        },
      },
    },
    (request) =>
      service.registerResource(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );

  app.get<{ Params: ResourceParams }>(
    base + '/external-resources/:resourceId',
    {
      schema: {
        operationId: 'getExternalResource',
        tags,
        security,
        params: record(resource),
        response: {
          200: record({
            resourceId: uuidSchema,
            versionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            provider: { type: 'string' },
            kind: { type: 'string' },
            canonicalUrl: { type: 'string' },
            resolution: { type: 'string' },
            access: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.readResource(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.resourceId,
      ),
  );

  app.post<{
    Params: ResourceParams;
    Body: { idempotencyKey: string };
  }>(
    base + '/external-resources/:resourceId/virtual-meetings',
    {
      schema: {
        operationId: 'registerVirtualMeeting',
        tags,
        security,
        params: record(resource),
        body: record({ idempotencyKey: idempotencyKeySchema }),
        response: {
          200: record({ meetingId: uuidSchema, resourceId: uuidSchema }),
          ...errors,
        },
      },
    },
    (request) =>
      service.registerMeeting(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.resourceId,
        request.body.idempotencyKey,
      ),
  );

  app.post<{
    Params: EventParams;
    Body: {
      meetingId: string;
      versionId: string;
      grantId: string | null;
      idempotencyKey: string;
    };
  }>(
    base + '/calendar-events/:eventId/virtual-meetings',
    {
      schema: {
        operationId: 'attachEventVirtualMeeting',
        tags,
        security,
        params: record(event),
        body: record({
          meetingId: uuidSchema,
          versionId: uuidSchema,
          grantId: { ...uuidSchema, nullable: true },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: record({
            associationId: uuidSchema,
            eventId: uuidSchema,
            meetingId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.attachMeeting(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.eventId,
        request.body,
      ),
  );
}

/** Register together with the allocated grant migration and regenerated SDK. */
export function registerResourceGrantRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createResourceService(database);
  const grant = { ...resource, grantId: uuidSchema };
  const receipt = record({ grantId: uuidSchema, resourceId: uuidSchema });
  const instant = { type: 'string', format: 'date-time' };

  app.get<{
    Params: OrganizationParams;
    Querystring: {
      direction: 'issued' | 'received';
      limit?: number;
      cursor?: string;
    };
  }>(
    base + '/external-resource-grants',
    {
      schema: {
        operationId: 'listExternalResourceGrants',
        tags,
        security,
        params: record(organization),
        querystring: {
          ...pageQuerySchema,
          required: ['direction'],
          properties: {
            ...pageQuerySchema.properties,
            direction: { type: 'string', enum: ['issued', 'received'] },
          },
        },
        response: {
          200: collectionSchemaOf(
            record({
              grantId: uuidSchema,
              resourceId: uuidSchema,
              ownerId: uuidSchema,
              granteeId: uuidSchema,
              purpose: {
                type: 'string',
                enum: ['instruction', 'meeting', 'website', 'distribution'],
              },
              validFrom: instant,
              validTo: { ...instant, nullable: true },
              revokedAt: { ...instant, nullable: true },
              state: { type: 'string' },
              provider: { type: 'string' },
              kind: { type: 'string' },
              versionId: uuidSchema,
              meetingId: { ...uuidSchema, nullable: true },
              title: { type: 'string', nullable: true },
            }),
          ),
          ...errors,
        },
      },
    },
    (request) =>
      service.listGrants(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.query,
      ),
  );

  app.post<{
    Params: ResourceParams;
    Body: {
      granteeId: string;
      purpose: 'instruction' | 'meeting' | 'website' | 'distribution';
      validFrom: string;
      validTo: string | null;
      idempotencyKey: string;
    };
  }>(
    base + '/external-resources/:resourceId/grants',
    {
      schema: {
        operationId: 'issueExternalResourceGrant',
        tags,
        security,
        params: record(resource),
        body: record({
          granteeId: uuidSchema,
          purpose: {
            type: 'string',
            enum: ['instruction', 'meeting', 'website', 'distribution'],
          },
          validFrom: instant,
          validTo: { ...instant, nullable: true },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: receipt, ...errors },
      },
    },
    (request) =>
      service.issueGrant(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.resourceId,
        request.body,
      ),
  );

  app.post<{ Params: ResourceParams & { grantId: string } }>(
    base + '/external-resources/:resourceId/grants/:grantId/revoke',
    {
      schema: {
        operationId: 'revokeExternalResourceGrant',
        tags,
        security,
        params: record(grant),
        response: { 200: receipt, ...errors },
      },
    },
    (request) =>
      service.revokeGrant(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.resourceId,
        request.params.grantId,
      ),
  );
}

/** Enable only with the allocated launch command and regenerated SDK. */
export function registerClassSessionMeetingLaunchRoute(
  app: FastifyInstance,
  database: Database,
  accessKeys?: ResourceAccessKeys,
): void {
  const service = createResourceService(database, accessKeys);
  app.post<{ Params: { occurrenceId: string } }>(
    '/api/v1/class-sessions/:occurrenceId/meeting-launch',
    {
      schema: {
        operationId: 'launchClassSessionMeeting',
        tags,
        security,
        params: record({ occurrenceId: uuidSchema }),
        response: {
          200: record({
            occurrenceId: uuidSchema,
            meetingId: uuidSchema,
            provider: { type: 'string' },
            url: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      reply.header('Referrer-Policy', 'no-referrer');
      return service.launchMeeting(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
      );
    },
  );
}
