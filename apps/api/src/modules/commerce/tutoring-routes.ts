import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  assertIdempotencyKey,
  collectionSchemaOf,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  projectionPageProperties,
  projectionPageQuerySchema,
} from '../../foundation/projection-page.js';
import {
  amount,
  bool,
  currency,
  errors,
  optional,
  shared,
  text,
  timestamp,
} from './material-routes.js';
import { createTutoringService } from './tutoring-service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const count = { type: 'integer', minimum: 0 } as const;
const size = {
  sessionCount: { type: 'integer', minimum: 1, maximum: 100 },
  sessionMinutes: { type: 'integer', minimum: 15, maximum: 240 },
} as const;
const sessionState = {
  type: 'string',
  enum: ['planned', 'held', 'confirmed'],
} as const;
const listOf = (item: Record<string, object>) =>
  recordSchemaOf({ items: { type: 'array', items: recordSchemaOf(item) } });

/** Tutoring sold as a number of sessions: selling, buying, arranging and holding it. */
export function registerTutoringRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createTutoringService(database);
  app.get(
    '/api/v1/organizations/:organizationId/tutoring',
    {
      schema: {
        ...shared,
        operationId: 'listOrganizationTutoring',
        params: recordSchemaOf({ organizationId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              packageId: uuidSchema,
              title: text,
              ...size,
              amount: optional(amount),
              currency: optional(text),
              sold: count,
              createdAt: timestamp,
              withdrawnAt: optional(timestamp),
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      return service.forOrganization(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.query,
      );
    },
  );
  app.post(
    '/api/v1/organizations/:organizationId/tutoring',
    {
      schema: {
        ...shared,
        operationId: 'publishTutoring',
        params: recordSchemaOf({ organizationId: uuidSchema }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          title: { type: 'string', minLength: 1, maxLength: 200 },
          description: { type: 'string', minLength: 1, maxLength: 2000 },
          ...size,
          amount,
          currency,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: recordSchemaOf({ packageId: uuidSchema }), ...errors },
      },
    },
    async (request) => {
      const body = request.body;
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.publish(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        body,
      );
    },
  );
  app.post(
    '/api/v1/organizations/:organizationId/tutoring/:packageId/withdrawal',
    {
      schema: {
        ...shared,
        operationId: 'withdrawTutoring',
        params: recordSchemaOf({
          organizationId: uuidSchema,
          packageId: uuidSchema,
        }),
        response: {
          200: recordSchemaOf({
            packageId: uuidSchema,
            withdrawnAt: timestamp,
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      return service.withdraw(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.packageId,
      );
    },
  );
  app.get(
    '/api/v1/organizations/:organizationId/tutoring-sales',
    {
      schema: {
        ...shared,
        operationId: 'listOrganizationTutoringSales',
        querystring: projectionPageQuerySchema,
        params: recordSchemaOf({ organizationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            ...projectionPageProperties,
            items: {
              type: 'array',
              items: recordSchemaOf({
                orderId: uuidSchema,
                title: text,
                sessionCount: count,
                held: count,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      return service.sales(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.query,
      );
    },
  );
  app.get(
    '/api/v1/tutoring',
    {
      schema: {
        ...shared,
        operationId: 'listTutoring',
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              packageId: uuidSchema,
              title: text,
              description: text,
              sellerName: text,
              ...size,
              priceId: uuidSchema,
              amount,
              currency: text,
              canBuyForSelf: bool,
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
    async (request) => {
      return service.forSale(
        bearerCredential(request.headers.authorization),
        request.query,
      );
    },
  );
  app.post(
    '/api/v1/tutoring/:packageId/purchases',
    {
      schema: {
        ...shared,
        operationId: 'submitTutoringPurchase',
        params: recordSchemaOf({ packageId: uuidSchema }),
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
            quantity: count,
            state: text,
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const body = request.body;
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.purchase(
        bearerCredential(request.headers.authorization),
        request.params.packageId,
        body,
      );
    },
  );
  app.get(
    '/api/v1/me/tutoring',
    {
      schema: {
        ...shared,
        operationId: 'listMyTutoring',
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              entitlementId: uuidSchema,
              title: text,
              learnerId: uuidSchema,
              forName: optional(text),
              ...size,
              held: count,
              planned: count,
              tutorName: optional(text),
              nextStartsAt: optional(timestamp),
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      return service.mine(
        bearerCredential(request.headers.authorization),
        request.query,
      );
    },
  );
  app.get(
    '/api/v1/me/tutoring-sessions',
    {
      schema: {
        ...shared,
        operationId: 'listSessionsITutor',
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              sessionId: uuidSchema,
              eventId: uuidSchema,
              title: text,
              learnerName: text,
              startsAt: timestamp,
              endsAt: timestamp,
              state: sessionState,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      return service.iTutor(
        bearerCredential(request.headers.authorization),
        request.query,
      );
    },
  );
  app.get(
    '/api/v1/operations/:operationId/tutoring-purchases',
    {
      schema: {
        ...shared,
        operationId: 'listTutoringToArrange',
        params: recordSchemaOf({ operationId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              entitlementId: uuidSchema,
              title: text,
              learnerName: text,
              ...size,
              boughtAt: timestamp,
              currency: text,
              tutorId: optional(uuidSchema),
              tutorName: optional(text),
              sessions: {
                type: 'array',
                items: recordSchemaOf({
                  sessionId: uuidSchema,
                  startsAt: timestamp,
                  endsAt: timestamp,
                  state: sessionState,
                }),
              },
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      return service.toArrange(
        bearerCredential(request.headers.authorization),
        request.params.operationId,
        request.query,
      );
    },
  );
  app.get(
    '/api/v1/tutoring-purchases/:entitlementId/tutors',
    {
      schema: {
        ...shared,
        operationId: 'listTutors',
        params: recordSchemaOf({ entitlementId: uuidSchema }),
        response: {
          200: listOf({ personId: uuidSchema, name: text }),
          ...errors,
        },
      },
    },
    async (request) => {
      return service.tutors(
        bearerCredential(request.headers.authorization),
        request.params.entitlementId,
      );
    },
  );
  app.post(
    '/api/v1/tutoring-purchases/:entitlementId/tutor',
    {
      schema: {
        ...shared,
        operationId: 'assignTutor',
        params: recordSchemaOf({ entitlementId: uuidSchema }),
        body: recordSchemaOf({
          tutorId: uuidSchema,
          rate: amount,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            assignmentId: uuidSchema,
            tutorId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const body = request.body;
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.assign(
        bearerCredential(request.headers.authorization),
        request.params.entitlementId,
        body,
      );
    },
  );
  app.post(
    '/api/v1/tutoring-purchases/:entitlementId/sessions',
    {
      schema: {
        ...shared,
        operationId: 'scheduleTutoringSession',
        params: recordSchemaOf({ entitlementId: uuidSchema }),
        body: recordSchemaOf({
          startsAt: timestamp,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            sessionId: uuidSchema,
            startsAt: timestamp,
            endsAt: timestamp,
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const body = request.body;
      assertIdempotencyKey(request, body.idempotencyKey);
      return service.schedule(
        bearerCredential(request.headers.authorization),
        request.params.entitlementId,
        body,
      );
    },
  );
  app.post(
    '/api/v1/tutoring-sessions/:sessionId/cancellation',
    {
      schema: {
        ...shared,
        operationId: 'cancelTutoringSession',
        params: recordSchemaOf({ sessionId: uuidSchema }),
        response: { 200: recordSchemaOf({ sessionId: uuidSchema }), ...errors },
      },
    },
    async (request) => {
      return service.cancel(
        bearerCredential(request.headers.authorization),
        request.params.sessionId,
      );
    },
  );
  app.post(
    '/api/v1/tutoring-sessions/:sessionId/held',
    {
      schema: {
        ...shared,
        operationId: 'markTutoringSessionHeld',
        params: recordSchemaOf({ sessionId: uuidSchema }),
        response: {
          200: recordSchemaOf({ sessionId: uuidSchema, state: sessionState }),
          ...errors,
        },
      },
    },
    async (request) => {
      return service.hold(
        bearerCredential(request.headers.authorization),
        request.params.sessionId,
      );
    },
  );
}
