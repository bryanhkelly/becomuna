import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  idempotencyKeySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  createWritingHelpService,
  type ReadDocumentText,
  type WritingAssistant,
} from './writing-help-service.js';
import {
  longestNote,
  writingActionNames,
  writingFieldNames,
  writingKindNames,
} from './writing-help-task.js';

const text = { type: 'string' } as const;
const name = { type: 'string', enum: writingFieldNames } as const;
const part = recordSchemaOf({ name, text });

const draft = recordSchemaOf({
  requestId: uuidSchema,
  state: { type: 'string', enum: ['working', 'ready', 'failed'] },
  failure: {
    type: 'string',
    nullable: true,
    description:
      'Why there is no draft: names_a_person, refused, busy, unusable, unavailable, uncertain or reservation_expired.',
  },
  drafts: { type: 'array', items: part },
  check: {
    type: 'array',
    items: text,
    description: 'What the person should check or add before using the draft.',
  },
  basedOn: {
    type: 'array',
    items: text,
    description: 'What the draft was made from.',
  },
});

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;
const shared = { tags: ['Writing help'], security: [{ bearerAuth: [] }] };
const organization = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId'],
  properties: { organizationId: uuidSchema },
} as const;

/** Drafts for staff who are writing. Nothing here saves or publishes. */
export function registerWritingHelpRoutes(
  server: FastifyInstance,
  database: Database,
  assistant: WritingAssistant | null | undefined,
  readText: ReadDocumentText | undefined,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createWritingHelpService(database, assistant, readText);

  app.get(
    '/api/v1/organizations/:organizationId/writing-help',
    {
      schema: {
        operationId: 'getWritingHelp',
        summary: 'Whether you can ask for a draft here',
        ...shared,
        params: organization,
        response: {
          200: recordSchemaOf({
            available: {
              type: 'boolean',
              description: 'A provider is set up for this server.',
            },
            provider: { type: 'string', nullable: true },
            left: {
              type: 'integer',
              minimum: 0,
              description: 'Drafts you can still ask for in the next 24 hours.',
            },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.status(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/writing-help/requests/:requestId',
    {
      schema: {
        operationId: 'getWritingHelpDraft',
        summary: 'A draft you asked for',
        ...shared,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'requestId'],
          properties: { organizationId: uuidSchema, requestId: uuidSchema },
        },
        response: { 200: draft, ...errors },
      },
    },
    (request) =>
      service.read(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.requestId,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/writing-help/requests',
    {
      schema: {
        operationId: 'askForWritingHelp',
        summary: 'Ask for a draft of something you may write',
        description:
          'Sends what you have written, a few saved facts of the record and, for a document, its text to the AI provider, and returns a draft. Nothing is saved to the record or published. A text that names a learner, an applicant or their family is refused and not sent.',
        ...shared,
        params: organization,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'kind',
            'action',
            'wanted',
            'written',
            'notAboutALearner',
            'idempotencyKey',
          ],
          properties: {
            kind: { type: 'string', enum: writingKindNames },
            subjectId: {
              ...uuidSchema,
              description:
                'The program, class, site or document version. Left out for a program that does not exist yet.',
            },
            operationId: {
              ...uuidSchema,
              description: 'The operation of the site, for website text.',
            },
            action: { type: 'string', enum: writingActionNames },
            wanted: { type: 'array', minItems: 1, maxItems: 10, items: name },
            written: {
              type: 'array',
              maxItems: 10,
              items: recordSchemaOf({
                name,
                text: { type: 'string', maxLength: 10_000 },
              }),
              description:
                'What you have so far. Text for one learner’s needs is dropped, never sent.',
            },
            note: { type: 'string', maxLength: longestNote },
            notAboutALearner: {
              type: 'boolean',
              const: true,
              description:
                'You confirm that nothing here is about a learner, an applicant, a guardian or a child.',
            },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: draft,
          ...errors,
          409: errorSchema,
          422: errorSchema,
          429: errorSchema,
          503: errorSchema,
        },
      },
    },
    (request) =>
      service.ask(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );
}
