import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  assertIdempotencyKey,
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { createCurriculumCommerceService } from './curriculum-service.js';
import type { PaymentProvider } from './payment-provider.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { organizationCredential } from '../../foundation/organization-credential.js';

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
  pattern: '^-?[0-9]{1,18}(\\.[0-9]{1,6})?$',
} as const;

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;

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

const purchaseReadbackSchema = recordSchemaOf({
  orderId: uuidSchema,
  createdAt: { type: 'string', format: 'date-time' },
  buyerOrganizationId: uuidSchema,
  sellerOrganizationId: uuidSchema,
  orderState: textSchema,
  lineId: uuidSchema,
  lineState: textSchema,
  courseVersionId: uuidSchema,
  listingId: uuidSchema,
  title: textSchema,
  supplierId: uuidSchema,
  offeringVersionId: uuidSchema,
  priceId: uuidSchema,
  currency: textSchema,
  unitAmount: decimalText,
  listingWithdrawnAt: nullableInstant,
  obligationId: nullableUuid,
  obligationState: { ...textSchema, nullable: true },
  invoiceId: nullableUuid,
  invoiceLineId: nullableUuid,
  invoiceState: { ...textSchema, nullable: true },
  invoiceLineState: { ...textSchema, nullable: true },
  grossAllocated: { ...decimalText, nullable: true },
  refunded: { ...decimalText, nullable: true },
  netAllocated: { ...decimalText, nullable: true },
  invoiceOutstanding: { ...decimalText, nullable: true },
  fulfillmentId: nullableUuid,
  fulfillmentState: { ...textSchema, nullable: true },
  licenseId: nullableUuid,
  licenseStatus: { ...textSchema, nullable: true },
  validFrom: nullableInstant,
  validTo: nullableInstant,
  licenseEffective: booleanSchema,
  paymentReady: booleanSchema,
});

const refundState = {
  type: 'string',
  enum: ['pending', 'settled', 'failed', 'cancelled'],
} as const;

const purchasePaymentSchema = recordSchemaOf({
  paymentId: uuidSchema,
  orderId: uuidSchema,
  buyerOrganizationId: uuidSchema,
  sellerOrganizationId: uuidSchema,
  paid: decimalText,
  currency: textSchema,
  settledAt: nullableInstant,
  refundable: decimalText,
  refunds: {
    type: 'array',
    items: recordSchemaOf({
      refundId: uuidSchema,
      amount: decimalText,
      state: refundState,
      occurredAt: nullableInstant,
      reconciled: decimalText,
    }),
  },
});

const fulfillmentSchema = recordSchemaOf({
  orderId: uuidSchema,
  lineId: uuidSchema,
  licenseId: uuidSchema,
  fulfillmentId: uuidSchema,
  courseVersionId: uuidSchema,
  state: textSchema,
});

const priceSchema = recordSchemaOf({
  priceId: uuidSchema,
  offeringVersionId: uuidSchema,
  amount: decimalText,
  currency: textSchema,
  validFrom: nullableInstant,
  validTo: nullableInstant,
});

const shareDecisionProperties = {
  agreementId: uuidSchema,
  relationshipId: uuidSchema,
  revision: integerSchema,
  supplierShareBps: integerSchema,
  decision: {
    type: 'string',
    enum: ['proposed', 'accepted', 'rejected', 'withdrawn'],
  },
  validFrom: nullableInstant,
  validTo: nullableInstant,
  decidedAt: nullableInstant,
} as const;

const commercialDecisionSchema = recordSchemaOf(shareDecisionProperties);
const commercialShareSchema = recordSchemaOf({
  ...shareDecisionProperties,
  supplierId: uuidSchema,
  distributorId: uuidSchema,
  effective: booleanSchema,
});

const payableProperties = {
  payableId: uuidSchema,
  amount: decimalText,
  state: textSchema,
} as const;

const payableAccrualSchema = recordSchemaOf({
  ...payableProperties,
  payableId: nullableUuid,
});

const payableReviewSchema = recordSchemaOf({
  ...payableProperties,
  reviewId: uuidSchema,
});

