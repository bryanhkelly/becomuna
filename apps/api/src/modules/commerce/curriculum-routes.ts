import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { readRequestSelection } from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  assertIdempotencyKey,
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  createCurriculumCommerceService,
  type GrantCurriculumDistributionRightBody,
  type ProposeCurriculumDistributionBody,
  type SubmitCurriculumPurchaseBody,
  type FulfillCurriculumPurchaseBody,
} from './curriculum-service.js';

const textSchema = { type: 'string' } as const;
const integerSchema = { type: 'integer' } as const;
const booleanSchema = { type: 'boolean' } as const;
const nullableInstant = {
  type: 'string',
  format: 'date-time',
  nullable: true,
} as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const decimalText = {
  type: 'string',
  pattern: '^-?[0-9]{1,18}(\\.[0-9]{1,6})?

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
};

const marketplaceSchema = recordSchemaOf({
  listingId: uuidSchema,
  courseId: uuidSchema,
  courseVersionId: uuidSchema,
  title: textSchema,
  revision: integerSchema,
  supplierId: uuidSchema,
  supplierName: textSchema,
  distributorId: uuidSchema,
  distributorName: textSchema,
  priceId: uuidSchema,
  currency: textSchema,
  unitAmount: decimalText,
  licenseValidTo: nullableInstant,
});

const acquiredSchema = recordSchemaOf({
  licenseId: uuidSchema,
  courseId: uuidSchema,
  courseVersionId: uuidSchema,
  title: textSchema,
  revision: integerSchema,
  supplierId: uuidSchema,
  supplierName: textSchema,
  orderId: uuidSchema,
  listingId: uuidSchema,
  licenseStatus: textSchema,
  fulfillmentState: textSchema,
  validFrom: nullableInstant,
  validTo: nullableInstant,
  licenseEffective: booleanSchema,
});

const managedSchema = recordSchemaOf({
  listingId: uuidSchema,
  courseVersionId: uuidSchema,
  title: textSchema,
  revision: integerSchema,
  supplierId: uuidSchema,
  distributorId: uuidSchema,
  priceId: uuidSchema,
  currency: textSchema,
  unitAmount: decimalText,
  agreementState: textSchema,
  listingState: textSchema,
  withdrawnAt: nullableInstant,
});

const agreementSchema = recordSchemaOf({
  agreementId: uuidSchema,
  state: textSchema,
});

const grantSchema = recordSchemaOf({
  grantId: uuidSchema,
  assetId: uuidSchema,
  granteeId: uuidSchema,
  validTo: nullableInstant,
  revokedAt: nullableInstant,
});

const withdrawalSchema = recordSchemaOf({
  agreementId: uuidSchema,
  listingState: textSchema,
  withdrawnAt: nullableInstant,
});

const orderSchema = recordSchemaOf({
  orderId: uuidSchema,
  lineId: uuidSchema,
  courseVersionId: uuidSchema,
  priceId: uuidSchema,
  currency: textSchema,
  unitAmount: decimalText,
  state: textSchema,
});

const fulfillmentSchema = recordSchemaOf({
  orderId: uuidSchema,
  lineId: uuidSchema,
  licenseId: uuidSchema,
  fulfillmentId: uuidSchema,
  courseVersionId: uuidSchema,
  state: textSchema,
});

