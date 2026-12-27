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
  createInternalMessagingService,
  type HideMessage,
  type InboxPage,
  type Page,
  type PostMessage,
} from './internal-messaging-service.js';

const text = { type: 'string' } as const;
const bool = { type: 'boolean' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const threadProjection = recordSchemaOf({
  threadId: uuidSchema,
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
});
const inboxQuerySchema = {
  ...pageQuerySchema,
  properties: { ...pageQuerySchema.properties, sessionRunId: uuidSchema },
} as const;
const messageProjection = recordSchemaOf({
  messageId: uuidSchema,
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
const postSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['body', 'idempotencyKey'],
  properties: {
    body: { type: 'string', minLength: 1, maxLength: 4000 },
    replyToId: uuidSchema,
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

type ThreadPath = { threadId: string };
type MessagePath = ThreadPath & { messageId: string };

/** Common internal inbox, history, reply, read, and moderation operations.
 * Activate with the canonical migration and generated contract. */
export function registerInternalMessagingRoutes(
  app: FastifyInstance,
  database: Database,
) {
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
        request.query as InboxPage,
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
      const path = request.params as ThreadPath;
      return service.messages(
        bearerCredential(request.headers.authorization),
        path.threadId,
        request.query as Page,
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
      const path = request.params as ThreadPath;
      return service.post(
        bearerCredential(request.headers.authorization),
        path.threadId,
        request.body as PostMessage,
      );
    },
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
      const path = request.params as MessagePath;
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
      const path = request.params as MessagePath;
      return service.hide(
        bearerCredential(request.headers.authorization),
        path.threadId,
        path.messageId,
        request.body as HideMessage,
      );
    },
  );
}
