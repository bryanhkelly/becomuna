import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  recordSchemaOf as object,
  uuidSchema,
} from '../../foundation/http.js';
import { createReportingService } from './service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;
const nullableUuid = { anyOf: [uuidSchema, { type: 'null' }] } as const;
const decision = { type: 'string', enum: ['approved', 'rejected'] } as const;
const date = { type: 'string', format: 'date' } as const;
const ownerParams = object({ organizationId: uuidSchema });
const resourceParams = object({ organizationId: uuidSchema, id: uuidSchema });
const status = {
  type: 'string',
  enum: [
    'ineligible',
    'revoked',
    'superseded',
    'awaiting_review',
    'rejected',
    'stale',
    'suppressed',
    'coverage_required',
    'approved_internal_only',
  ],
} as const;
const prefix = '/api/v1/organizations/:organizationId/reporting';
const schema = <const P extends object, const B extends object | undefined>(
  operationId: string,
  params: P,
  outcome: object,
  body?: B,
) => ({
  operationId,
  tags: ['Reporting'],
  security: [{ bearerAuth: [] }],
  params,
  ...((body ? { body } : {}) as { body: B }),
  response: { 200: outcome, ...errors },
});

export function registerReportingRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createReportingService(database);
  const string = { type: 'string' } as const;
  const people = (description: string) =>
    ({ type: 'integer', minimum: 0, description }) as const;
  app.get(
    prefix + '/participation-by-location',
    {
      schema: {
        ...schema(
          'getParticipationByLocation',
          ownerParams,
          object({
            periodStart: date,
            periodEndExclusive: date,
            items: {
              type: 'array',
              items: object({
                siteId: {
                  ...nullableUuid,
                  description:
                    'Null for programs whose location was never recorded.',
                },
                siteName: { anyOf: [string, { type: 'null' }] },
                joined: people(
                  'People enrolled from the period in a program this location runs.',
                ),
                completed: people('Of those, people who completed one.'),
                waiting: people(
                  'People who have applied or wait for a place here now.',
                ),
                home: people(
                  'People who call this location home and enrolled anywhere from the period. Overlaps with joined; never add the two.',
                ),
              }),
            },
          }),
        ),
        summary: 'Count the people taking part at each location',
        querystring: object({ start: date, end: date }),
      },
    },
    (request) =>
      service.participationByLocation(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.query.start,
        request.query.end,
      ),
  );
  app.get(
    prefix + '/executive-scorecard',
    {
      schema: {
        ...schema(
          'getExecutiveScorecard',
          ownerParams,
          object({
            periodStart: date,
            periodEndExclusive: date,
            currency: string,
            items: {
              type: 'array',
              items: object({
                metricCode: string,
                metricVersionId: uuidSchema,
                unit: string,
                population: string,
                observationId: nullableUuid,
                value: { anyOf: [string, { type: 'null' }] },
                state: {
                  type: 'string',
                  enum: [...status.enum, 'not_captured', 'not_prepared'],
                },
                capturedAt: {
                  anyOf: [
                    { type: 'string', format: 'date-time' },
                    { type: 'null' },
                  ],
                },
              }),
            },
          }),
        ),
        querystring: object({
          start: date,
          end: date,
          currency: { type: 'string', pattern: '^[A-Z]{3}$' },
        }),
      },
    },
    (request) =>
      service.executiveScorecard(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.query.start,
        request.query.end,
        request.query.currency,
      ),
  );
  app.get(
    prefix + '/observations/:id',
    {
      schema: schema(
        'getReportingObservationStatus',
        resourceParams,
        object({
          observationId: uuidSchema,
          metricVersionId: uuidSchema,
          scopeId: uuidSchema,
          periodStart: date,
          periodEndExclusive: date,
          capturedAt: { type: 'string', format: 'date-time' },
          reviewId: nullableUuid,
          reviewState: {
            type: 'string',
            enum: [...status.enum, 'not_prepared'],
          },
          disclosureState: { type: 'string', enum: ['withheld'] },
        }),
      ),
    },
    (request) =>
      service.observationStatus(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.id,
      ),
  );
  app.get(
    prefix + '/metrics',
    {
      schema: schema(
        'listReportingMetrics',
        ownerParams,
        object({
          items: {
            type: 'array',
            items: object({
              metricVersionId: uuidSchema,
              metricCode: string,
              revision: { type: 'integer' },
              domain: string,
              unit: string,
              grain: string,
              aggregation: string,
              population: string,
              timeBasis: string,
              historyKind: string,
            }),
          },
        }),
      ),
    },
    (request) =>
      service.metricCatalog(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
      ),
  );
  app.get(
    prefix + '/metrics/:id/grants',
    {
      schema: {
        ...schema(
          'listReportingMetricGrants',
          resourceParams,
          object({
            items: {
              type: 'array',
              items: object({ grantId: uuidSchema, scopeId: uuidSchema }),
            },
            nextCursor: nullableUuid,
          }),
        ),
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            after: uuidSchema,
            limit: { type: 'integer', minimum: 1, maximum: 99, default: 50 },
          },
        },
      },
    },
    (request) =>
      service.grantOptions(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.id,
        request.query.after ?? null,
        request.query.limit ?? 50,
      ),
  );
  app.post(
    prefix + '/observations',
    {
      schema: schema(
        'captureReportingObservation',
        ownerParams,
        object({ observationId: uuidSchema }),
        object({
          scopeId: nullableUuid,
          metricVersionId: uuidSchema,
          start: date,
          end: date,
          grantIds: {
            type: 'array',
            items: uuidSchema,
            uniqueItems: true,
            maxItems: 100,
          },
          currency: {
            anyOf: [
              { type: 'string', pattern: '^[A-Z]{3}$' },
              { type: 'null' },
            ],
          },
          predecessorId: nullableUuid,
          filters: {
            type: 'object',
            additionalProperties: false,
            properties: {
              operation: uuidSchema,
              class: uuidSchema,
              program: uuidSchema,
              site: uuidSchema,
              area: uuidSchema,
              tag: uuidSchema,
              network: uuidSchema,
              relationship: uuidSchema,
            },
          },
        }),
      ),
    },
    (request) =>
      service.capture(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );
  app.post(
    prefix + '/coverage-proposals',
    {
      schema: schema(
        'proposeReportingCoverage',
        ownerParams,
        object({ proposalId: uuidSchema }),
        object({
          observationId: uuidSchema,
          scopeId: uuidSchema,
          state: { type: 'string', enum: ['partial', 'complete'] },
          coveredThrough: { type: 'string', format: 'date-time' },
          evidenceVersionId: uuidSchema,
          evidenceDigest: { type: 'string', minLength: 1, maxLength: 256 },
          predecessorId: nullableUuid,
        }),
      ),
    },
    (request) =>
      service.proposeCoverage(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );
  app.post(
    prefix + '/coverage-proposals/:id/decision',
    {
      schema: schema(
        'decideReportingCoverage',
        resourceParams,
        object({
          proposalId: uuidSchema,
          decision,
          attestationId: nullableUuid,
        }),
        object({ decision }),
      ),
    },
    (request) =>
      service.decideCoverage(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.id,
        request.body.decision,
      ),
  );
  app.post(
    prefix + '/reviews',
    {
      schema: schema(
        'prepareReportingReview',
        ownerParams,
        object({ reviewId: uuidSchema }),
        object({ observationId: uuidSchema }),
      ),
    },
    (request) =>
      service.prepareReview(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body.observationId,
      ),
  );
  app.post(
    prefix + '/reviews/:id/decision',
    {
      schema: schema(
        'decideReportingReview',
        resourceParams,
        object({ reviewId: uuidSchema, decision }),
        object({ decision }),
      ),
    },
    (request) =>
      service.decideReview(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.id,
        request.body.decision,
      ),
  );
  app.post(
    prefix + '/reviews/:id/revoke',
    {
      schema: schema(
        'revokeReportingReview',
        resourceParams,
        object({
          reviewId: uuidSchema,
          state: { type: 'string', enum: ['revoked'] },
        }),
      ),
    },
    (request) =>
      service.revokeReview(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.id,
      ),
  );
  app.get(
    prefix + '/reviews/:id',
    {
      schema: schema(
        'getReportingReviewStatus',
        resourceParams,
        object({ reviewId: uuidSchema, state: status }),
      ),
    },
    (request) =>
      service.reviewStatus(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.id,
      ),
  );
}
