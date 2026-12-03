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

const collection = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'nextCursor'],
  properties: {
    items: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
    },
    nextCursor: { type: 'string', nullable: true },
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
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'orderId', 'lineId', 'offeringVersionId', 'priceId',
              'currency', 'unitAmount', 'quantity', 'state',
            ],
            properties: {
              orderId: uuidSchema,
              lineId: uuidSchema,
              offeringVersionId: uuidSchema,
              priceId: uuidSchema,
              currency: { type: 'string' },
              unitAmount: { type: 'string' },
              quantity: { type: 'integer' },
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
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['orderId', 'lineId', 'entitlementId', 'fulfillmentId',
              'offeringVersionId', 'state'],
            properties: {
              orderId: uuidSchema,
              lineId: uuidSchema,
              entitlementId: uuidSchema,
              fulfillmentId: uuidSchema,
              offeringVersionId: uuidSchema,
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
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['orderId', 'lineId', 'entitlementId', 'fulfillmentId',
              'offeringVersionId', 'state'],
            properties: {
              orderId: uuidSchema,
              lineId: uuidSchema,
              entitlementId: uuidSchema,
              fulfillmentId: uuidSchema,
              offeringVersionId: uuidSchema,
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
              'orderId', 'invoiceId', 'invoiceLineId', 'obligationId',
              'currency', 'total', 'state',
            ],
            properties: {
              orderId: uuidSchema,
              invoiceId: uuidSchema,
              invoiceLineId: uuidSchema,
              obligationId: uuidSchema,
              currency: { type: 'string' },
              total: { type: 'string' },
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
          properties: { paymentId: uuidSchema, idempotencyKey: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['allocationId', 'invoiceLineId', 'amount', 'allocated', 'outstanding'],
            properties: {
              allocationId: uuidSchema,
              invoiceLineId: uuidSchema,
              amount: { type: 'string' },
              allocated: { type: 'string' },
              outstanding: { type: 'string' },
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
      const body = request.body as { paymentId: string; idempotencyKey: string };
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
          properties: { refundId: uuidSchema, idempotencyKey: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['allocationId', 'invoiceLineId', 'amount', 'allocated', 'outstanding'],
            properties: {
              allocationId: uuidSchema,
              invoiceLineId: uuidSchema,
              amount: { type: 'string' },
              allocated: { type: 'string' },
              outstanding: { type: 'string' },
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
      const body = request.body as { refundId: string; idempotencyKey: string };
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
            quantity: { type: 'string', pattern: '^[0-9]{1,12}(\\.[0-9]{1,6})?
    {
      schema: {
        operationId: 'listMyEntitlements',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: { 200: collection, 401: errorSchema },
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
          200: { type: 'object', additionalProperties: true },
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
        response: { 200: collection, 401: errorSchema },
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
          200: { type: 'object', additionalProperties: true },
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
        response: { 200: collection, 401: errorSchema },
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
              quantity: { type: 'string' },
              remaining: { type: 'string' },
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
        response: { 200: collection, 401: errorSchema },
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
          200: { type: 'object', additionalProperties: true },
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
        response: { 200: collection, 401: errorSchema },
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
          200: { type: 'object', additionalProperties: true },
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
        response: { 200: collection, 401: errorSchema },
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