function organizationCredential(
  request: FastifyRequest,
  organizationId: string,
) {
  const selection = readRequestSelection(request.headers);
  if (
    selection.organizationId &&
    selection.organizationId !== organizationId.toLowerCase()
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  if (selection.operationId || selection.siteId) {
    throw new ApiError(
      403,
      'context_required',
      'Choose an organization-wide workspace for this action.',
    );
  }
  return bearerCredential(request.headers.authorization);
}

/**
 * Candidate route registration within the existing Commerce module.
 * The composition root must not call this until the coordinated migration,
 * scoped grants, operation registry, OpenAPI and SDK are integrated together.
 */
export function registerCurriculumCommerceRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createCurriculumCommerceService(database);

  app.get<{
    Params: { organizationId: string };
    Querystring: { limit?: number; cursor?: string; search?: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-marketplace',
    {
      schema: {
        operationId: 'listCurriculumMarketplace',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            search: { type: 'string', maxLength: 200 },
          },
        },
        response: { 200: collectionSchemaOf(marketplaceSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listCurriculumMarketplace(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.get<{
    Params: { organizationId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    '/api/v1/organizations/:organizationId/acquired-curriculum',
    {
      schema: {
        operationId: 'listAcquiredCurriculum',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(acquiredSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listAcquiredCurriculum(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.get<{
    Params: { organizationId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-listings',
    {
      schema: {
        operationId: 'listManagedCurriculumListings',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(managedSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listManagedCurriculumListings(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.post<{
    Params: { organizationId: string };
    Body: GrantCurriculumDistributionRightBody;
  }>(
    '/api/v1/organizations/:organizationId/curriculum-distribution-rights',
    {
      schema: {
        operationId: 'grantCurriculumDistributionRight',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        body: recordSchemaOf({
          distributorId: uuidSchema,
          assetId: uuidSchema,
          validTo: nullableInstant,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: grantSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.grantCurriculumDistributionRight(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.body,
      );
    },
  );

  app.post<{
    Params: { organizationId: string; grantId: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-distribution-rights/:grantId/revocation',
    {
      schema: {
        operationId: 'revokeCurriculumDistributionRight',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          grantId: uuidSchema,
        }),
        response: { 200: grantSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, grantId } = request.params;
      return service.revokeCurriculumDistributionRight(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        grantId,
      );
    },
  );

  app.post<{
    Params: { organizationId: string };
    Body: ProposeCurriculumDistributionBody;
  }>(
    '/api/v1/organizations/:organizationId/curriculum-listings',
    {
      schema: {
        operationId: 'proposeCurriculumDistribution',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        body: recordSchemaOf({
          distributorId: uuidSchema,
          courseVersionId: uuidSchema,
          offeringVersionId: uuidSchema,
          priceId: uuidSchema,
          mandateValidTo: nullableInstant,
          licenseValidTo: nullableInstant,
          revenueShareAgreementId: nullableUuid,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: agreementSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.proposeCurriculumDistribution(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.body,
      );
    },
  );

  app.post<{
    Params: { organizationId: string; agreementId: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-listings/:agreementId/acceptance',
    {
      schema: {
        operationId: 'acceptCurriculumDistribution',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          agreementId: uuidSchema,
        }),
        response: { 200: agreementSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, agreementId } = request.params;
      return service.acceptCurriculumDistribution(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        agreementId,
      );
    },
  );

  app.post<{
    Params: { organizationId: string; agreementId: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-listings/:agreementId/withdrawal',
    {
      schema: {
        operationId: 'withdrawCurriculumListing',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          agreementId: uuidSchema,
        }),
        response: { 200: withdrawalSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, agreementId } = request.params;
      return service.withdrawCurriculumListing(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        agreementId,
      );
    },
  );

  app.post<{
    Params: { organizationId: string };
    Body: SubmitCurriculumPurchaseBody;
  }>(
    '/api/v1/organizations/:organizationId/curriculum-purchases',
    {
      schema: {
        operationId: 'submitCurriculumPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        body: recordSchemaOf({
          agreementId: uuidSchema,
          priceId: uuidSchema,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: orderSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.submitCurriculumPurchase(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.body,
      );
    },
  );

  app.post<{
    Params: { organizationId: string; orderId: string };
    Body: FulfillCurriculumPurchaseBody;
  }>(
    '/api/v1/organizations/:organizationId/curriculum-purchases/:orderId/fulfillment',
    {
      schema: {
        operationId: 'fulfillCurriculumPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          orderId: uuidSchema,
        }),
        body: recordSchemaOf({
          lineId: uuidSchema,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: fulfillmentSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, orderId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.fulfillCurriculumPurchase(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        orderId,
        request.body,
      );
    },
  );
}
,
} as const;

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
};

const marketplaceSchema = recordSchemaOf({
  listingId: uuidSchema,
  courseId: uuidSchema,
  courseVersionId: uuidSchema,
  title: textSchema,
  revision: integerSchema,
  supplierId: uuidSchema,
  supplierName: textSchema,
  distributorId: uuidSchema,
  distributorName: textSchema,
  priceId: uuidSchema,
  currency: textSchema,
  unitAmount: decimalText,
  licenseValidTo: nullableInstant,
});

const acquiredSchema = recordSchemaOf({
  licenseId: uuidSchema,
  courseId: uuidSchema,
  courseVersionId: uuidSchema,
  title: textSchema,
  revision: integerSchema,
  supplierId: uuidSchema,
  supplierName: textSchema,
  orderId: uuidSchema,
  listingId: uuidSchema,
  licenseStatus: textSchema,
  fulfillmentState: textSchema,
  validFrom: nullableInstant,
  validTo: nullableInstant,
  licenseEffective: booleanSchema,
});

const managedSchema = recordSchemaOf({
  listingId: uuidSchema,
  courseVersionId: uuidSchema,
  title: textSchema,
  revision: integerSchema,
  supplierId: uuidSchema,
  distributorId: uuidSchema,
  priceId: uuidSchema,
  currency: textSchema,
  unitAmount: decimalText,
  agreementState: textSchema,
  listingState: textSchema,
  withdrawnAt: nullableInstant,
});

const agreementSchema = recordSchemaOf({
  agreementId: uuidSchema,
  state: textSchema,
});

const grantSchema = recordSchemaOf({
  grantId: uuidSchema,
  assetId: uuidSchema,
  granteeId: uuidSchema,
  validTo: nullableInstant,
  revokedAt: nullableInstant,
});

const withdrawalSchema = recordSchemaOf({
  agreementId: uuidSchema,
  listingState: textSchema,
  withdrawnAt: nullableInstant,
});

const orderSchema = recordSchemaOf({
  orderId: uuidSchema,
  lineId: uuidSchema,
  courseVersionId: uuidSchema,
  priceId: uuidSchema,
  currency: textSchema,
  unitAmount: decimalText,
  state: textSchema,
});

const fulfillmentSchema = recordSchemaOf({
  orderId: uuidSchema,
  lineId: uuidSchema,
  licenseId: uuidSchema,
  fulfillmentId: uuidSchema,
  courseVersionId: uuidSchema,
  state: textSchema,
});

function organizationCredential(request: FastifyRequest, organizationId: string) {
  const selection = readRequestSelection(request.headers);
  if (selection.organizationId && selection.organizationId !== organizationId.toLowerCase()) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  if (selection.operationId || selection.siteId) {
    throw new ApiError(403, 'context_required', 'Choose an organization-wide workspace for this action.');
  }
  return bearerCredential(request.headers.authorization);
}

/**
 * Candidate route registration within the existing Commerce module.
 * The composition root must not call this until the coordinated migration,
 * scoped grants, operation registry, OpenAPI and SDK are integrated together.
 */
export function registerCurriculumCommerceRoutes(app: FastifyInstance, database: Database): void {
  const service = createCurriculumCommerceService(database);

  app.get<{
    Params: { organizationId: string };
    Querystring: { limit?: number; cursor?: string; search?: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-marketplace',
    {
      schema: {
        operationId: 'listCurriculumMarketplace',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        querystring: { ...pageQuerySchema, properties: { ...pageQuerySchema.properties, search: { type: 'string', maxLength: 200 } } },
        response: { 200: collectionSchemaOf(marketplaceSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listCurriculumMarketplace(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.get<{
    Params: { organizationId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    '/api/v1/organizations/:organizationId/acquired-curriculum',
    {
      schema: {
        operationId: 'listAcquiredCurriculum',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(acquiredSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listAcquiredCurriculum(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.get<{
    Params: { organizationId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-listings',
    {
      schema: {
        operationId: 'listManagedCurriculumListings',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(managedSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listManagedCurriculumListings(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.post<{
    Params: { organizationId: string };
    Body: GrantCurriculumDistributionRightBody;
  }>(
    '/api/v1/organizations/:organizationId/curriculum-distribution-rights',
    {
      schema: {
        operationId: 'grantCurriculumDistributionRight',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        body: recordSchemaOf({
          distributorId: uuidSchema,
          assetId: uuidSchema,
          validTo: nullableInstant,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: grantSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.grantCurriculumDistributionRight(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.body,
      );
    },
  );

  app.post<{
    Params: { organizationId: string; grantId: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-distribution-rights/:grantId/revocation',
    {
      schema: {
        operationId: 'revokeCurriculumDistributionRight',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          grantId: uuidSchema,
        }),
        response: { 200: grantSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, grantId } = request.params;
      return service.revokeCurriculumDistributionRight(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        grantId,
      );
    },
  );

  app.post<{
    Params: { organizationId: string };
    Body: ProposeCurriculumDistributionBody;
  }>(
    '/api/v1/organizations/:organizationId/curriculum-listings',
    {
      schema: {
        operationId: 'proposeCurriculumDistribution',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        body: recordSchemaOf({
          distributorId: uuidSchema,
          courseVersionId: uuidSchema,
          offeringVersionId: uuidSchema,
          priceId: uuidSchema,
          mandateValidTo: nullableInstant,
          licenseValidTo: nullableInstant,
          revenueShareAgreementId: nullableUuid,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: agreementSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.proposeCurriculumDistribution(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.body,
      );
    },
  );

  app.post<{
    Params: { organizationId: string; agreementId: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-listings/:agreementId/acceptance',
    {
      schema: {
        operationId: 'acceptCurriculumDistribution',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          agreementId: uuidSchema,
        }),
        response: { 200: agreementSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, agreementId } = request.params;
      return service.acceptCurriculumDistribution(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        agreementId,
      );
    },
  );

  app.post<{
    Params: { organizationId: string; agreementId: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum-listings/:agreementId/withdrawal',
    {
      schema: {
        operationId: 'withdrawCurriculumListing',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          agreementId: uuidSchema,
        }),
        response: { 200: withdrawalSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, agreementId } = request.params;
      return service.withdrawCurriculumListing(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        agreementId,
      );
    },
  );

  app.post<{
    Params: { organizationId: string };
    Body: SubmitCurriculumPurchaseBody;
  }>(
    '/api/v1/organizations/:organizationId/curriculum-purchases',
    {
      schema: {
        operationId: 'submitCurriculumPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        body: recordSchemaOf({
          agreementId: uuidSchema,
          priceId: uuidSchema,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: orderSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.submitCurriculumPurchase(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.body,
      );
    },
  );

  app.post<{
    Params: { organizationId: string; orderId: string };
    Body: FulfillCurriculumPurchaseBody;
  }>(
    '/api/v1/organizations/:organizationId/curriculum-purchases/:orderId/fulfillment',
    {
      schema: {
        operationId: 'fulfillCurriculumPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          orderId: uuidSchema,
        }),
        body: recordSchemaOf({
          lineId: uuidSchema,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: fulfillmentSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, orderId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.fulfillCurriculumPurchase(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        orderId,
        request.body,
      );
    },
  );
}
