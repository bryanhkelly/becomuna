import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  assertIdempotencyKey,
  errorSchema,
  selectedOrganization,
  uuidSchema,
} from '../../foundation/http.js';
import { createCampaignService } from './service.js';

const organizationParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId'],
  properties: { organizationId: uuidSchema },
} as const;

const campaignParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'campaignId'],
  properties: { organizationId: uuidSchema, campaignId: uuidSchema },
} as const;

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

const security = [{ bearerAuth: [] }];
const base = '/api/v1/organizations/:organizationId/campaigns';

function organizationId(request: FastifyRequest) {
  return (request.params as { organizationId: string }).organizationId;
}

function campaignId(request: FastifyRequest) {
  return (request.params as { campaignId: string }).campaignId;
}

export function registerCampaignRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createCampaignService(database);
  app.post(
    base,
    {
      schema: {
        operationId: 'createCampaign',
        tags: ['Campaigns'],
        security,
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'senderId', 'title'],
          properties: {
            id: uuidSchema,
            senderId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['id'],
            properties: { id: uuidSchema },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        senderId: string;
        title: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.create(
            bearerCredential(request.headers.authorization),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    base + '/:campaignId/schedule',
    {
      schema: {
        operationId: 'scheduleCampaign',
        tags: ['Campaigns'],
        security,
        params: campaignParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['listId', 'scheduledAt'],
          properties: {
            listId: uuidSchema,
            scheduledAt: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'state', 'scheduledAt', 'recipientCount'],
            properties: {
              id: uuidSchema,
              state: { type: 'string', enum: ['scheduled'] },
              scheduledAt: { type: 'string', format: 'date-time' },
              recipientCount: { type: 'integer', minimum: 1 },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.schedule(
        bearerCredential(request.headers.authorization),
        organizationId(request),
        selectedOrganization(request),
        campaignId(request),
        request.body as { listId: string; scheduledAt: string },
      ),
  );

  app.post(
    base + '/:campaignId/cancellation',
    {
      schema: {
        operationId: 'cancelCampaign',
        tags: ['Campaigns'],
        security,
        params: campaignParams,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'state'],
            properties: {
              id: uuidSchema,
              state: { type: 'string', enum: ['cancelled'] },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.cancel(
        bearerCredential(request.headers.authorization),
        organizationId(request),
        selectedOrganization(request),
        campaignId(request),
      ),
  );
}
