import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import { errorSchema, uuidSchema } from '../../foundation/http.js';
import { createSurveyService } from './service.js';

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;
const ownerParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId'],
  properties: { organizationId: uuidSchema },
} as const;
const versionParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'versionId'],
  properties: {
    organizationId: uuidSchema,
    versionId: uuidSchema,
  },
} as const;
const campaignParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'campaignId'],
  properties: {
    organizationId: uuidSchema,
    campaignId: uuidSchema,
  },
} as const;
const invitationParams = {
  type: 'object',
  additionalProperties: false,
  required: ['campaignId', 'invitationId'],
  properties: {
    campaignId: uuidSchema,
    invitationId: uuidSchema,
  },
} as const;
const stateOutcome = (idName: string, states: readonly string[]) =>
  ({
    type: 'object',
    additionalProperties: false,
    required: [idName, 'state'],
    properties: {
      [idName]: uuidSchema,
      state: { type: 'string', enum: states },
    },
  }) as const;
const draftOutcome = {
  type: 'object',
  additionalProperties: false,
  required: ['surveyId', 'versionId', 'state'],
  properties: {
    surveyId: uuidSchema,
    versionId: uuidSchema,
    state: { type: 'string', enum: ['draft'] },
  },
} as const;
const publishOutcome = {
  type: 'object',
  additionalProperties: false,
  required: ['versionId', 'state', 'publishedAt'],
  properties: {
    versionId: uuidSchema,
    state: { type: 'string', enum: ['published'] },
    publishedAt: { type: 'string', format: 'date-time' },
  },
} as const;
const answerValueSchema = {
  anyOf: [
    { type: 'string', maxLength: 4000 },
    { type: 'number' },
    { type: 'boolean' },
    {
      type: 'array',
      minItems: 1,
      maxItems: 40,
      uniqueItems: true,
      items: { type: 'string', maxLength: 80 },
    },
  ],
} as const;
const recipientBody = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'recipientId', 'expiresAt'],
  properties: {
    id: uuidSchema,
    recipientId: uuidSchema,
    expiresAt: { type: 'string', format: 'date-time' },
  },
} as const;

const invitedFormSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'invitationId',
    'campaignId',
    'versionId',
    'mode',
    'state',
    'questions',
    'branches',
  ],
  properties: {
    invitationId: uuidSchema,
    campaignId: uuidSchema,
    versionId: uuidSchema,
    mode: {
      type: 'string',
      enum: ['identified', 'anonymous', 'confidential'],
    },
    state: { type: 'string', enum: ['issued', 'redeemed'] },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'key',
          'position',
          'prompt',
          'kind',
          'required',
          'configuration',
        ],
        properties: {
          id: uuidSchema,
          key: { type: 'string' },
          position: { type: 'integer' },
          prompt: { type: 'string' },
          kind: {
            type: 'string',
            enum: [
              'text',
              'number',
              'single_choice',
              'multiple_choice',
              'rating',
              'boolean',
            ],
          },
          required: { type: 'boolean' },
          configuration: { type: 'object', additionalProperties: true },
        },
      },
    },
    branches: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'sourceId', 'targetId', 'predicate'],
        properties: {
          id: uuidSchema,
          sourceId: uuidSchema,
          targetId: uuidSchema,
          predicate: {
            type: 'object',
            additionalProperties: false,
            required: ['op', 'value'],
            properties: {
              op: { type: 'string', enum: ['equals'] },
              value: {
                anyOf: [
                  { type: 'string' },
                  { type: 'number' },
                  { type: 'boolean' },
                ],
              },
            },
          },
        },
      },
    },
  },
} as const;
const myInvitationParams = {
  type: 'object',
  additionalProperties: false,
  required: ['invitationId'],
  properties: { invitationId: uuidSchema },
} as const;

