import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
} from '../../foundation/http.js';
import type { LaunchScope } from './contracts.js';
import {
  createSiteLaunchApprovalService,
  type SiteLaunchApprovalFilter,
} from './approval-service.js';

const record = (
  properties: Record<string, object>,
  optional: readonly string[] = [],
) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties).filter((name) => !optional.includes(name)),
  properties,
});
const text = { type: 'string' };
const nullableText = { type: 'string', nullable: true };
const time = { type: 'string', format: 'date-time' };
const nullableTime = { ...time, nullable: true };
const nullableUuid = { ...uuidSchema, nullable: true };
const states = [
  'not_requested',
  'pending',
  'approved',
  'declined',
  'expired',
  'withdrawn',
];

const approvalSchema = record({
  siteId: uuidSchema,
  siteName: text,
  siteKind: text,
  timezone: text,
  organizationId: uuidSchema,
  organizationName: text,
  operationId: nullableUuid,
  state: { type: 'string', enum: states },
  applicationId: nullableUuid,
  requestedAt: nullableTime,
  requestedBy: nullableText,
  decidedAt: nullableTime,
  decidedBy: nullableText,
  note: nullableText,
  inForce: { type: 'boolean' },
  endsSoon: { type: 'boolean' },
  authorization: {
    ...record({
      id: uuidSchema,
      state: text,
      issuer: text,
      validFrom: time,
      validTo: nullableTime,
    }),
    nullable: true,
  },
});

const security = [{ bearerAuth: [] }];
const tags = ['Launch'];
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
};
const siteBase =
  '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/launch-approval';

export function registerSiteLaunchApprovalRoutes(
  app: FastifyInstance,
  database: Database,
) {
  const service = createSiteLaunchApprovalService(database);
  const credential = (request: FastifyRequest) =>
    bearerCredential(request.headers.authorization);

  app.get<{ Params: LaunchScope }>(
    siteBase,
    {
      schema: {
        operationId: 'getSiteLaunchApproval',
        tags,
        security,
        description:
          "Whether a platform administrator has approved the site's launch: not requested, pending, approved, declined, withdrawn, or approved but no longer authorized. An approval in force can end within 30 days (endsSoon), and stays in force while a renewal waits. Readable by managers of the site's organization, a manager of that site, and launch approvers.",
        params: record({
          organizationId: uuidSchema,
          operationId: uuidSchema,
          siteId: uuidSchema,
        }),
        response: { 200: approvalSchema, ...errors },
      },
    },
    (request) => service.get(credential(request), request.params),
  );

  app.post<{ Params: LaunchScope; Body: { idempotencyKey: string } }>(
    `${siteBase}/requests`,
    {
      schema: {
        operationId: 'requestSiteLaunchApproval',
        tags,
        security,
        description:
          "A manager of the site's organization asks a platform administrator to approve the site's launch. A pending or approved site returns its current approval instead of asking again; a declined, withdrawn or ended site may ask again, and so may a site whose approval ends within 30 days.",
        params: record({
          organizationId: uuidSchema,
          operationId: uuidSchema,
          siteId: uuidSchema,
        }),
        body: record({ idempotencyKey: idempotencyKeySchema }),
        response: { 200: approvalSchema, ...errors },
      },
    },
    (request) =>
      service.request(credential(request), request.params, request.body),
  );

  app.get<{
    Querystring: { state?: SiteLaunchApprovalFilter; limit?: number };
  }>(
    '/api/v1/platform/launch-approvals',
    {
      schema: {
        operationId: 'listSiteLaunchApprovals',
        tags,
        security,
        description:
          'Sites that asked for launch approval, oldest request first, for platform administrators who approve launches. Pending by default.',
        querystring: record(
          {
            state: {
              type: 'string',
              enum: ['pending', 'approved', 'declined', 'all'],
            },
            limit: { type: 'integer', minimum: 1, maximum: 200 },
          },
          ['state', 'limit'],
        ),
        response: {
          200: record({ items: { type: 'array', items: approvalSchema } }),
          ...errors,
        },
      },
    },
    (request) =>
      service.list(
        credential(request),
        request.query.state ?? 'pending',
        request.query.limit,
      ),
  );

  app.post<{
    Params: { applicationId: string };
    Body: {
      decision: 'approved' | 'denied';
      note: string | null;
      validUntil?: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/platform/launch-approvals/:applicationId/decision',
    {
      schema: {
        operationId: 'decideSiteLaunchApproval',
        tags,
        security,
        description:
          "A platform administrator approves or declines a site's pending launch request. Approval grants the site's operation an institutional operating authorization issued by the administrator's platform organization, which placing Classes requires, without an end or through the last day given in validUntil, in the site's time zone. Declining needs a note the site's leaders will see.",
        params: record({ applicationId: uuidSchema }),
        body: record(
          {
            decision: { type: 'string', enum: ['approved', 'denied'] },
            note: { type: 'string', maxLength: 2000, nullable: true },
            validUntil: { type: 'string', format: 'date', nullable: true },
            idempotencyKey: idempotencyKeySchema,
          },
          ['validUntil'],
        ),
        response: { 200: approvalSchema, ...errors },
      },
    },
    (request) =>
      service.decide(
        credential(request),
        request.params.applicationId,
        request.body,
      ),
  );

  app.post<{
    Params: { applicationId: string };
    Body: { reason: string; idempotencyKey: string };
  }>(
    '/api/v1/platform/launch-approvals/:applicationId/withdrawal',
    {
      schema: {
        operationId: 'withdrawSiteLaunchApproval',
        tags,
        security,
        description:
          "A platform administrator ends a site's approval that is in force. The site's web address closes, and it can add no new programs or Classes; Classes already running continue. The site's leaders are told and see the reason.",
        params: record({ applicationId: uuidSchema }),
        body: record({
          reason: { type: 'string', minLength: 1, maxLength: 2000 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: approvalSchema, ...errors },
      },
    },
    (request) =>
      service.withdraw(
        credential(request),
        request.params.applicationId,
        request.body,
      ),
  );

  app.get<{ Params: { applicationId: string } }>(
    '/api/v1/platform/launch-approvals/:applicationId/documents',
    {
      schema: {
        operationId: 'listLaunchApprovalDocuments',
        tags,
        security,
        description:
          'The permits, inspections and policies recorded by a site that asked for launch approval, for the people who decide it, with the recommended ones it has no current record of.',
        params: record({ applicationId: uuidSchema }),
        response: {
          200: record({
            documents: {
              type: 'array',
              items: record({
                id: uuidSchema,
                title: text,
                typeLabel: text,
                expiresOn: { type: 'string', format: 'date', nullable: true },
                status: {
                  type: 'string',
                  enum: ['valid', 'expiring', 'expired'],
                },
                hasFile: { type: 'boolean' },
              }),
            },
            missing: { type: 'array', items: text },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.documents(credential(request), request.params.applicationId),
  );
}
