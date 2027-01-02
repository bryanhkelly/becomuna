import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import type { AskNeed } from './ask-skills.js';
import { longestQuestion } from './ask-task.js';
import {
  conversationListSchema,
  conversationSchema,
  currentTurnSchema,
  offeredActions,
  ratedSchema,
  ratingChangeSchema,
  settingsChangeSchema,
  settingsSchema,
  statusSchema,
  turnSchema,
} from './contracts.js';
import {
  createAskService,
  type AskProviders,
  type ReadAskSource,
} from './service.js';

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;
const changing = { ...errors, 409: errorSchema, 422: errorSchema } as const;
const shared = { tags: ['Ask'], security: [{ bearerAuth: [] }] };
const turnParams = recordSchemaOf({ turnId: uuidSchema });
const conversationParams = recordSchemaOf({ conversationId: uuidSchema });

/** Questions a signed-in adult asks about their own Becomuna. Asking changes no record. */
export function registerAskRoutes(
  server: FastifyInstance,
  database: Database,
  providers: AskProviders,
  readSource: ReadAskSource,
  /** Whether the settings of a service are present, as readiness reports it. */
  isConfigured: (service: AskNeed) => boolean,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createAskService(database, providers, readSource);
  const credential = (request: FastifyRequest) =>
    bearerCredential(request.headers.authorization);

  app.get(
    '/api/v1/me/ask',
    {
      schema: {
        operationId: 'getAskStatus',
        summary: 'Whether you can use Ask, and what it may offer to do',
        ...shared,
        response: { 200: statusSchema, ...errors },
      },
    },
    async (request) => ({
      ...(await service.status(credential(request))),
      actions: offeredActions(isConfigured),
    }),
  );

  app.post(
    '/api/v1/me/ask/questions',
    {
      schema: {
        operationId: 'askQuestion',
        summary: 'Ask a question about your own Becomuna',
        description:
          'Reads what the signed-in person can already see and answers from it, naming the records it used. Asked to add an appointment, the answer offers one in action; it changes no record, and the person adds it with createMyCalendarEvent. The question, what was read and the last turns of the conversation go to the AI provider. Sending the same request again returns the same turn and sends nothing. An answer can take over a minute; if the connection ends, the turn is in its conversation.',
        ...shared,
        body: recordSchemaOf(
          {
            question: {
              type: 'string',
              minLength: 1,
              maxLength: longestQuestion,
            },
            conversationId: {
              ...uuidSchema,
              description: 'Left out to start a new conversation.',
            },
            timeZone: {
              type: 'string',
              minLength: 1,
              maxLength: 64,
              description: 'The person’s own time zone, such as Europe/Paris.',
            },
            idempotencyKey: idempotencyKeySchema,
          },
          ['conversationId'],
        ),
        response: { 200: turnSchema, ...changing },
      },
    },
    (request) => service.ask(credential(request), request.body),
  );

  app.get(
    '/api/v1/me/ask/conversations',
    {
      schema: {
        operationId: 'listAskConversations',
        summary: 'Your conversations with Ask, latest first',
        ...shared,
        querystring: pageQuerySchema,
        response: { 200: conversationListSchema, ...errors },
      },
    },
    (request) => service.conversations(credential(request), request.query),
  );

  app.get(
    '/api/v1/me/ask/conversations/:conversationId',
    {
      schema: {
        operationId: 'getAskConversation',
        summary: 'One of your conversations with Ask',
        description: 'Its last 100 questions, oldest first.',
        ...shared,
        params: conversationParams,
        response: { 200: conversationSchema, ...errors },
      },
    },
    (request) =>
      service.conversation(credential(request), request.params.conversationId),
  );

  app.delete(
    '/api/v1/me/ask/conversations/:conversationId',
    {
      schema: {
        operationId: 'deleteAskConversation',
        summary: 'Delete one of your conversations with Ask',
        description:
          'Deletes its questions, answers and everything kept about them here.',
        ...shared,
        params: conversationParams,
        response: {
          200: recordSchemaOf({ deleted: { type: 'boolean' } }),
          ...changing,
        },
      },
    },
    async (request) => {
      await service.deleteConversation(
        credential(request),
        request.params.conversationId,
      );
      return { deleted: true };
    },
  );

  app.get(
    '/api/v1/me/ask/current',
    {
      schema: {
        operationId: 'getCurrentAskTurn',
        summary: 'Your question that is being answered now',
        description:
          'What is being done for it, or null when there is none. A person has one at a time.',
        ...shared,
        response: { 200: currentTurnSchema, ...errors },
      },
    },
    (request) => service.currentTurn(credential(request)),
  );

  app.post(
    '/api/v1/me/ask/turns/:turnId/stop',
    {
      schema: {
        operationId: 'stopAskTurn',
        summary: 'Stop answering one of your questions',
        description:
          'Nothing more is sent for it and an answer that still arrives is not kept. A question that is already settled stays as it is.',
        ...shared,
        params: turnParams,
        response: { 200: turnSchema, ...changing },
      },
    },
    (request) => service.stop(credential(request), request.params.turnId),
  );

  app.put(
    '/api/v1/me/ask/turns/:turnId/feedback',
    {
      schema: {
        operationId: 'rateAskAnswer',
        summary: 'Rate an answer up or down, or take that back',
        ...shared,
        params: turnParams,
        body: ratingChangeSchema,
        response: { 200: ratedSchema, ...changing },
      },
    },
    (request) =>
      service.rateAnswer(
        credential(request),
        request.params.turnId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/platform/ask-settings',
    {
      schema: {
        operationId: 'getAskSettings',
        summary: 'What Ask uses, for platform administrators',
        ...shared,
        response: { 200: settingsSchema, ...errors },
      },
    },
    (request) => service.settings(credential(request)),
  );

  app.put(
    '/api/v1/platform/ask-settings',
    {
      schema: {
        operationId: 'changeAskSettings',
        summary: 'Change what Ask uses, for platform administrators',
        description:
          'Applies from the next question. A provider without a key on the server, or without a model, cannot be chosen. The change, who made it and what it was before are kept.',
        ...shared,
        body: settingsChangeSchema,
        response: { 200: settingsSchema, ...changing },
      },
    },
    (request) => service.changeSettings(credential(request), request.body),
  );
}
