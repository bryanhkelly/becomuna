import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  assertIdempotencyKey,
  collectionSchemaOf as collectionOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import type { PaymentProvider } from './payment-provider.js';
import { createCommerceService } from './service.js';
import { registerCurriculumCommerceRoutes } from './curriculum-routes.js';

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

const completionPolicySchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'policyId',
    'code',
    'revision',
    'requiresCourseCompletion',
    'minimumVerifiedMinutes',
    'requiresFinalGrade',
  ],
  properties: {
    policyId: uuidSchema,
    code: { type: 'string' },
    revision: { type: 'integer' },
    requiresCourseCompletion: { type: 'boolean' },
    minimumVerifiedMinutes: { type: 'integer', nullable: true },
    requiresFinalGrade: { type: 'boolean' },
  },
} as const;

const completionLearnerSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'classEnrollmentId',
    'personId',
    'givenName',
    'familyName',
    'state',
    'evidence',
    'completion',
    'reversedAt',
    'reversalReason',
  ],
  properties: {
    classEnrollmentId: uuidSchema,
    personId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    state: { type: 'string' },
    evidence: {
      type: 'object',
      nullable: true,
      additionalProperties: false,
      required: [
        'activityCount',
        'completedActivityCount',
        'verifiedMinutes',
        'finalGradeRecorded',
        'missing',
      ],
      properties: {
        activityCount: { type: 'integer' },
        completedActivityCount: { type: 'integer' },
        verifiedMinutes: decimalText,
        finalGradeRecorded: { type: 'boolean' },
        missing: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['activities', 'verified_time', 'final_grade'],
          },
        },
      },
    },
    completion: {
      type: 'object',
      nullable: true,
      additionalProperties: false,
      required: ['outcomeId', 'completedAt', 'awardActive'],
      properties: {
        outcomeId: uuidSchema,
        completedAt: { type: 'string', format: 'date-time' },
        awardActive: { type: 'boolean' },
      },
    },
    reversedAt: nullableInstant,
    reversalReason: { type: 'string', nullable: true },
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
  paymentProvider?: PaymentProvider,
): void {
  const service = createCommerceService(database, paymentProvider);
  registerCurriculumCommerceRoutes(app, database, paymentProvider);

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
            idempotencyKey: idempotencyKeySchema,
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
            idempotencyKey: idempotencyKeySchema,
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
            idempotencyKey: idempotencyKeySchema,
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
          properties: { idempotencyKey: idempotencyKeySchema },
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
          properties: { idempotencyKey: idempotencyKeySchema },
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

  app.get(
    '/api/v1/deployments/:deploymentId/prices',
    {
      schema: {
        operationId: 'listDeploymentPurchasePrices',
        tags: ['Commerce'],
        summary: 'List current purchase prices for a visible deployment',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['deploymentId'],
          properties: { deploymentId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items', 'policies', 'seatsAvailable'],
            properties: {
              seatsAvailable: {
                type: 'boolean',
                description:
                  'Whether an open Class of this deployment still has room. A check, not a hold: enrollment enforces capacity.',
              },
              policies: {
                type: 'object',
                nullable: true,
                description:
                  'Merchant-of-record policies to show before payment; null when online payment is not configured.',
                additionalProperties: false,
                required: ['termsUrl', 'refundPolicyUrl', 'supportUrl'],
                properties: {
                  termsUrl: { type: 'string', nullable: true },
                  refundPolicyUrl: { type: 'string', nullable: true },
                  supportUrl: { type: 'string', nullable: true },
                },
              },
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['priceId', 'amount', 'currency', 'validTo'],
                  properties: {
                    priceId: uuidSchema,
                    amount: decimalText,
                    currency: { type: 'string' },
                    validTo: nullableInstant,
                  },
                },
              },
            },
          },
          400: errorSchema,
          401: errorSchema,
        },
      },
    },
    async (request) => {
      const { deploymentId } = request.params as { deploymentId: string };
      return service.deploymentPurchasePrices(
        bearerCredential(request.headers.authorization),
        deploymentId,
      );
    },
  );

  app.post(
    '/api/v1/purchases/:orderId/checkout',
    {
      schema: {
        operationId: 'startPersonalPurchaseCheckout',
        tags: ['Commerce'],
        summary: "Open hosted checkout for the buyer's purchase",
        description:
          "Issues the buyer's invoice when needed and returns a hosted payment page for its exact total. Payment is recorded only from a verified provider event, and enrollment remains a separate fulfillment step.",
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
              'currency',
              'total',
              'provider',
              'checkoutUrl',
            ],
            properties: {
              orderId: uuidSchema,
              invoiceId: uuidSchema,
              currency: { type: 'string' },
              total: decimalText,
              provider: { type: 'string' },
              checkoutUrl: { type: 'string', format: 'uri' },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      assertIdempotencyKey(request, orderId);
      return service.startPersonalPurchaseCheckout(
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
            idempotencyKey: idempotencyKeySchema,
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
            idempotencyKey: idempotencyKeySchema,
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
    '/api/v1/purchases/:orderId/refunds',
    {
      schema: {
        operationId: 'requestPersonalPurchaseRefund',
        tags: ['Commerce'],
        summary: 'Request a provider refund of a hosted-checkout purchase',
        description:
          'Seller finance requests a refund through the payment provider. The refund settles only from a verified provider event; reconcile the settled refund to revoke access. Omit amount to refund the remaining refundable amount.',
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
          properties: {
            amount: {
              type: 'string',
              pattern: '^[0-9]{1,12}(\\.[0-9]{1,6})?$',
            },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['orderId', 'refundId', 'amount', 'currency', 'state'],
            properties: {
              orderId: uuidSchema,
              refundId: uuidSchema,
              amount: decimalText,
              currency: { type: 'string' },
              state: {
                type: 'string',
                enum: ['pending', 'settled', 'failed', 'cancelled'],
              },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      const body = request.body as { amount?: string; idempotencyKey: string };
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.requestPersonalPurchaseRefund(
        bearerCredential(request.headers.authorization),
        orderId,
        body,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/purchase-payments',
    {
      schema: {
        operationId: 'listOrganizationPurchasePayments',
        tags: ['Commerce'],
        summary: 'Hosted-checkout purchases sold by an organization',
        description:
          'Seller finance view of provider-collected personal purchases with their refunds. Visible only with finance authority.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId'],
          properties: { organizationId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'orderId',
                    'invoiceId',
                    'buyerPersonId',
                    'lineState',
                    'paymentId',
                    'paymentReference',
                    'paid',
                    'currency',
                    'settledAt',
                    'refundable',
                    'refunds',
                  ],
                  properties: {
                    orderId: uuidSchema,
                    invoiceId: uuidSchema,
                    buyerPersonId: uuidSchema,
                    lineState: { type: 'string' },
                    paymentId: uuidSchema,
                    paymentReference: { type: 'string' },
                    paid: decimalText,
                    currency: { type: 'string' },
                    settledAt: nullableInstant,
                    refundable: decimalText,
                    refunds: {
                      type: 'array',
                      items: {
                        type: 'object',
                        additionalProperties: false,
                        required: [
                          'refundId',
                          'amount',
                          'state',
                          'occurredAt',
                          'reconciled',
                        ],
                        properties: {
                          refundId: uuidSchema,
                          amount: decimalText,
                          state: { type: 'string' },
                          occurredAt: nullableInstant,
                          reconciled: decimalText,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          401: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { organizationId: string };
      return service.organizationPurchasePayments(
        bearerCredential(request.headers.authorization),
        params.organizationId,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/purchase-disputes',
    {
      schema: {
        operationId: 'listOrganizationPurchaseDisputes',
        tags: ['Commerce'],
        summary: 'Payment disputes on purchases sold by an organization',
        description:
          'Seller finance view of provider disputes (chargebacks) on hosted-checkout purchases, open disputes first. A dispute does not change access by itself. Visible only with finance authority.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId'],
          properties: { organizationId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'disputeId',
                    'orderId',
                    'paymentId',
                    'paymentReference',
                    'amount',
                    'currency',
                    'reason',
                    'state',
                    'evidenceDueBy',
                    'openedAt',
                    'closedAt',
                    'updatedAt',
                  ],
                  properties: {
                    disputeId: uuidSchema,
                    orderId: uuidSchema,
                    paymentId: uuidSchema,
                    paymentReference: { type: 'string' },
                    amount: decimalText,
                    currency: { type: 'string' },
                    reason: { type: 'string' },
                    state: {
                      type: 'string',
                      enum: [
                        'warning_needs_response',
                        'warning_under_review',
                        'warning_closed',
                        'needs_response',
                        'under_review',
                        'won',
                        'lost',
                        'prevented',
                      ],
                    },
                    evidenceDueBy: nullableInstant,
                    openedAt: nullableInstant,
                    closedAt: nullableInstant,
                    updatedAt: nullableInstant,
                  },
                },
              },
            },
          },
          401: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { organizationId: string };
      return service.organizationPurchaseDisputes(
        bearerCredential(request.headers.authorization),
        params.organizationId,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/payout-account',
    {
      schema: {
        operationId: 'getOrganizationPayoutAccount',
        tags: ['Commerce'],
        summary: "An organization's seller payout account",
        description:
          'Becomuna collects online payments as merchant of record and pays each seller through its own connected provider account. Visible only with finance authority; `account` is null until finance opens one.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId'],
          properties: { organizationId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['available', 'account'],
            properties: {
              available: {
                type: 'boolean',
                description: 'Whether seller payouts are configured.',
              },
              account: {
                type: 'object',
                nullable: true,
                additionalProperties: false,
                required: [
                  'accountId',
                  'state',
                  'payoutsEnabled',
                  'feeBasisPoints',
                  'updatedAt',
                ],
                properties: {
                  accountId: uuidSchema,
                  state: {
                    type: 'string',
                    enum: ['onboarding', 'restricted', 'active'],
                  },
                  payoutsEnabled: { type: 'boolean' },
                  feeBasisPoints: {
                    type: 'integer',
                    minimum: 0,
                    maximum: 10000,
                    description: 'Platform fee on each sale; 100 is 1%.',
                  },
                  updatedAt: nullableInstant,
                },
              },
            },
          },
          401: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { organizationId: string };
      return service.payoutAccount(
        bearerCredential(request.headers.authorization),
        params.organizationId,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/payout-account/onboarding',
    {
      schema: {
        operationId: 'startOrganizationPayoutOnboarding',
        tags: ['Commerce'],
        summary: 'Open payout onboarding for an organization',
        description:
          "Opens the organization's connected provider account when it has none, then returns a single-use provider onboarding page. Payouts start only after the provider reports the account enabled. Requires finance authority.",
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId'],
          properties: { organizationId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['onboardingUrl'],
            properties: {
              onboardingUrl: { type: 'string', format: 'uri' },
            },
          },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { organizationId: string };
      assertIdempotencyKey(request, params.organizationId);
      return service.startPayoutOnboarding(
        bearerCredential(request.headers.authorization),
        params.organizationId,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/seller-transfers',
    {
      schema: {
        operationId: 'listOrganizationSellerTransfers',
        tags: ['Commerce'],
        summary: 'Seller payout statement',
        description:
          "Transfers of the organization's net share of each online sale, newest first: gross sale after earlier refunds, platform fee, the curriculum supplier's share Becomuna paid directly, net transferred and the part reversed for later refunds. Visible only with finance authority.",
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId'],
          properties: { organizationId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'transferId',
                    'orderId',
                    'paymentReference',
                    'transferReference',
                    'gross',
                    'fee',
                    'net',
                    'reversed',
                    'supplierShare',
                    'currency',
                    'createdAt',
                  ],
                  properties: {
                    transferId: uuidSchema,
                    orderId: uuidSchema,
                    paymentReference: { type: 'string' },
                    transferReference: { type: 'string' },
                    gross: decimalText,
                    fee: decimalText,
                    net: decimalText,
                    reversed: decimalText,
                    supplierShare: decimalText,
                    currency: { type: 'string' },
                    createdAt: nullableInstant,
                  },
                },
              },
            },
          },
          401: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { organizationId: string };
      return service.organizationSellerTransfers(
        bearerCredential(request.headers.authorization),
        params.organizationId,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/supplier-transfers',
    {
      schema: {
        operationId: 'listOrganizationSupplierTransfers',
        tags: ['Commerce'],
        summary: 'Curriculum supplier payout statement',
        description:
          "What Becomuna paid the organization as a curriculum supplier, newest first: its accepted share of each distributor's sale and the part taken back for later refunds and lost disputes. Visible only with finance authority.",
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId'],
          properties: { organizationId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'transferId',
                    'orderId',
                    'payableId',
                    'distributorId',
                    'courseVersionId',
                    'title',
                    'transferReference',
                    'amount',
                    'reversed',
                    'currency',
                    'createdAt',
                  ],
                  properties: {
                    transferId: uuidSchema,
                    orderId: uuidSchema,
                    payableId: uuidSchema,
                    distributorId: uuidSchema,
                    courseVersionId: uuidSchema,
                    title: { type: 'string' },
                    transferReference: { type: 'string' },
                    amount: decimalText,
                    reversed: decimalText,
                    currency: { type: 'string' },
                    createdAt: nullableInstant,
                  },
                },
              },
            },
          },
          401: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { organizationId: string };
      return service.organizationSupplierTransfers(
        bearerCredential(request.headers.authorization),
        params.organizationId,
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
            idempotencyKey: idempotencyKeySchema,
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
    '/api/v1/me/funding',
    {
      schema: {
        operationId: 'listMyFunding',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        description:
          'Funding a sponsor gave the reader, or a child the reader has authority over, with what is left of it.',
        querystring: pageQuerySchema,
        response: {
          200: collectionOf({
            type: 'object',
            additionalProperties: false,
            required: [
              'id',
              'learnerId',
              'forName',
              'sponsorName',
              'programName',
              'unit',
              'currency',
              'quantity',
              'remaining',
              'validTo',
            ],
            properties: {
              id: uuidSchema,
              learnerId: uuidSchema,
              forName: { type: 'string', nullable: true },
              sponsorName: { type: 'string' },
              programName: { type: 'string', nullable: true },
              unit: {
                type: 'string',
                enum: ['money', 'session', 'class', 'credit'],
              },
              currency: { type: 'string', nullable: true },
              quantity: decimalText,
              remaining: decimalText,
              validTo: nullableInstant,
            },
          }),
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.myFunding(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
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

  const key = {
    type: 'string',
    minLength: 8,
    maxLength: 128,
  } as const;

  app.post(
    '/api/v1/funding-opportunities',
    {
      schema: {
        operationId: 'publishFundingOpportunity',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'sponsorId',
            'reference',
            'title',
            'amount',
            'currency',
            'idempotencyKey',
          ],
          properties: {
            sponsorId: uuidSchema,
            reference: { type: 'string', minLength: 1, maxLength: 64 },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            amount: decimalText,
            currency: { type: 'string', minLength: 3, maxLength: 3 },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['opportunityId', 'programVersionId', 'state'],
            properties: {
              opportunityId: uuidSchema,
              programVersionId: uuidSchema,
              state: { type: 'string' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      return service.publishFundingOpportunity(
        bearerCredential(request.headers.authorization),
        request.body as {
          sponsorId: string;
          reference: string;
          title: string;
          amount: string;
          currency: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/funding-applications',
    {
      schema: {
        operationId: 'submitFundingApplication',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'opportunityId',
            'applicantOrganizationId',
            'amount',
            'currency',
            'idempotencyKey',
          ],
          properties: {
            opportunityId: uuidSchema,
            applicantOrganizationId: uuidSchema,
            amount: decimalText,
            currency: { type: 'string', minLength: 3, maxLength: 3 },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['applicationId', 'opportunityId', 'state'],
            properties: {
              applicationId: uuidSchema,
              opportunityId: uuidSchema,
              state: { type: 'string' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      return service.submitFundingApplication(
        bearerCredential(request.headers.authorization),
        request.body as {
          opportunityId: string;
          applicantOrganizationId: string;
          amount: string;
          currency: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/funding-applications/:applicationId/award',
    {
      schema: {
        operationId: 'awardFundingApplication',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['applicationId'],
          properties: { applicationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'deploymentId',
            'amount',
            'learnerId',
            'quantity',
            'unit',
            'idempotencyKey',
          ],
          properties: {
            deploymentId: uuidSchema,
            amount: decimalText,
            learnerId: uuidSchema,
            quantity: decimalText,
            unit: {
              type: 'string',
              enum: ['money', 'session', 'class', 'credit'],
            },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['awardId', 'allocationId', 'benefitId', 'state'],
            properties: {
              awardId: uuidSchema,
              allocationId: uuidSchema,
              benefitId: uuidSchema,
              state: { type: 'string' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      const params = request.params as { applicationId: string };
      return service.awardFundingApplication(
        bearerCredential(request.headers.authorization),
        params.applicationId,
        request.body as {
          deploymentId: string;
          amount: string;
          learnerId: string;
          quantity: string;
          unit: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/funding-claims',
    {
      schema: {
        operationId: 'submitFundingClaim',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['allocationId', 'amount', 'idempotencyKey'],
          properties: {
            allocationId: uuidSchema,
            amount: decimalText,
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['claimId', 'allocationId', 'state', 'amount'],
            properties: {
              claimId: uuidSchema,
              allocationId: uuidSchema,
              state: { type: 'string' },
              amount: decimalText,
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      return service.submitFundingClaim(
        bearerCredential(request.headers.authorization),
        request.body as {
          allocationId: string;
          amount: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/funding-claims/:claimId/disbursements',
    {
      schema: {
        operationId: 'reconcileFundingDisbursement',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['claimId'],
          properties: { claimId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['amount', 'reference', 'idempotencyKey'],
          properties: {
            amount: decimalText,
            reference: { type: 'string', minLength: 1, maxLength: 128 },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['disbursementId', 'claimId', 'state', 'amount'],
            properties: {
              disbursementId: uuidSchema,
              claimId: uuidSchema,
              state: { type: 'string' },
              amount: decimalText,
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      const params = request.params as { claimId: string };
      return service.reconcileFundingDisbursement(
        bearerCredential(request.headers.authorization),
        params.claimId,
        request.body as {
          amount: string;
          reference: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/professional-service-requests',
    {
      schema: {
        operationId: 'requestProfessionalService',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'deploymentId',
            'learnerId',
            'summary',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            deploymentId: uuidSchema,
            learnerId: uuidSchema,
            summary: { type: 'string', maxLength: 500 },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['requestId', 'operationId', 'state'],
            properties: {
              requestId: uuidSchema,
              operationId: uuidSchema,
              state: { type: 'string' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      return service.requestProfessionalService(
        bearerCredential(request.headers.authorization),
        request.body as {
          operationId: string;
          deploymentId: string;
          learnerId: string;
          summary: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/professional-service-requests/:requestId/engagements',
    {
      schema: {
        operationId: 'matchProfessionalEngagement',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['requestId'],
          properties: { requestId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'providerId',
            'ownerId',
            'rate',
            'currency',
            'idempotencyKey',
          ],
          properties: {
            providerId: uuidSchema,
            ownerId: uuidSchema,
            rate: decimalText,
            currency: { type: 'string', minLength: 3, maxLength: 3 },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['engagementId', 'requestId', 'state'],
            properties: {
              engagementId: uuidSchema,
              requestId: uuidSchema,
              state: { type: 'string' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      const params = request.params as { requestId: string };
      return service.matchProfessionalEngagement(
        bearerCredential(request.headers.authorization),
        params.requestId,
        request.body as {
          providerId: string;
          ownerId: string;
          rate: string;
          currency: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/professional-engagements/:engagementId/completion',
    {
      schema: {
        operationId: 'completeProfessionalEngagement',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['engagementId'],
          properties: { engagementId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['quantity', 'amount', 'idempotencyKey'],
          properties: {
            quantity: decimalText,
            amount: decimalText,
            evidenceId: { ...uuidSchema, nullable: true },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['engagementId', 'earningId', 'state', 'amount'],
            properties: {
              engagementId: uuidSchema,
              earningId: uuidSchema,
              state: { type: 'string' },
              amount: decimalText,
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      const params = request.params as { engagementId: string };
      return service.completeProfessionalEngagement(
        bearerCredential(request.headers.authorization),
        params.engagementId,
        request.body as {
          quantity: string;
          amount: string;
          evidenceId?: string | null;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/subscriptions/:subscriptionId/cancellation',
    {
      schema: {
        operationId: 'cancelSubscription',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['subscriptionId'],
          properties: { subscriptionId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['subscriptionId', 'state', 'endsAt'],
            properties: {
              subscriptionId: uuidSchema,
              state: { type: 'string' },
              endsAt: { type: 'string', format: 'date-time' },
            },
          },
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { subscriptionId: string };
      return service.cancelSubscription(
        bearerCredential(request.headers.authorization),
        params.subscriptionId,
      );
    },
  );

  app.post(
    '/api/v1/content-licenses',
    {
      schema: {
        operationId: 'issueContentLicense',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'courseVersionId',
            'licenseeId',
            'validFrom',
            'idempotencyKey',
          ],
          properties: {
            courseVersionId: uuidSchema,
            licenseeId: uuidSchema,
            validFrom: { type: 'string', format: 'date-time' },
            validTo: { type: 'string', format: 'date-time', nullable: true },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['licenseId', 'status', 'validTo'],
            properties: {
              licenseId: uuidSchema,
              status: { type: 'string' },
              validTo: nullableInstant,
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      return service.issueContentLicense(
        bearerCredential(request.headers.authorization),
        request.body as {
          courseVersionId: string;
          licenseeId: string;
          validFrom: string;
          validTo?: string | null;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/completion-policies',
    {
      schema: {
        operationId: 'publishCompletionPolicy',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'ownerId',
            'code',
            'revision',
            'requiresCourseCompletion',
            'requiresVerifiedTime',
            'idempotencyKey',
          ],
          properties: {
            ownerId: uuidSchema,
            code: { type: 'string', minLength: 1, maxLength: 64 },
            revision: { type: 'integer', minimum: 1 },
            requiresCourseCompletion: { type: 'boolean' },
            requiresVerifiedTime: { type: 'boolean' },
            minimumVerifiedMinutes: {
              type: 'integer',
              minimum: 0,
              nullable: true,
            },
            rules: { type: 'object', additionalProperties: true },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['policyId', 'code', 'revision', 'state'],
            properties: {
              policyId: uuidSchema,
              code: { type: 'string' },
              revision: { type: 'integer' },
              state: { type: 'string' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      return service.publishCompletionPolicy(
        bearerCredential(request.headers.authorization),
        request.body as {
          ownerId: string;
          code: string;
          revision: number;
          requiresCourseCompletion: boolean;
          requiresVerifiedTime: boolean;
          minimumVerifiedMinutes?: number | null;
          rules?: Record<string, unknown>;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/completion-policy-adoptions',
    {
      schema: {
        operationId: 'adoptClassCompletionPolicy',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['policyId', 'idempotencyKey'],
          properties: {
            policyId: uuidSchema,
            validFrom: { type: 'string', format: 'date-time' },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['adoptionId', 'classId', 'policyId', 'validFrom'],
            properties: {
              adoptionId: uuidSchema,
              classId: uuidSchema,
              policyId: uuidSchema,
              validFrom: { type: 'string', format: 'date-time' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      return service.adoptClassCompletionPolicy(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.body as {
          policyId: string;
          validFrom?: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/class-enrollments/:classEnrollmentId/completion',
    {
      schema: {
        operationId: 'recordClassCompletion',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classEnrollmentId'],
          properties: { classEnrollmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['policyId', 'idempotencyKey'],
          properties: {
            policyId: uuidSchema,
            result: { type: 'object', additionalProperties: true },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['outcomeId', 'classEnrollmentId', 'kind', 'policyId'],
            properties: {
              outcomeId: uuidSchema,
              classEnrollmentId: uuidSchema,
              kind: { type: 'string' },
              policyId: uuidSchema,
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      assertIdempotencyKey(
        request,
        (request.body as { idempotencyKey: string }).idempotencyKey,
      );
      const params = request.params as { classEnrollmentId: string };
      return service.recordClassCompletion(
        bearerCredential(request.headers.authorization),
        params.classEnrollmentId,
        request.body as {
          policyId: string;
          result?: Record<string, unknown>;
          idempotencyKey: string;
        },
      );
    },
  );

  const classParams = {
    type: 'object',
    additionalProperties: false,
    required: ['classId'],
    properties: { classId: uuidSchema },
  } as const;

  app.get(
    '/api/v1/classes/:classId/completion',
    {
      schema: {
        operationId: 'getClassCompletion',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: classParams,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'canManage',
              'hasFinalGradeCheckpoint',
              'policy',
              'policyOptions',
            ],
            properties: {
              canManage: { type: 'boolean' },
              hasFinalGradeCheckpoint: { type: 'boolean' },
              policy: { ...completionPolicySchema, nullable: true },
              policyOptions: { type: 'array', items: completionPolicySchema },
            },
          },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.classCompletion(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/completion-learners',
    {
      schema: {
        operationId: 'listClassCompletionLearners',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: classParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionOf(completionLearnerSchema),
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.classCompletionLearners(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/class-enrollments/:classEnrollmentId/completion-reversal',
    {
      schema: {
        operationId: 'reverseClassCompletion',
        tags: ['Commerce'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classEnrollmentId'],
          properties: { classEnrollmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['outcomeId', 'reason', 'idempotencyKey'],
          properties: {
            outcomeId: uuidSchema,
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['reversalId', 'classEnrollmentId', 'state'],
            properties: {
              reversalId: uuidSchema,
              classEnrollmentId: uuidSchema,
              state: { type: 'string' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const body = request.body as {
        outcomeId: string;
        reason: string;
        idempotencyKey: string;
      };
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.reverseClassCompletion(
        bearerCredential(request.headers.authorization),
        (request.params as { classEnrollmentId: string }).classEnrollmentId,
        body,
      );
    },
  );
}
