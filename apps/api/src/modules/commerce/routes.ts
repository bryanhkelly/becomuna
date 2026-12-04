import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  assertIdempotencyKey,
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createCommerceService } from './service.js';

const nullableInstant = {
  type: 'string',
  format: 'date-time',
  nullable: true,
} as const;
const decimalText = {
  type: 'string',
  pattern: '^-?[0-9]{1,18}(\\.[0-9]{1,6})?$',
} as const;

const entitlementSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'offeringVersionId',
    'title',
    'state',
    'validFrom',
    'validTo',
  ],
  properties: {
    id: uuidSchema,
    offeringVersionId: uuidSchema,
    title: { type: 'string' },
    state: { type: 'string' },
    validFrom: nullableInstant,
    validTo: nullableInstant,
  },
} as const;

const invoiceSummarySchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'issuerId',
    'currency',
    'state',
    'issuedAt',
    'total',
    'allocated',
    'outstanding',
  ],
  properties: {
    id: uuidSchema,
    issuerId: uuidSchema,
    currency: { type: 'string' },
    state: { type: 'string' },
    issuedAt: nullableInstant,
    total: decimalText,
    allocated: decimalText,
    outstanding: decimalText,
  },
} as const;

const organizationInvoiceSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'issuerId',
    'issuerName',
    'payerOrganizationId',
    'payerName',
    'currency',
    'state',
    'issuedAt',
    'total',
    'allocated',
    'outstanding',
  ],
  properties: {
    id: uuidSchema,
    issuerId: uuidSchema,
    issuerName: { type: 'string' },
    payerOrganizationId: { type: 'string', nullable: true },
    payerName: { type: 'string', nullable: true },
    currency: { type: 'string' },
    state: { type: 'string' },
    issuedAt: nullableInstant,
    total: decimalText,
    allocated: decimalText,
    outstanding: decimalText,
  },
} as const;

function collectionOf(item: object) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['items', 'nextCursor'],
    properties: {
      items: { type: 'array', items: item },
      nextCursor: { type: 'string', nullable: true },
    },
  } as const;
}

const fulfillmentSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'orderId',
    'lineId',
    'entitlementId',
    'fulfillmentId',
    'offeringVersionId',
    'state',
  ],
  properties: {
    orderId: uuidSchema,
    lineId: uuidSchema,
    entitlementId: uuidSchema,
    fulfillmentId: uuidSchema,
    offeringVersionId: uuidSchema,
    state: { type: 'string' },
  },
} as const;

const allocationSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'allocationId',
    'invoiceLineId',
    'amount',
    'allocated',
    'outstanding',
  ],
  properties: {
    allocationId: uuidSchema,
    invoiceLineId: uuidSchema,
    amount: decimalText,
    allocated: decimalText,
    outstanding: decimalText,
  },
} as const;

const purchaseSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'orderId',
    'lineId',
    'offeringVersionId',
    'priceId',
    'currency',
    'unitAmount',
    'quantity',
    'state',
  ],
  properties: {
    orderId: uuidSchema,
    lineId: uuidSchema,
    offeringVersionId: uuidSchema,
    priceId: uuidSchema,
    currency: { type: 'string' },
    unitAmount: decimalText,
    quantity: { type: 'integer', minimum: 1 },
    state: { type: 'string' },
  },
} as const;

