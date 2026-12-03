import { randomUUID } from 'node:crypto';
import swagger from '@fastify/swagger';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { Config } from './config.js';

const healthResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status'],
  properties: {
    status: { type: 'string', enum: ['ok'] },
  },
} as const;

const readyResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'dependencies'],
  properties: {
    status: { type: 'string', enum: ['ready'] },
    dependencies: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
    },
  },
} as const;

export async function createApp(config: Config): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'request.headers.authorization',
        'request.headers.cookie',
      ],
    },
    genReqId: () => randomUUID(),
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Becomuna API',
        version: '0.0.0',
        description: 'Engineering foundation only; no business operations.',
      },
      tags: [{ name: 'Health', description: 'Process liveness and readiness' }],
    },
  });

  app.addHook('onRequest', async (request, reply) => {
    const suppliedRequestId = request.headers['x-request-id'];
    const requestId =
      typeof suppliedRequestId === 'string' &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(suppliedRequestId)
        ? suppliedRequestId
        : request.id;

    request.id = requestId;
    reply.header('x-request-id', requestId);
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error.validation) {
      request.log.warn({ error }, 'Request validation failed');
      return reply.status(400).send({
        code: 'invalid_request',
        message: 'The request could not be validated.',
        correlationId: request.id,
      });
    }

    request.log.error({ error }, 'Unhandled request failure');
    return reply.status(500).send({
      code: 'internal_error',
      message: 'An unexpected error occurred.',
      correlationId: request.id,
    });
  });

  app.get(
    '/api/v1/health/live',
    {
      schema: {
        operationId: 'getLiveness',
        summary: 'Report process liveness',
        tags: ['Health'],
        response: {
          200: healthResponseSchema,
        },
      },
    },
    () => ({ status: 'ok' as const }),
  );

  app.get(
    '/api/v1/health/ready',
    {
      schema: {
        operationId: 'getReadiness',
        summary: 'Report process readiness',
        description:
          'Setup has no external runtime dependencies yet. Future required dependencies must participate in this check.',
        tags: ['Health'],
        response: {
          200: readyResponseSchema,
        },
      },
    },
    () => ({ status: 'ready' as const, dependencies: [] }),
  );

  return app;
}
