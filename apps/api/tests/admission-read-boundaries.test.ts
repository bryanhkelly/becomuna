import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify, { type FastifyError } from 'fastify';
import type { Database } from '../src/foundation/database.js';
import { ApiError } from '../src/foundation/errors.js';
import { sendError } from '../src/foundation/http.js';
import { registerProgramsRoutes } from '../src/modules/programs/routes.js';

const deploymentId = '10000000-0000-4000-8000-000000000001';
const personId = '10000000-0000-4000-8000-000000000002';
const operationId = '10000000-0000-4000-8000-000000000003';
const siteId = '10000000-0000-4000-8000-000000000004';
const applicantPath = `/api/v1/deployments/${deploymentId}/applications/people/${personId}`;
const queuePath = `/api/v1/operations/${operationId}/applications`;
const authorization = 'Bearer ' + 'x'.repeat(32);

// Exercise the owning Programs route registration rather than a test-only
// endpoint. Authenticated, persisted behavior is covered by the WS-02 journey.
void test('PAP-04/09/10 admission read boundaries reject invalid requests before database access', async () => {
  let databaseCalls = 0;
  const database: Database = {
    run() {
      databaseCalls += 1;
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
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ApiError) return sendError(reply, request, error);
    if (error.validation) {
      return reply.status(400).send({
        code: 'invalid_request',
        message: 'The request could not be validated.',
        correlationId: request.id,
      });
    }
    return reply.status(500).send({
      code: 'internal_error',
      message: 'Unexpected failure',
      correlationId: request.id,
    });
  });
  registerProgramsRoutes(app, database);
  try {
    await app.ready();
    for (const url of [applicantPath, queuePath]) {
      const missing = await app.inject({ method: 'GET', url });
      assert.equal(missing.statusCode, 401, url);
      const malformed = await app.inject({
        method: 'GET',
        url,
        headers: { authorization: 'Bearer short' },
      });
      assert.equal(malformed.statusCode, 401, url);
    }

    const siteScoped = await app.inject({
      method: 'GET',
      url: queuePath,
      headers: { authorization, 'x-becomuna-site': siteId },
    });
    assert.equal(siteScoped.statusCode, 403);
    assert.equal(siteScoped.json<{ code: string }>().code, 'context_required');

    for (const url of [
      applicantPath + '?limit=0',
      applicantPath + '?limit=100',
      queuePath + '?deploymentId=not-a-uuid',
      queuePath + '?limit=100',
      applicantPath.replace(personId, 'not-a-uuid'),
      queuePath.replace(operationId, 'not-a-uuid'),
    ]) {
      const invalid = await app.inject({
        method: 'GET',
        url,
        headers: { authorization },
      });
      assert.equal(invalid.statusCode, 400, url);
    }
    assert.equal(databaseCalls, 0);
  } finally {
    await app.close();
  }
});