const supplierPayableSchema = recordSchemaOf({
  ...payableProperties,
  orderId: uuidSchema,
  paymentId: uuidSchema,
  agreementId: uuidSchema,
  supplierId: uuidSchema,
  distributorId: uuidSchema,
  courseVersionId: uuidSchema,
  title: textSchema,
  currency: textSchema,
  netCollected: decimalText,
  expectedAmount: decimalText,
  reconciliationRequired: booleanSchema,
});

/**
 * Curriculum purchase list and detail (migration 0131). Reuses the Commerce
 * service and the organization credential boundary.
 */
function registerCurriculumPurchaseReadbackRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createCurriculumCommerceService(database);

  app.get(
    '/api/v1/organizations/:organizationId/curriculum-purchases',
    {
      schema: {
        operationId: 'listCurriculumPurchases',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ organizationId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(purchaseReadbackSchema),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listCurriculumPurchases(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/curriculum-purchases/:orderId',
    {
      schema: {
        operationId: 'getCurriculumPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          orderId: uuidSchema,
        }),
        response: { 200: purchaseReadbackSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, orderId } = request.params;
      return service.getCurriculumPurchase(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        orderId.toLowerCase(),
      );
    },
  );
}

/**
 * Curriculum marketplace routes within the existing Commerce module.
 * Migration 0071 installs the scoped database commands and runtime grants.
 */
export function registerCurriculumCommerceRoutes(
  server: FastifyInstance,
  database: Database,
  paymentProvider?: PaymentProvider,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createCurriculumCommerceService(database, paymentProvider);
  registerCurriculumPurchaseReadbackRoutes(app, database);

  app.post(
    '/api/v1/organizations/:organizationId/curriculum-purchases/:orderId/checkout',
    {
      schema: {
        operationId: 'startCurriculumCheckout',
        tags: ['Commerce'],
        summary:
          "Open hosted checkout for the buyer organization's curriculum invoice",
        description:
          'Buyer finance pays the issued invoice of an accepted curriculum purchase through the platform hosted checkout. Becomuna records the payment only from a verified provider event; the seller then fulfills the license. Becomuna pays the seller and the supplier their shares after the payout hold.',
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          orderId: uuidSchema,
        }),
        response: {
          200: recordSchemaOf({
            orderId: uuidSchema,
            invoiceId: uuidSchema,
            currency: textSchema,
            total: decimalText,
            provider: textSchema,
            checkoutUrl: { type: 'string', format: 'uri' },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, orderId } = request.params;
      return service.startCurriculumCheckout(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        orderId.toLowerCase(),
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/curriculum-purchases/:orderId/refunds',
    {
      schema: {
        operationId: 'requestCurriculumRefund',
        tags: ['Commerce'],
        summary: 'Request a refund of curriculum another organization bought',
        description:
          'Seller finance returns what the buyer organization paid online, through the payment provider. Omit amount to refund everything still refundable. Before the license is issued only the whole payment can be refunded. The refund settles only from a verified provider event; reconcile the settled refund to update the invoice and, once nothing is left paid, end the license.',
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          orderId: uuidSchema,
        }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['idempotencyKey'],
          properties: {
            amount: {
              type: 'string',
              pattern: '^[0-9]{1,12}(\\.[0-9]{1,6})?$',
            },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({
            orderId: uuidSchema,
            refundId: uuidSchema,
            amount: decimalText,
            currency: textSchema,
            state: refundState,
          }),
          ...errors,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, orderId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.requestCurriculumRefund(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        orderId.toLowerCase(),
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/curriculum-purchase-payments',
    {
      schema: {
        operationId: 'listCurriculumPurchasePayments',
        tags: ['Commerce'],
        summary: 'Online payments of curriculum orders, with their refunds',
        description:
          'Finance view, for the selling and the buying organization, of what was paid online for curriculum orders, what can still be refunded and the state of each refund.',
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ organizationId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(purchasePaymentSchema),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listCurriculumPurchasePayments(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/marketplace-access',
    {
      schema: {
        operationId: 'getMarketplaceAccess',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ organizationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            canBrowse: { type: 'boolean' },
            canOrder: { type: 'boolean' },
            canSell: { type: 'boolean' },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.getMarketplaceAccess(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
      );
    },
  );

  app.get(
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

  app.get(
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

  app.get(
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

  app.post(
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

  app.post(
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

  app.post(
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

  app.post(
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

  app.post(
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

  app.post(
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

  app.post(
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

  app.post(
    '/api/v1/organizations/:organizationId/offering-versions/:offeringVersionId/prices',
    {
      schema: {
        operationId: 'publishOfferingPrice',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          offeringVersionId: uuidSchema,
        }),
        body: recordSchemaOf({
          amount: {
            type: 'string',
            pattern: '^[0-9]{1,12}(\\.[0-9]{1,6})?$',
          },
          currency: { type: 'string', pattern: '^[A-Z]{3}$' },
          validFrom: nullableInstant,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: priceSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, offeringVersionId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.publishOfferingPrice(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        offeringVersionId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/offering-versions/:offeringVersionId/prices/:priceId/retirement',
    {
      schema: {
        operationId: 'retireOfferingPrice',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          offeringVersionId: uuidSchema,
          priceId: uuidSchema,
        }),
        body: recordSchemaOf({
          validTo: nullableInstant,
        }),
        response: { 200: priceSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, offeringVersionId, priceId } = request.params;
      assertIdempotencyKey(request, priceId);
      return service.retireOfferingPrice(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        offeringVersionId,
        priceId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/offering-versions/:offeringVersionId/prices',
    {
      schema: {
        operationId: 'listOfferingPrices',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          offeringVersionId: uuidSchema,
        }),
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(priceSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, offeringVersionId } = request.params;
      return service.listOfferingPrices(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        offeringVersionId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/curriculum-revenue-shares',
    {
      schema: {
        operationId: 'proposeCurriculumRevenueShare',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        body: recordSchemaOf({
          relationshipId: uuidSchema,
          supplierShareBps: { type: 'integer', minimum: 0, maximum: 10000 },
          validTo: nullableInstant,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: commercialDecisionSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.proposeCurriculumRevenueShare(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/curriculum-revenue-shares/:agreementId/decision',
    {
      schema: {
        operationId: 'decideCurriculumRevenueShare',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          agreementId: uuidSchema,
        }),
        body: recordSchemaOf({
          decision: {
            type: 'string',
            enum: ['accepted', 'rejected', 'withdrawn'],
          },
        }),
        response: { 200: commercialDecisionSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, agreementId } = request.params;
      assertIdempotencyKey(request, agreementId);
      return service.decideCurriculumRevenueShare(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        agreementId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/curriculum-revenue-shares',
    {
      schema: {
        operationId: 'listCurriculumRevenueShares',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(commercialShareSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listCurriculumRevenueShares(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );
  app.get(
    '/api/v1/organizations/:organizationId/curriculum-supplier-payables',
    {
      schema: {
        operationId: 'listCurriculumSupplierPayables',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(supplierPayableSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listCurriculumSupplierPayables(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/curriculum-supplier-payables/accrual',
    {
      schema: {
        operationId: 'accrueCurriculumSupplierPayable',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
        }),
        body: recordSchemaOf({
          orderId: uuidSchema,
          paymentId: uuidSchema,
        }),
        response: { 200: payableAccrualSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.accrueCurriculumSupplierPayable(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/curriculum-supplier-payables/:payableId/review',
    {
      schema: {
        operationId: 'reviewCurriculumSupplierPayable',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          payableId: uuidSchema,
        }),
        body: recordSchemaOf({
          orderId: uuidSchema,
          paymentId: uuidSchema,
          action: { type: 'string', enum: ['approve', 'reconcile'] },
          expectedAmount: {
            type: 'string',
            pattern: '^[0-9]{1,12}(\\.[0-9]{1,6})?$',
          },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: payableReviewSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, payableId } = request.params;
      assertIdempotencyKey(request, request.body.idempotencyKey);
      return service.reviewCurriculumSupplierPayable(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        payableId,
        request.body,
      );
    },
  );
}
