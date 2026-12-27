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
import { bearerCredential } from '../../foundation/identity.js';
import type { FileStorage } from '../files/storage.js';
import {
  createMaterialService,
  type Page,
  type PublishMaterial,
  type PurchaseMaterial,
} from './material-service.js';

export const text = { type: 'string' } as const;
export const bool = { type: 'boolean' } as const;
export const timestamp = { type: 'string', format: 'date-time' } as const;
export const amount = {
  type: 'string',
  pattern: '^[0-9]{1,12}(\\.[0-9]{1,6})?$',
} as const;
export const currency = { type: 'string', pattern: '^[A-Z]{3}$' } as const;
export const optional = <T extends object>(schema: T) => ({
  ...schema,
  nullable: true,
});
export const shared = { tags: ['Commerce'], security: [{ bearerAuth: [] }] };
export const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

type OrganizationPath = { organizationId: string };
type MaterialPath = { materialId: string };

/** Downloadable files that organizations sell to learners and families. */
export function registerMaterialRoutes(
  app: FastifyInstance,
  database: Database,
  storage: FileStorage | undefined,
) {
  const service = createMaterialService(database, storage);
  const organization = '/api/v1/organizations/:organizationId';
  const organizationParams = recordSchemaOf({ organizationId: uuidSchema });

  app.get(
    `${organization}/materials`,
    {
      schema: {
        ...shared,
        operationId: 'listOrganizationMaterials',
        params: organizationParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              materialId: uuidSchema,
              offeringVersionId: uuidSchema,
              title: text,
              fileName: text,
              amount: optional(amount),
              currency: optional(text),
              sold: { type: 'integer', minimum: 0 },
              createdAt: timestamp,
              withdrawnAt: optional(timestamp),
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      service.forOrganization(
        bearerCredential(request.headers.authorization),
        (request.params as OrganizationPath).organizationId,
        request.query as Page,
      ),
  );
  app.post(
    `${organization}/materials`,
    {
      schema: {
        ...shared,
        operationId: 'publishMaterial',
        params: organizationParams,
        body: recordSchemaOf({
          operationId: uuidSchema,
          assetId: uuidSchema,
          title: { type: 'string', minLength: 1, maxLength: 200 },
          description: { type: 'string', minLength: 1, maxLength: 2000 },
          fileName: { type: 'string', minLength: 1, maxLength: 200 },
          amount,
          currency,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({ materialId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) => {
      const body = request.body as PublishMaterial;
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.publish(
        bearerCredential(request.headers.authorization),
        (request.params as OrganizationPath).organizationId,
        body,
      );
    },
  );
  app.post(
    `${organization}/materials/:materialId/withdrawal`,
    {
      schema: {
        ...shared,
        operationId: 'withdrawMaterial',
        params: recordSchemaOf({
          organizationId: uuidSchema,
          materialId: uuidSchema,
        }),
        response: {
          200: recordSchemaOf({
            materialId: uuidSchema,
            withdrawnAt: timestamp,
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const path = request.params as OrganizationPath & MaterialPath;
      return service.withdraw(
        bearerCredential(request.headers.authorization),
        path.organizationId,
        path.materialId,
      );
    },
  );
  app.get(
    `${organization}/material-sales`,
    {
      schema: {
        ...shared,
        operationId: 'listOrganizationMaterialSales',
        params: organizationParams,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                orderId: uuidSchema,
                title: text,
                firstDownloadedAt: optional(timestamp),
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.sales(
        bearerCredential(request.headers.authorization),
        (request.params as OrganizationPath).organizationId,
      ),
  );
  app.get(
    '/api/v1/materials',
    {
      schema: {
        ...shared,
        operationId: 'listMaterials',
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              materialId: uuidSchema,
              title: text,
              description: text,
              sellerName: text,
              priceId: uuidSchema,
              amount,
              currency: text,
              /** False for a learner under 18, whose guardian buys instead. */
              canBuyForSelf: bool,
              owned: bool,
              /** Children the reader may buy it for, who do not have it yet. */
              children: {
                type: 'array',
                items: recordSchemaOf({ personId: uuidSchema, name: text }),
              },
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      service.forSale(
        bearerCredential(request.headers.authorization),
        request.query as Page,
      ),
  );
  app.post(
    '/api/v1/materials/:materialId/purchases',
    {
      schema: {
        ...shared,
        operationId: 'submitMaterialPurchase',
        params: recordSchemaOf({ materialId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['priceId', 'idempotencyKey'],
          properties: {
            priceId: uuidSchema,
            beneficiaryId: uuidSchema,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({
            orderId: uuidSchema,
            lineId: uuidSchema,
            offeringVersionId: uuidSchema,
            priceId: uuidSchema,
            currency: text,
            unitAmount: amount,
            quantity: { type: 'integer', minimum: 1 },
            state: text,
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const body = request.body as PurchaseMaterial;
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.purchase(
        bearerCredential(request.headers.authorization),
        (request.params as MaterialPath).materialId,
        body,
      );
    },
  );
  app.get(
    '/api/v1/me/materials',
    {
      schema: {
        ...shared,
        operationId: 'listMyMaterials',
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              entitlementId: uuidSchema,
              materialId: uuidSchema,
              title: text,
              fileName: text,
              /** The child it was bought for, or null when it is the reader's. */
              forName: optional(text),
              receivedAt: timestamp,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      service.mine(
        bearerCredential(request.headers.authorization),
        request.query as Page,
      ),
  );
  app.post(
    '/api/v1/me/materials/:entitlementId/download',
    {
      schema: {
        ...shared,
        operationId: 'createMaterialDownload',
        params: recordSchemaOf({ entitlementId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            assetId: uuidSchema,
            url: text,
            expiresInSeconds: { type: 'integer', const: 60 },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.download(
        bearerCredential(request.headers.authorization),
        (request.params as { entitlementId: string }).entitlementId,
      );
    },
  );
}
