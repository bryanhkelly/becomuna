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
import {
  createClassMessagingService,
  type CreateDiscussion,
  type Hide,
  type Lock,
  type Page,
  type Reply,
  type StartPrivate,
} from './class-messaging-service.js';

const text = { type: 'string' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const boolean = { type: 'boolean' } as const;
const classParams = recordSchemaOf({ classId: uuidSchema });
const threadParams = recordSchemaOf({
  classId: uuidSchema,
  threadId: uuidSchema,
});
const messageParams = recordSchemaOf({
  classId: uuidSchema,
  threadId: uuidSchema,
  messageId: uuidSchema,
});
const contactProjection = recordSchemaOf({
  personId: uuidSchema,
  displayName: text,
});
const privateThreadProjection = recordSchemaOf({
  threadId: uuidSchema,
  subject: text,
  peerId: uuidSchema,
  lastMessageAt: timestamp,
  unreadCount: { type: 'integer', minimum: 0 },
});
const privateMessageProjection = recordSchemaOf({
  messageId: uuidSchema,
  senderId: uuidSchema,
  isOwn: boolean,
  body: text,
  sentAt: timestamp,
});
const discussionProjection = recordSchemaOf({
  threadId: uuidSchema,
  subject: text,
  lessonId: { ...uuidSchema, nullable: true },
  locked: boolean,
  headEventId: uuidSchema,
  canManage: boolean,
});
const discussionMessageProjection = recordSchemaOf({
  messageId: uuidSchema,
  senderName: text,
  isOwn: boolean,
  body: text,
  sentAt: timestamp,
  hidden: boolean,
});
const replyFields = {
  body: { type: 'string', minLength: 1, maxLength: 4000 },
  idempotencyKey: idempotencyKeySchema,
} as const;
const startPrivateSchema = recordSchemaOf({
  ...replyFields,
  recipientId: uuidSchema,
  subject: { type: 'string', minLength: 1, maxLength: 120 },
});
const createDiscussionSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['subject', 'body', 'idempotencyKey'],
  properties: {
    subject: { type: 'string', minLength: 3, maxLength: 160 },
    body: { type: 'string', minLength: 3, maxLength: 5000 },
    lessonId: uuidSchema,
    idempotencyKey: idempotencyKeySchema,
  },
} as const;
const lockSchema = recordSchemaOf({
  locked: boolean,
  expectedHead: uuidSchema,
  idempotencyKey: idempotencyKeySchema,
});
const hideSchema = recordSchemaOf({
  reason: { type: 'string', minLength: 1, maxLength: 1000 },
  idempotencyKey: idempotencyKeySchema,
});
const threadReceipt = recordSchemaOf({ threadId: uuidSchema });
const messageReceipt = recordSchemaOf({ messageId: uuidSchema });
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

type ClassPath = { classId: string };
type ThreadPath = ClassPath & { threadId: string };
type MessagePath = ThreadPath & { messageId: string };

/** Register only when the approved canonical migration and generated
 * contracts are integrated together. */
