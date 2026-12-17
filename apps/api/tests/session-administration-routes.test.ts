import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify, { type FastifyError } from 'fastify';
import type { Database } from '../src/foundation/database.js';
import { ApiError } from '../src/foundation/errors.js';
import { sendError } from '../src/foundation/http.js';
import { registerSessionAdministrationRoutes } from '../src/modules/identity/session-administration-routes.js';

void test('session inventory routes fail before database access on invalid or missing credentials', async () => {
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false } } });
  let accessed = false;
  const database = {
    run() {
      accessed = true;
      throw new Error('A malformed request reached the database.');
    },
  } as unknown as Database;
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ApiError) return sendError(reply, request, error);
    return reply.status(error.validation ? 400 : 500).send({
      code: error.validation ? 'invalid_request' : 'internal_error',
      message: 'Session management request failed.',
      correlationId: request.id,
    });
  });
  registerSessionAdministrationRoutes(app, database);
  try {
    await app.ready();
    for (const [url, method, statusCode] of [
      ['/api/v1/auth/sessions', 'GET', 401],
      ['/api/v1/auth/sessions?limit=100', 'GET', 400],
      ['/api/v1/auth/sessions?unexpected=1', 'GET', 400],
      ['/api/v1/auth/sessions/not-a-uuid', 'DELETE', 400],
      ['/api/v1/auth/sessions/others', 'DELETE', 401],
      ['/api/v1/auth/sessions/current/idle', 'GET', 401],
      ['/api/v1/auth/sessions/current/activity', 'POST', 401],
      [
        '/api/v1/auth/sessions/11111111-1111-4111-8111-111111111111',
        'DELETE',
        401,
      ],
    ] as const) {
      const response = await app.inject({ url, method });
      assert.equal(response.statusCode, statusCode, response.body);
      assert.equal(response.headers['cache-control'], 'no-store');
    }
    assert.equal(accessed, false);
  } finally {
    await app.close();
  }
});
