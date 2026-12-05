import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import { errorSchema, uuidSchema } from '../../foundation/http.js';
import { createReportingService } from './service.js';
import type { CaptureInput, CoverageInput } from './repository.js';

const errors = { 400: errorSchema, 401: errorSchema, 403: errorSchema,
  404: errorSchema, 409: errorSchema, 422: errorSchema, 503: errorSchema } as const;
const object = (properties: Record<string, object>) => ({
  type: 'object', additionalProperties: false, properties,
  required: Object.keys(properties),
});
const nullableUuid = { anyOf: [uuidSchema, { type: 'null' }] };
const decision = { type: 'string', enum: ['approved', 'rejected'] };
const date = { type: 'string', format: 'date' };
const ownerParams = object({ organizationId: uuidSchema });
const resourceParams = object({ organizationId: uuidSchema, id: uuidSchema });
const status = { type: 'string', enum: [
  'ineligible', 'revoked', 'superseded', 'awaiting_review', 'rejected',
  'stale', 'suppressed', 'coverage_required', 'approved_internal_only',
] };
const prefix = '/api/v1/organizations/:organizationId/reporting';
const schema = (operationId: string, params: object, outcome: object, body?: object) => ({
  operationId, tags: ['Reporting'], security: [{ bearerAuth: [] }],
  params, ...(body ? { body } : {}), response: { 200: outcome, ...errors },
});

