import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { ApiError } from '../src/foundation/errors.js';
import { sendError } from '../src/foundation/http.js';
import type { Database } from '../src/foundation/database.js';
import {
  registerCurriculumCommerceRoutes,
  registerCurriculumPurchaseReadbackRoutes,
} from '../src/modules/commerce/curriculum-routes.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';

void test('candidate curriculum routes reject mismatched workspace before database access', async () => {
  const database: Database = {
    run() {
      throw new Error('Unexpected database access');
    },
    readiness() {
      return Promise.resolve({ ok: true });
    },
    close() {
      return Promise.resolve();
    },
  };
  const app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) return sendError(reply, request, error);
    return reply.status(500).send({
      code: 'internal_error',
      message: 'Unexpected failure',
      correlationId: request.id,
    });
  });
  registerCurriculumCommerceRoutes(app, database);
  registerCurriculumPurchaseReadbackRoutes(app, database);
  try {
    await app.ready();
    const path = '/api/v1/organizations/' + organizationId;
    for (const suffix of [
      '/curriculum-marketplace',
      '/acquired-curriculum',
      '/curriculum-listings',
      '/curriculum-purchases',
      '/curriculum-purchases/' + otherId,
      '/curriculum-revenue-shares',
      '/curriculum-supplier-payables',
      '/offering-versions/' + otherId + '/prices',
    ]) {
      const response = await app.inject({
        method: 'GET',
        url: path + suffix,
        headers: {
          'x-becomuna-organization': otherId,
          authorization: 'Bearer synthetic',
        },
      });
      assert.equal(response.statusCode, 404);
    }
    const narrowed = await app.inject({
      method: 'GET',
      url: path + '/curriculum-marketplace',
      headers: {
        'x-becomuna-operation': otherId,
        authorization: 'Bearer synthetic',
      },
    });
    assert.equal(narrowed.statusCode, 403);
    for (const suffix of [
      '/curriculum-purchases',
      '/curriculum-purchases/' + otherId,
    ]) {
      for (const header of ['x-becomuna-operation', 'x-becomuna-site']) {
        const response = await app.inject({
          method: 'GET',
          url: path + suffix,
          headers: {
            [header]: otherId,
            authorization: 'Bearer synthetic',
          },
        });
        assert.equal(response.statusCode, 403);
      }
      const response = await app.inject({
        method: 'GET',
        url: path + suffix,
      });
      assert.equal(response.statusCode, 401);
    }
    const mismatch = await app.inject({
      method: 'POST',
      url: path + '/curriculum-purchases',
      headers: {
        'idempotency-key': 'other-key',
        authorization: 'Bearer synthetic',
      },
      payload: {
        agreementId: otherId,
        priceId: otherId,
        idempotencyKey: 'request-key',
      },
    });
    assert.equal(mismatch.statusCode, 400);
    for (const [suffix, payload] of [
      [
        '/offering-versions/' + otherId + '/prices',
        {
          amount: '25.00',
          currency: 'USD',
          validFrom: null,
          idempotencyKey: 'request-key',
        },
      ],
      [
        '/curriculum-revenue-shares',
        {
          relationshipId: otherId,
          supplierShareBps: 7000,
          validTo: null,
          idempotencyKey: 'request-key',
        },
      ],
    ] as const) {
      const response = await app.inject({
        method: 'POST',
        url: path + suffix,
        headers: {
          'idempotency-key': 'other-key',
          authorization: 'Bearer synthetic',
        },
        payload,
      });
      assert.equal(response.statusCode, 400);
    }
  } finally {
    await app.close();
  }
});
