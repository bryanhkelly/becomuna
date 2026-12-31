import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { createPrivateMessagingService } from './private-messaging-service.js';
import {
  aboutSchema,
  messageRecordRefSchema,
  messageRecordSchema,
} from './message-records.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const text = { type: 'string' } as const;
const bool = { type: 'boolean' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const contactSchema = recordSchemaOf({
  personId: uuidSchema,
  displayName: text,
  relationship: text,
  about: { ...text, nullable: true },
  organizationId: uuidSchema,
  organizationName: text,
  /** Said before writing: the learner's guardians can read it. */
  guardiansCanRead: bool,
});
const startThreadSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['recipientId', 'subject', 'body', 'idempotencyKey'],
  properties: {
    recipientId: uuidSchema,
    subject: { type: 'string', minLength: 1, maxLength: 120 },
    body: { type: 'string', minLength: 1, maxLength: 4000 },
    idempotencyKey: idempotencyKeySchema,
    about: messageRecordRefSchema,
  },
} as const;
const reason = { type: 'string', minLength: 1, maxLength: 1000 } as const;
const shared = {
  tags: ['Communications'],
  security: [{ bearerAuth: [] }],
};
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

/** Private conversations between two people of one organization. Reading,
 * replying and read receipts use the shared inbox routes. */
export function registerPrivateMessagingRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createPrivateMessagingService(database);
  const organization = '/api/v1/organizations/:organizationId';
  const thread = '/api/v1/me/communication-threads/:threadId';
  const child = '/api/v1/dependents/:learnerId';
  const organizationParams = recordSchemaOf({ organizationId: uuidSchema });
  const threadParams = recordSchemaOf({ threadId: uuidSchema });
  app.get(
    '/api/v1/me/message-contacts',
    {
      schema: {
        ...shared,
        operationId: 'listPrivateMessageContacts',
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            search: { type: 'string', maxLength: 100 },
            personId: uuidSchema,
          },
        },
        response: {
          200: collectionSchemaOf(contactSchema),
          ...errors,
        },
      },
    },
    async (request) =>
      service.contacts(
        bearerCredential(request.headers.authorization),
        request.query,
      ),
  );
  app.get(
    '/api/v1/me/message-records/:kind/:recordId',
    {
      schema: {
        ...shared,
        operationId: 'getMessageRecord',
        params: recordSchemaOf({
          kind: messageRecordRefSchema.properties.kind,
          recordId: uuidSchema,
        }),
        response: {
          200: recordSchemaOf({
            about: messageRecordSchema,
            /** Whom this person may write to about it; at most 500. */
            people: { type: 'array', maxItems: 500, items: contactSchema },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.record(bearerCredential(request.headers.authorization), {
        kind: request.params.kind,
        id: request.params.recordId,
      }),
  );
  app.get(
    '/api/v1/me/message-records/:kind/:recordId/conversations',
    {
      schema: {
        ...shared,
        operationId: 'listRecordConversations',
        description:
          'The conversations about one record that the signed-in person takes part in, the latest first.',
        params: recordSchemaOf({
          kind: messageRecordRefSchema.properties.kind,
          recordId: uuidSchema,
        }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              maxItems: 100,
              items: recordSchemaOf({
                threadId: uuidSchema,
                subject: text,
                peerName: text,
                startedAt: timestamp,
                messageCount: { type: 'integer', minimum: 0 },
                lastMessage: {
                  ...recordSchemaOf({
                    authorName: text,
                    own: bool,
                    body: text,
                    sentAt: timestamp,
                  }),
                  nullable: true,
                },
              }),
            },
            truncated: bool,
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.recordConversations(
        bearerCredential(request.headers.authorization),
        { kind: request.params.kind, id: request.params.recordId },
      ),
  );
  app.post(
    `${organization}/private-threads`,
    {
      schema: {
        ...shared,
        operationId: 'startPrivateThread',
        params: organizationParams,
        body: startThreadSchema,
        response: {
          200: recordSchemaOf({ threadId: uuidSchema, messageId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.start(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );
  app.get(
    `${thread}/private-context`,
    {
      schema: {
        ...shared,
        operationId: 'getPrivateThreadContext',
        params: threadParams,
        response: {
          200: recordSchemaOf({
            about: aboutSchema,
            organizationId: uuidSchema,
            peerId: uuidSchema,
            peerName: text,
            canPost: bool,
            blocked: bool,
            canBlock: bool,
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.thread(
        bearerCredential(request.headers.authorization),
        request.params.threadId,
      ),
  );
  app.put(
    `${thread}/block`,
    {
      schema: {
        ...shared,
        operationId: 'setPrivateMessageBlock',
        params: threadParams,
        body: recordSchemaOf({ blocked: bool }),
        response: {
          200: recordSchemaOf({ threadId: uuidSchema, blocked: bool }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.block(
        bearerCredential(request.headers.authorization),
        request.params.threadId,
        request.body.blocked,
      ),
  );
  app.post(
    `${thread}/messages/:messageId/report`,
    {
      schema: {
        ...shared,
        operationId: 'reportThreadMessage',
        params: recordSchemaOf({ threadId: uuidSchema, messageId: uuidSchema }),
        body: recordSchemaOf({ reason }),
        response: { 200: recordSchemaOf({ reportId: uuidSchema }), ...errors },
      },
    },
    async (request) => {
      const path = request.params;
      return service.report(
        bearerCredential(request.headers.authorization),
        path.threadId,
        path.messageId,
        request.body,
      );
    },
  );
  app.get(
    `${child}/message-threads`,
    {
      schema: {
        ...shared,
        operationId: 'listChildMessageThreads',
        params: recordSchemaOf({ learnerId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              threadId: uuidSchema,
              about: aboutSchema,
              subject: text,
              staffName: text,
              organizationName: text,
              lastMessageAt: { ...timestamp, nullable: true },
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      service.childThreads(
        bearerCredential(request.headers.authorization),
        request.params.learnerId,
        request.query,
      ),
  );
  app.get(
    `${child}/message-threads/:threadId/messages`,
    {
      schema: {
        ...shared,
        operationId: 'listChildMessages',
        params: recordSchemaOf({ learnerId: uuidSchema, threadId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              messageId: uuidSchema,
              authorName: text,
              body: text,
              sentAt: timestamp,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      const path = request.params;
      return service.childMessages(
        bearerCredential(request.headers.authorization),
        path.learnerId,
        path.threadId,
        request.query,
      );
    },
  );
  app.get(
    `${organization}/message-reports`,
    {
      schema: {
        ...shared,
        operationId: 'listMessageReports',
        params: organizationParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              reportId: uuidSchema,
              reportedAt: timestamp,
              reporterName: text,
              reason: text,
              authorName: text,
              body: text,
              sentAt: timestamp,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      service.reports(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.query,
      ),
  );
  app.post(
    `${organization}/message-reports/:reportId/decision`,
    {
      schema: {
        ...shared,
        operationId: 'decideMessageReport',
        params: recordSchemaOf({
          organizationId: uuidSchema,
          reportId: uuidSchema,
        }),
        body: recordSchemaOf({ remove: bool, reason }),
        response: { 200: recordSchemaOf({ reportId: uuidSchema }), ...errors },
      },
    },
    async (request) => {
      const path = request.params;
      return service.decide(
        bearerCredential(request.headers.authorization),
        path.organizationId,
        path.reportId,
        request.body,
      );
    },
  );
}
