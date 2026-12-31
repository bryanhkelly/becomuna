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
import { createInternalMessagingService } from './internal-messaging-service.js';
import { aboutSchema } from './message-records.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const text = { type: 'string' } as const;
const bool = { type: 'boolean' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const threadProjection = recordSchemaOf({
  threadId: uuidSchema,
  /** The record it was started about, while this reader can open it. */
  about: aboutSchema,
  subject: text,
  threadKind: {
    type: 'string',
    enum: [
      'private',
      'class_discussion',
      'lesson_discussion',
      'study_group',
      'session_chat',
    ],
  },
  /** Null for a private conversation that belongs to the organization. */
  classId: { ...uuidSchema, nullable: true },
  lessonId: { ...uuidSchema, nullable: true },
  studyGroupId: { ...uuidSchema, nullable: true },
  sessionRunId: { ...uuidSchema, nullable: true },
  state: { type: 'string', enum: ['open', 'locked', 'closed'] },
  lastMessageAt: { ...timestamp, nullable: true },
  unreadCount: { type: 'integer', minimum: 0 },
  canPost: bool,
  canModerate: bool,
  /** The guardians of the learner in it can read this conversation. */
  guardiansCanRead: bool,
  classTitle: { ...text, nullable: true },
  /** The other person in a private conversation. */
  peerId: { ...uuidSchema, nullable: true },
  peerName: { ...text, nullable: true },
  /** The learner a guardian's class conversation is about. */
  aboutName: { ...text, nullable: true },
  messageCount: { type: 'integer', minimum: 0 },
  firstMessage: {
    ...recordSchemaOf({
      authorId: uuidSchema,
      authorName: text,
      body: text,
      sentAt: timestamp,
    }),
    nullable: true,
  },
  lastMessage: {
    ...recordSchemaOf({ authorName: text, isOwn: bool, body: text }),
    nullable: true,
  },
  /** The reader's own latest message, for Sent. */
  ownMessage: {
    ...recordSchemaOf({ body: text, sentAt: timestamp }),
    nullable: true,
  },
  /** Private reminders: nobody else in the conversation sees them. */
  followUp: bool,
  markedUnread: bool,
});
const messageClassProjection = recordSchemaOf({
  classId: uuidSchema,
  title: text,
  teaches: bool,
  canStartDiscussion: bool,
  nextSessionAt: { ...timestamp, nullable: true },
  nextSessionPlace: { ...text, nullable: true },
});
const inboxQuerySchema = {
  ...pageQuerySchema,
  properties: { ...pageQuerySchema.properties, sessionRunId: uuidSchema },
} as const;
const messageProjection = recordSchemaOf({
  messageId: uuidSchema,
  authorId: uuidSchema,
  authorName: text,
  isOwn: bool,
  body: text,
  sentAt: timestamp,
  hidden: bool,
  unread: bool,
  replyToId: { ...uuidSchema, nullable: true },
});
const threadParams = recordSchemaOf({ threadId: uuidSchema });
const messageParams = recordSchemaOf({
  threadId: uuidSchema,
  messageId: uuidSchema,
});
const receipt = recordSchemaOf({ messageId: uuidSchema });
const threadReceipt = recordSchemaOf({ threadId: uuidSchema });
const markSchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: { followUp: bool, unread: bool },
} as const;
const postSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['body', 'idempotencyKey'],
  properties: {
    body: { type: 'string', minLength: 1, maxLength: 4000 },
    replyToId: uuidSchema,
    fileIds: {
      type: 'array',
      minItems: 1,
      maxItems: 5,
      uniqueItems: true,
      items: uuidSchema,
      description:
        'Files to send with it, each uploaded and checked for this conversation.',
    },
    idempotencyKey: idempotencyKeySchema,
  },
} as const;
const hideSchema = recordSchemaOf({
  reason: { type: 'string', minLength: 1, maxLength: 1000 },
  idempotencyKey: idempotencyKeySchema,
});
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

/** Common internal inbox, history, reply, read, and moderation operations.
 * Activate with the canonical migration and generated contract. */
export function registerInternalMessagingRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createInternalMessagingService(database);
  const prefix = '/api/v1/me/communication-threads';
  app.get(
    prefix,
    {
      schema: {
        ...shared,
        operationId: 'listMyInternalThreads',
        querystring: inboxQuerySchema,
        response: { 200: collectionSchemaOf(threadProjection), ...errors },
      },
    },
    async (request) =>
      service.threads(
        bearerCredential(request.headers.authorization),
        request.query,
      ),
  );
  app.get(
    `${prefix}/:threadId/messages`,
    {
      schema: {
        ...shared,
        operationId: 'listInternalThreadMessages',
        params: threadParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(messageProjection), ...errors },
      },
    },
    async (request) => {
      const path = request.params;
      return service.messages(
        bearerCredential(request.headers.authorization),
        path.threadId,
        request.query,
      );
    },
  );
  app.post(
    `${prefix}/:threadId/messages`,
    {
      schema: {
        ...shared,
        operationId: 'postInternalThreadMessage',
        params: threadParams,
        body: postSchema,
        response: { 200: receipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params;
      return service.post(
        bearerCredential(request.headers.authorization),
        path.threadId,
        request.body,
      );
    },
  );
  app.get(
    '/api/v1/me/message-classes',
    {
      schema: {
        ...shared,
        operationId: 'listMyMessageClasses',
        response: {
          200: recordSchemaOf({
            items: { type: 'array', items: messageClassProjection },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.classes(bearerCredential(request.headers.authorization)),
  );
  app.post(
    `${prefix}/:threadId/read`,
    {
      schema: {
        ...shared,
        operationId: 'markInternalThreadRead',
        params: threadParams,
        response: { 200: threadReceipt, ...errors },
      },
    },
    async (request) =>
      service.readAll(
        bearerCredential(request.headers.authorization),
        request.params.threadId,
      ),
  );
  app.put(
    `${prefix}/:threadId/mark`,
    {
      schema: {
        ...shared,
        operationId: 'setInternalThreadMark',
        params: threadParams,
        body: markSchema,
        response: { 200: threadReceipt, ...errors },
      },
    },
    async (request) =>
      service.mark(
        bearerCredential(request.headers.authorization),
        request.params.threadId,
        request.body,
      ),
  );
  app.post(
    `${prefix}/:threadId/messages/:messageId/read`,
    {
      schema: {
        ...shared,
        operationId: 'markInternalMessageRead',
        params: messageParams,
        response: { 200: receipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params;
      return service.read(
        bearerCredential(request.headers.authorization),
        path.threadId,
        path.messageId,
      );
    },
  );
  app.post(
    `${prefix}/:threadId/messages/:messageId/moderation`,
    {
      schema: {
        ...shared,
        operationId: 'hideInternalThreadMessage',
        params: messageParams,
        body: hideSchema,
        response: { 200: receipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params;
      return service.hide(
        bearerCredential(request.headers.authorization),
        path.threadId,
        path.messageId,
        request.body,
      );
    },
  );
}
