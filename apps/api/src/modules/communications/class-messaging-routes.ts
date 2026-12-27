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
  type Lock,
  type Page,
  type StartPrivate,
} from './class-messaging-service.js';

const text = { type: 'string' } as const;
const boolean = { type: 'boolean' } as const;
const classParams = recordSchemaOf({ classId: uuidSchema });
const threadParams = recordSchemaOf({
  classId: uuidSchema,
  threadId: uuidSchema,
});
const contactProjection = recordSchemaOf({
  personId: uuidSchema,
  displayName: text,
  directAllowed: boolean,
  guardianContexts: {
    type: 'array',
    items: recordSchemaOf({
      guardianAuthorityId: uuidSchema,
      dependentName: text,
    }),
  },
  /** Writing to them directly starts a conversation guardians can read. */
  guardiansCanRead: boolean,
});
const discussionProjection = recordSchemaOf({
  threadId: uuidSchema,
  subject: text,
  lessonId: { ...uuidSchema, nullable: true },
  locked: boolean,
  headEventId: uuidSchema,
  canManage: boolean,
});
const replyFields = {
  body: { type: 'string', minLength: 1, maxLength: 4000 },
  idempotencyKey: idempotencyKeySchema,
} as const;
const startPrivateSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['recipientId', 'subject', 'body', 'idempotencyKey'],
  properties: {
    ...replyFields,
    recipientId: uuidSchema,
    subject: { type: 'string', minLength: 1, maxLength: 120 },
    guardianAuthorityId: uuidSchema,
  },
} as const;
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
const threadReceipt = recordSchemaOf({ threadId: uuidSchema });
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

/** Class-specific discovery, creation and discussion lifecycle commands.
 * Common conversation operations are owned by internal-messaging-routes. */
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
}