export function registerSurveyRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createSurveyService(database);
  const credential = (authorization: string | undefined) =>
    bearerCredential(authorization);

  app.post(
    '/api/v1/organizations/:organizationId/surveys',
    {
      schema: {
        operationId: 'createSurveyDraft',
        tags: ['Surveys'],
        security: [{ bearerAuth: [] }],
        params: ownerParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'surveyId',
            'versionId',
            'code',
            'title',
            'purpose',
            'locale',
          ],
          properties: {
            surveyId: uuidSchema,
            versionId: uuidSchema,
            code: { type: 'string', minLength: 2, maxLength: 64 },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            purpose: {
              type: 'string',
              enum: ['feedback', 'qualification', 'needs', 'impact', 'other'],
            },
            locale: { type: 'string', minLength: 2, maxLength: 24 },
          },
        },
        response: { 201: draftOutcome, ...errors },
      },
    },
    async (request, reply) => {
      const result = await service.createDraft(
        credential(request.headers.authorization),
        (request.params as { organizationId: string }).organizationId,
        request.body as {
          surveyId: string;
          versionId: string;
          code: string;
          title: string;
          purpose: string;
          locale: string;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/survey-versions/:versionId/questions',
    {
      schema: {
        operationId: 'addSurveyQuestion',
        tags: ['Surveys'],
        security: [{ bearerAuth: [] }],
        params: versionParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'id',
            'key',
            'position',
            'prompt',
            'kind',
            'required',
            'configuration',
          ],
          properties: {
            id: uuidSchema,
            key: { type: 'string', minLength: 1, maxLength: 64 },
            position: { type: 'integer', minimum: 1, maximum: 100 },
            prompt: { type: 'string', minLength: 1, maxLength: 800 },
            kind: {
              type: 'string',
              enum: [
                'text',
                'number',
                'single_choice',
                'multiple_choice',
                'rating',
                'boolean',
              ],
            },
            required: { type: 'boolean' },
            configuration: { type: 'object', additionalProperties: true },
          },
        },
        response: {
          201: stateOutcome('questionId', ['draft']),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const params = request.params as {
        organizationId: string;
        versionId: string;
      };
      const result = await service.addQuestion(
        credential(request.headers.authorization),
        params.organizationId,
        params.versionId,
        request.body as {
          id: string;
          key: string;
          position: number;
          prompt: string;
          kind: string;
          required: boolean;
          configuration: Record<string, unknown>;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/survey-versions/:versionId/branches',
    {
      schema: {
        operationId: 'addSurveyBranch',
        tags: ['Surveys'],
        security: [{ bearerAuth: [] }],
        params: versionParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'sourceId', 'targetId', 'predicate'],
          properties: {
            id: uuidSchema,
            sourceId: uuidSchema,
            targetId: uuidSchema,
            predicate: {
              type: 'object',
              additionalProperties: false,
              required: ['op', 'value'],
              properties: {
                op: { type: 'string', enum: ['equals'] },
                value: {
                  anyOf: [
                    { type: 'string' },
                    { type: 'number' },
                    { type: 'boolean' },
                  ],
                },
              },
            },
          },
        },
        response: { 201: stateOutcome('branchId', ['draft']), ...errors },
      },
    },
    async (request, reply) => {
      const params = request.params as {
        organizationId: string;
        versionId: string;
      };
      const result = await service.addBranch(
        credential(request.headers.authorization),
        params.organizationId,
        params.versionId,
        request.body as {
          id: string;
          sourceId: string;
          targetId: string;
          predicate: { op: 'equals'; value: string | number | boolean };
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/survey-versions/:versionId/publication',
    {
      schema: {
        operationId: 'publishSurveyVersion',
        tags: ['Surveys'],
        security: [{ bearerAuth: [] }],
        params: versionParams,
        response: { 200: publishOutcome, ...errors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        versionId: string;
      };
      return service.publishVersion(
        credential(request.headers.authorization),
        params.organizationId,
        params.versionId,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/survey-campaigns',
    {
      schema: {
        operationId: 'createSurveyCampaign',
        tags: ['Surveys'],
        security: [{ bearerAuth: [] }],
        params: ownerParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'id',
            'versionId',
            'scopeId',
            'mode',
            'startsAt',
            'minCellSize',
          ],
          properties: {
            id: uuidSchema,
            versionId: uuidSchema,
            scopeId: uuidSchema,
            mode: {
              type: 'string',
              enum: ['identified', 'anonymous', 'confidential'],
            },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time', nullable: true },
            minCellSize: { type: 'integer', minimum: 5, maximum: 1000 },
          },
        },
        response: {
          201: stateOutcome('campaignId', ['draft']),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const result = await service.createCampaign(
        credential(request.headers.authorization),
        (request.params as { organizationId: string }).organizationId,
        request.body as {
          id: string;
          versionId: string;
          scopeId: string;
          mode: 'identified' | 'anonymous' | 'confidential';
          startsAt: string;
          endsAt: string | null;
          minCellSize: number;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/survey-campaigns/:campaignId/open',
    {
      schema: {
        operationId: 'openSurveyCampaign',
        tags: ['Surveys'],
        security: [{ bearerAuth: [] }],
        params: campaignParams,
        response: {
          200: stateOutcome('campaignId', ['open']),
          ...errors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        campaignId: string;
      };
      return service.openCampaign(
        credential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/survey-campaigns/:campaignId/invitations',
    {
      schema: {
        operationId: 'inviteSurveyRecipient',
        tags: ['Surveys'],
        security: [{ bearerAuth: [] }],
        params: campaignParams,
        body: recipientBody,
        response: {
          201: stateOutcome('invitationId', ['issued', 'redeemed']),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const params = request.params as {
        organizationId: string;
        campaignId: string;
      };
      const result = await service.inviteRecipient(
        credential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
        request.body as {
          id: string;
          recipientId: string;
          expiresAt: string;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/survey-campaigns/:campaignId/invitations/:invitationId/responses',
    {
      schema: {
        operationId: 'submitInvitedSurveyResponse',
        tags: ['Surveys'],
        security: [{ bearerAuth: [] }],
        params: invitationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'receiptKey', 'answers'],
          properties: {
            id: uuidSchema,
            receiptKey: uuidSchema,
            confidentialConsentId: { ...uuidSchema, nullable: true },
            answers: {
              type: 'array',
              minItems: 1,
              maxItems: 100,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['questionId', 'value'],
                properties: {
                  questionId: uuidSchema,
                  value: answerValueSchema,
                },
              },
            },
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['responseId', 'state', 'receiptKey'],
            properties: {
              responseId: uuidSchema,
              state: { type: 'string', enum: ['submitted'] },
              receiptKey: uuidSchema,
            },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const params = request.params as {
        campaignId: string;
        invitationId: string;
      };
      const body = request.body as {
        id: string;
        receiptKey: string;
        answers: { questionId: string; value: unknown }[];
        confidentialConsentId?: string | null;
      };
      const result = await service.submitResponse(
        credential(request.headers.authorization),
        params.campaignId,
        params.invitationId,
        {
          ...body,
          confidentialConsentId: body.confidentialConsentId ?? null,
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.get(
    '/api/v1/me/survey-invitations/:invitationId/form',
    {
      schema: {
        operationId: 'getMySurveyInvitationForm',
        tags: ['Surveys'],
        security: [{ bearerAuth: [] }],
        params: myInvitationParams,
        response: { 200: invitedFormSchema, ...errors },
      },
    },
    async (request) =>
      service.myInvitationForm(
        credential(request.headers.authorization),
        (request.params as { invitationId: string }).invitationId,
      ),
  );
}