export function registerCommerceRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createCommerceService(database);

  app.post(
    '/api/v1/purchases',
    {
      schema: {
        operationId: 'submitPersonalPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['deploymentId', 'priceId', 'idempotencyKey'],
          properties: {
            deploymentId: uuidSchema,
            priceId: uuidSchema,
            idempotencyKey: uuidSchema,
          },
        },
        response: {
          200: purchaseSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const body = request.body as {
        deploymentId: string;
        priceId: string;
        idempotencyKey: string;
      };
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.submitPersonalPurchase(
        bearerCredential(request.headers.authorization),
        body,
      );
    },
  );

  app.post(
    '/api/v1/guardian-purchases',
    {
      schema: {
        operationId: 'submitGuardianPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'deploymentId',
            'priceId',
            'beneficiaryId',
            'idempotencyKey',
          ],
          properties: {
            deploymentId: uuidSchema,
            priceId: uuidSchema,
            beneficiaryId: uuidSchema,
            idempotencyKey: uuidSchema,
          },
        },
        response: {
          200: purchaseSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const body = request.body as {
        deploymentId: string;
        priceId: string;
        beneficiaryId: string;
        idempotencyKey: string;
      };
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.submitGuardianPurchase(
        bearerCredential(request.headers.authorization),
        body,
      );
    },
  );

  app.post(
    '/api/v1/institutional-purchases',
    {
      schema: {
        operationId: 'submitInstitutionalPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'organizationId',
            'deploymentId',
            'priceId',
            'quantity',
            'idempotencyKey',
          ],
          properties: {
            organizationId: uuidSchema,
            deploymentId: uuidSchema,
            priceId: uuidSchema,
            quantity: { type: 'integer', minimum: 1, maximum: 10000 },
            idempotencyKey: uuidSchema,
          },
        },
        response: {
          200: purchaseSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const body = request.body as {
        organizationId: string;
        deploymentId: string;
        priceId: string;
        quantity: number;
        idempotencyKey: string;
      };
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.submitInstitutionalPurchase(
        bearerCredential(request.headers.authorization),
        body,
      );
    },
  );

  app.post(
    '/api/v1/purchases/:orderId/free-fulfillment',
    {
      schema: {
        operationId: 'fulfillFreePersonalPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['orderId'],
          properties: { orderId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['idempotencyKey'],
          properties: { idempotencyKey: uuidSchema },
        },
        response: {
          200: fulfillmentSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      const { idempotencyKey } = request.body as { idempotencyKey: string };
      assertIdempotencyKey(request, idempotencyKey);
      return service.fulfillFreePersonalPurchase(
        bearerCredential(request.headers.authorization),
        orderId,
        idempotencyKey,
      );
    },
  );

  app.post(
    '/api/v1/purchases/:orderId/paid-fulfillment',
    {
      schema: {
        operationId: 'fulfillPaidPersonalPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['orderId'],
          properties: { orderId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['idempotencyKey'],
          properties: { idempotencyKey: uuidSchema },
        },
        response: {
          200: fulfillmentSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      const { idempotencyKey } = request.body as { idempotencyKey: string };
      assertIdempotencyKey(request, idempotencyKey);
      return service.fulfillPaidPersonalPurchase(
        bearerCredential(request.headers.authorization),
        orderId,
        idempotencyKey,
      );
    },
  );

  app.post(
    '/api/v1/purchases/:orderId/invoice',
    {
      schema: {
        operationId: 'invoicePersonalPurchase',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['orderId'],
          properties: { orderId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'orderId',
              'invoiceId',
              'invoiceLineId',
              'obligationId',
              'currency',
              'total',
              'state',
            ],
            properties: {
              orderId: uuidSchema,
              invoiceId: uuidSchema,
              invoiceLineId: uuidSchema,
              obligationId: uuidSchema,
              currency: { type: 'string' },
              total: decimalText,
              state: { type: 'string' },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      assertIdempotencyKey(request, orderId);
      return service.invoicePersonalPurchase(
        bearerCredential(request.headers.authorization),
        orderId,
      );
    },
  );

  app.post(
    '/api/v1/purchases/:orderId/payment-allocations',
    {
      schema: {
        operationId: 'allocatePersonalPurchasePayment',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['orderId'],
          properties: { orderId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['paymentId', 'idempotencyKey'],
          properties: {
            paymentId: uuidSchema,
            idempotencyKey: uuidSchema,
          },
        },
        response: {
          200: allocationSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      const body = request.body as {
        paymentId: string;
        idempotencyKey: string;
      };
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.allocatePersonalPurchasePayment(
        bearerCredential(request.headers.authorization),
        orderId,
        body,
      );
    },
  );

  app.post(
    '/api/v1/purchases/:orderId/refund-allocations',
    {
      schema: {
        operationId: 'reconcilePersonalPurchaseRefund',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['orderId'],
          properties: { orderId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['refundId', 'idempotencyKey'],
          properties: {
            refundId: uuidSchema,
            idempotencyKey: uuidSchema,
          },
        },
        response: {
          200: allocationSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      const body = request.body as {
        refundId: string;
        idempotencyKey: string;
      };
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.reconcilePersonalPurchaseRefund(
        bearerCredential(request.headers.authorization),
        orderId,
        body,
      );
    },
  );

  app.post(
    '/api/v1/benefits/:benefitId/reservations',
    {
      schema: {
        operationId: 'reserveOrReleaseLearnerBenefit',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['benefitId'],
          properties: { benefitId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId', 'kind', 'quantity', 'idempotencyKey'],
          properties: {
            enrollmentId: uuidSchema,
            kind: { type: 'string', enum: ['reserve', 'release'] },
            quantity: {
              type: 'string',
              pattern: '^[0-9]{1,12}(\\.[0-9]{1,6})?$',
            },
            predecessorId: uuidSchema,
            idempotencyKey: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['entryId', 'benefitId', 'kind', 'quantity', 'remaining'],
            properties: {
              entryId: uuidSchema,
              benefitId: uuidSchema,
              kind: { type: 'string', enum: ['reserve', 'release'] },
              quantity: decimalText,
              remaining: decimalText,
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { benefitId } = request.params as { benefitId: string };
      const body = request.body as {
        enrollmentId: string;
        kind: 'reserve' | 'release';
        quantity: string;
        predecessorId?: string;
        idempotencyKey: string;
      };
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.reserveOrReleaseLearnerBenefit(
        bearerCredential(request.headers.authorization),
        benefitId,
        body,
      );
    },
  );

  app.get(
    '/api/v1/entitlements',
    {
      schema: {
        operationId: 'listMyEntitlements',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: collectionOf(entitlementSchema),
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.entitlements(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/benefits/:benefitId/balance',
    {
      schema: {
        operationId: 'getMyBenefitBalance',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['benefitId'],
          properties: { benefitId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'id',
              'unit',
              'currency',
              'authorizedQuantity',
              'remaining',
              'validFrom',
              'validTo',
            ],
            properties: {
              id: uuidSchema,
              unit: { type: 'string' },
              currency: { type: 'string', nullable: true },
              authorizedQuantity: decimalText,
              remaining: decimalText,
              validFrom: nullableInstant,
              validTo: nullableInstant,
            },
          },
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { benefitId: string };
      return service.benefitBalance(
        bearerCredential(request.headers.authorization),
        params.benefitId,
      );
    },
  );

  app.get(
    '/api/v1/invoices',
    {
      schema: {
        operationId: 'listInvoices',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: collectionOf(invoiceSummarySchema),
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.invoices(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/invoices/:invoiceId',
    {
      schema: {
        operationId: 'getInvoice',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['invoiceId'],
          properties: { invoiceId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'id',
              'issuerId',
              'issuerName',
              'payerPersonId',
              'payerOrganizationId',
              'currency',
              'state',
              'issuedAt',
              'total',
              'allocated',
              'outstanding',
              'lines',
            ],
            properties: {
              id: uuidSchema,
              issuerId: uuidSchema,
              issuerName: { type: 'string' },
              payerPersonId: { type: 'string', nullable: true },
              payerOrganizationId: { type: 'string', nullable: true },
              currency: { type: 'string' },
              state: { type: 'string' },
              issuedAt: nullableInstant,
              total: decimalText,
              allocated: decimalText,
              outstanding: decimalText,
              lines: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'id',
                    'description',
                    'amount',
                    'allocated',
                    'outstanding',
                  ],
                  properties: {
                    id: uuidSchema,
                    description: { type: 'string', nullable: true },
                    amount: { ...decimalText, nullable: true },
                    allocated: { ...decimalText, nullable: true },
                    outstanding: { ...decimalText, nullable: true },
                  },
                },
              },
            },
          },
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { invoiceId: string };
      return service.invoice(
        bearerCredential(request.headers.authorization),
        params.invoiceId,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/invoices',
    {
      schema: {
        operationId: 'listOrganizationInvoices',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId'],
          properties: { organizationId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: collectionOf(organizationInvoiceSchema),
          401: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { organizationId: string };
      return service.organizationInvoices(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );
}