export function registerReportingRoutes(app: FastifyInstance, database: Database): void {
  const service = createReportingService(database);
  const string = { type: 'string' };
  app.get<{
    Params: { organizationId: string };
    Querystring: { start: string; end: string; currency: string };
  }>(
    prefix + '/executive-scorecard', {
      schema: {
        ...schema('getExecutiveScorecard', ownerParams, object({
          periodStart: date, periodEndExclusive: date, currency: string,
          items: { type: 'array', items: object({
            metricCode: string, metricVersionId: uuidSchema, unit: string,
            population: string, observationId: nullableUuid,
            value: { anyOf: [string, { type: 'null' }] },
            state: { type: 'string', enum: [...status.enum, 'not_captured', 'not_prepared'] },
            capturedAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
          }) },
        })),
        querystring: object({
          start: date, end: date, currency: { type: 'string', pattern: '^[A-Z]{3}
  app.get<{ Params: { organizationId: string; id: string } }>(
    prefix + '/observations/:id', {
      schema: schema('getReportingObservationStatus', resourceParams, object({
        observationId: uuidSchema,
        metricVersionId: uuidSchema,
        scopeId: uuidSchema,
        periodStart: date,
        periodEndExclusive: date,
        capturedAt: { type: 'string', format: 'date-time' },
        reviewId: nullableUuid,
        reviewState: { type: 'string', enum: [...status.enum, 'not_prepared'] },
        disclosureState: { type: 'string', enum: ['withheld'] },
      })),
    },
    request => service.observationStatus(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id),
  );
  app.get<{ Params: { organizationId: string } }>(
    prefix + '/metrics', {
      schema: schema('listReportingMetrics', ownerParams, object({
        items: { type: 'array', items: object({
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
        }) },
      })),
    },
    request => service.metricCatalog(bearerCredential(request.headers.authorization), request.params.organizationId),
  );
  app.get<{
    Params: { organizationId: string; id: string };
    Querystring: { after?: string; limit?: number };
  }>(
    prefix + '/metrics/:id/grants', {
      schema: {
        ...schema('listReportingMetricGrants', resourceParams, object({
          items: { type: 'array', items: object({ grantId: uuidSchema, scopeId: uuidSchema }) },
          nextCursor: nullableUuid,
        })),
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
    request => service.grantOptions(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id, request.query.after ?? null, request.query.limit ?? 50),
  );
  app.post<{ Params: { organizationId: string }; Body: CaptureInput }>(
    prefix + '/observations', { schema: schema('captureReportingObservation', ownerParams,
      object({ observationId: uuidSchema }), object({
        scopeId: nullableUuid, metricVersionId: uuidSchema, start: date, end: date,
        grantIds: { type: 'array', items: uuidSchema, uniqueItems: true, maxItems: 100 },
        currency: { anyOf: [{ type: 'string', pattern: '^[A-Z]{3}$' }, { type: 'null' }] },
        predecessorId: nullableUuid,
        filters: { type: 'object', additionalProperties: false,
          properties: Object.fromEntries(['operation','class','program','site','area','tag','network','relationship'].map(key => [key, uuidSchema])) },
      })) },
    request => service.capture(bearerCredential(request.headers.authorization), request.params.organizationId, request.body),
  );
  app.post<{ Params: { organizationId: string }; Body: CoverageInput }>(
    prefix + '/coverage-proposals', { schema: schema('proposeReportingCoverage', ownerParams,
      object({ proposalId: uuidSchema }), object({
        observationId: uuidSchema, scopeId: uuidSchema,
        state: { type: 'string', enum: ['partial', 'complete'] },
        coveredThrough: { type: 'string', format: 'date-time' },
        evidenceVersionId: uuidSchema, evidenceDigest: { type: 'string', minLength: 1, maxLength: 256 },
        predecessorId: nullableUuid,
      })) },
    request => service.proposeCoverage(bearerCredential(request.headers.authorization), request.params.organizationId, request.body),
  );
  app.post<{ Params: { organizationId: string; id: string }; Body: { decision: 'approved' | 'rejected' } }>(
    prefix + '/coverage-proposals/:id/decision', { schema: schema('decideReportingCoverage', resourceParams,
      object({ proposalId: uuidSchema, decision, attestationId: nullableUuid }), object({ decision })) },
    request => service.decideCoverage(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id, request.body.decision),
  );
  app.post<{ Params: { organizationId: string }; Body: { observationId: string } }>(
    prefix + '/reviews', { schema: schema('prepareReportingReview', ownerParams,
      object({ reviewId: uuidSchema }), object({ observationId: uuidSchema })) },
    request => service.prepareReview(bearerCredential(request.headers.authorization), request.params.organizationId, request.body.observationId),
  );
  app.post<{ Params: { organizationId: string; id: string }; Body: { decision: 'approved' | 'rejected' } }>(
    prefix + '/reviews/:id/decision', { schema: schema('decideReportingReview', resourceParams,
      object({ reviewId: uuidSchema, decision }), object({ decision })) },
    request => service.decideReview(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id, request.body.decision),
  );
  app.post<{ Params: { organizationId: string; id: string } }>(
    prefix + '/reviews/:id/revoke', { schema: schema('revokeReportingReview', resourceParams,
      object({ reviewId: uuidSchema, state: { type: 'string', enum: ['revoked'] } })) },
    request => service.revokeReview(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id),
  );
  app.get<{ Params: { organizationId: string; id: string } }>(
    prefix + '/reviews/:id', { schema: schema('getReportingReviewStatus', resourceParams,
      object({ reviewId: uuidSchema, state: status })) },
    request => service.reviewStatus(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id),
  );
}
 },
        }),
      },
    },
    request => service.executiveScorecard(bearerCredential(request.headers.authorization), request.params.organizationId, request.query.start, request.query.end, request.query.currency),
  );
  app.get<{ Params: { organizationId: string; id: string } }>(
    prefix + '/observations/:id', {
      schema: schema('getReportingObservationStatus', resourceParams, object({
        observationId: uuidSchema,
        metricVersionId: uuidSchema,
        scopeId: uuidSchema,
        periodStart: date,
        periodEndExclusive: date,
        capturedAt: { type: 'string', format: 'date-time' },
        reviewId: nullableUuid,
        reviewState: { type: 'string', enum: [...status.enum, 'not_prepared'] },
        disclosureState: { type: 'string', enum: ['withheld'] },
      })),
    },
    request => service.observationStatus(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id),
  );
  app.get<{ Params: { organizationId: string } }>(
    prefix + '/metrics', {
      schema: schema('listReportingMetrics', ownerParams, object({
        items: { type: 'array', items: object({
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
        }) },
      })),
    },
    request => service.metricCatalog(bearerCredential(request.headers.authorization), request.params.organizationId),
  );
  app.get<{
    Params: { organizationId: string; id: string };
    Querystring: { after?: string; limit?: number };
  }>(
    prefix + '/metrics/:id/grants', {
      schema: {
        ...schema('listReportingMetricGrants', resourceParams, object({
          items: { type: 'array', items: object({ grantId: uuidSchema, scopeId: uuidSchema }) },
          nextCursor: nullableUuid,
        })),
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
    request => service.grantOptions(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id, request.query.after ?? null, request.query.limit ?? 50),
  );
  app.post<{ Params: { organizationId: string }; Body: CaptureInput }>(
    prefix + '/observations', { schema: schema('captureReportingObservation', ownerParams,
      object({ observationId: uuidSchema }), object({
        scopeId: nullableUuid, metricVersionId: uuidSchema, start: date, end: date,
        grantIds: { type: 'array', items: uuidSchema, uniqueItems: true, maxItems: 100 },
        currency: { anyOf: [{ type: 'string', pattern: '^[A-Z]{3}$' }, { type: 'null' }] },
        predecessorId: nullableUuid,
        filters: { type: 'object', additionalProperties: false,
          properties: Object.fromEntries(['operation','class','program','site','area','tag','network','relationship'].map(key => [key, uuidSchema])) },
      })) },
    request => service.capture(bearerCredential(request.headers.authorization), request.params.organizationId, request.body),
  );
  app.post<{ Params: { organizationId: string }; Body: CoverageInput }>(
    prefix + '/coverage-proposals', { schema: schema('proposeReportingCoverage', ownerParams,
      object({ proposalId: uuidSchema }), object({
        observationId: uuidSchema, scopeId: uuidSchema,
        state: { type: 'string', enum: ['partial', 'complete'] },
        coveredThrough: { type: 'string', format: 'date-time' },
        evidenceVersionId: uuidSchema, evidenceDigest: { type: 'string', minLength: 1, maxLength: 256 },
        predecessorId: nullableUuid,
      })) },
    request => service.proposeCoverage(bearerCredential(request.headers.authorization), request.params.organizationId, request.body),
  );
  app.post<{ Params: { organizationId: string; id: string }; Body: { decision: 'approved' | 'rejected' } }>(
    prefix + '/coverage-proposals/:id/decision', { schema: schema('decideReportingCoverage', resourceParams,
      object({ proposalId: uuidSchema, decision, attestationId: nullableUuid }), object({ decision })) },
    request => service.decideCoverage(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id, request.body.decision),
  );
  app.post<{ Params: { organizationId: string }; Body: { observationId: string } }>(
    prefix + '/reviews', { schema: schema('prepareReportingReview', ownerParams,
      object({ reviewId: uuidSchema }), object({ observationId: uuidSchema })) },
    request => service.prepareReview(bearerCredential(request.headers.authorization), request.params.organizationId, request.body.observationId),
  );
  app.post<{ Params: { organizationId: string; id: string }; Body: { decision: 'approved' | 'rejected' } }>(
    prefix + '/reviews/:id/decision', { schema: schema('decideReportingReview', resourceParams,
      object({ reviewId: uuidSchema, decision }), object({ decision })) },
    request => service.decideReview(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id, request.body.decision),
  );
  app.post<{ Params: { organizationId: string; id: string } }>(
    prefix + '/reviews/:id/revoke', { schema: schema('revokeReportingReview', resourceParams,
      object({ reviewId: uuidSchema, state: { type: 'string', enum: ['revoked'] } })) },
    request => service.revokeReview(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id),
  );
  app.get<{ Params: { organizationId: string; id: string } }>(
    prefix + '/reviews/:id', { schema: schema('getReportingReviewStatus', resourceParams,
      object({ reviewId: uuidSchema, state: status })) },
    request => service.reviewStatus(bearerCredential(request.headers.authorization), request.params.organizationId, request.params.id),
  );
}