export function registerClassMessagingRoutes(
  app: FastifyInstance,
  database: Database,
) {
  const service = createClassMessagingService(database);
  const prefix = '/api/v1/classes/:classId';
  app.get(
    `${prefix}/message-contacts`,
    {
      schema: {
        ...shared,
        operationId: 'listClassMessageContacts',
        params: classParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(contactProjection), ...errors },
      },
    },
    async (request) => {
      const path = request.params as ClassPath;
      return service.contacts(
        bearerCredential(request.headers.authorization),
        path.classId,
        request.query as Page,
      );
    },
  );
  app.get(
    `${prefix}/private-threads`,
    {
      schema: {
        ...shared,
        operationId: 'listPrivateClassThreads',
        params: classParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(privateThreadProjection),
          ...errors,
        },
      },
    },
    async (request) => {
      const path = request.params as ClassPath;
      return service.privateThreads(
        bearerCredential(request.headers.authorization),
        path.classId,
        request.query as Page,
      );
    },
  );
  app.post(
    `${prefix}/private-threads`,
    {
      schema: {
        ...shared,
        operationId: 'startPrivateClassThread',
        params: classParams,
        body: startPrivateSchema,
        response: { 200: threadReceipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params as ClassPath;
      return service.startPrivate(
        bearerCredential(request.headers.authorization),
        path.classId,
        request.body as StartPrivate,
      );
    },
  );
  app.get(
    `${prefix}/private-threads/:threadId/messages`,
    {
      schema: {
        ...shared,
        operationId: 'listPrivateClassMessages',
        params: threadParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(privateMessageProjection),
          ...errors,
        },
      },
    },
    async (request) => {
      const path = request.params as ThreadPath;
      return service.privateMessages(
        bearerCredential(request.headers.authorization),
        path.classId,
        path.threadId,
        request.query as Page,
      );
    },
  );
  app.post(
    `${prefix}/private-threads/:threadId/messages`,
    {
      schema: {
        ...shared,
        operationId: 'replyPrivateClassThread',
        params: threadParams,
        body: recordSchemaOf(replyFields),
        response: { 200: messageReceipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params as ThreadPath;
      return service.replyPrivate(
        bearerCredential(request.headers.authorization),
        path.classId,
        path.threadId,
        request.body as Reply,
      );
    },
  );
  app.post(
    `${prefix}/private-threads/:threadId/messages/:messageId/read`,
    {
      schema: {
        ...shared,
        operationId: 'markPrivateClassMessageRead',
        params: messageParams,
        response: { 200: messageReceipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params as MessagePath;
      return service.markPrivateRead(
        bearerCredential(request.headers.authorization),
        path.classId,
        path.threadId,
        path.messageId,
      );
    },
  );
  app.get(
    `${prefix}/discussions`,
    {
      schema: {
        ...shared,
        operationId: 'listClassDiscussions',
        params: classParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(discussionProjection), ...errors },
      },
    },
    async (request) => {
      const path = request.params as ClassPath;
      return service.discussions(
        bearerCredential(request.headers.authorization),
        path.classId,
        request.query as Page,
      );
    },
  );
  app.post(
    `${prefix}/discussions`,
    {
      schema: {
        ...shared,
        operationId: 'createClassDiscussion',
        params: classParams,
        body: createDiscussionSchema,
        response: { 200: threadReceipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params as ClassPath;
      return service.createDiscussion(
        bearerCredential(request.headers.authorization),
        path.classId,
        request.body as CreateDiscussion,
      );
    },
  );
  app.get(
    `${prefix}/discussions/:threadId/messages`,
    {
      schema: {
        ...shared,
        operationId: 'listClassDiscussionMessages',
        params: threadParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(discussionMessageProjection),
          ...errors,
        },
      },
    },
    async (request) => {
      const path = request.params as ThreadPath;
      return service.discussionMessages(
        bearerCredential(request.headers.authorization),
        path.classId,
        path.threadId,
        request.query as Page,
      );
    },
  );
  app.post(
    `${prefix}/discussions/:threadId/messages`,
    {
      schema: {
        ...shared,
        operationId: 'postClassDiscussion',
        params: threadParams,
        body: recordSchemaOf(replyFields),
        response: { 200: messageReceipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params as ThreadPath;
      return service.replyDiscussion(
        bearerCredential(request.headers.authorization),
        path.classId,
        path.threadId,
        request.body as Reply,
      );
    },
  );
  app.post(
    `${prefix}/discussions/:threadId/lock`,
    {
      schema: {
        ...shared,
        operationId: 'setClassDiscussionLock',
        params: threadParams,
        body: lockSchema,
        response: { 200: threadReceipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params as ThreadPath;
      return service.lockDiscussion(
        bearerCredential(request.headers.authorization),
        path.classId,
        path.threadId,
        request.body as Lock,
      );
    },
  );
  app.post(
    `${prefix}/discussions/:threadId/messages/:messageId/moderation`,
    {
      schema: {
        ...shared,
        operationId: 'hideClassDiscussionMessage',
        params: messageParams,
        body: hideSchema,
        response: { 200: messageReceipt, ...errors },
      },
    },
    async (request) => {
      const path = request.params as MessagePath;
      return service.hideDiscussionMessage(
        bearerCredential(request.headers.authorization),
        path.classId,
        path.threadId,
        path.messageId,
        request.body as Hide,
      );
    },
  );
}
