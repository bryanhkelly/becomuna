import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  uuidSchema,
  recordSchemaOf as record,
} from '../../foundation/http.js';
import {
  basisValues,
  fieldTypes,
  findingKinds,
  workstreamKeys,
  workstreamStates,
} from './workspace-contracts.js';
import {
  createLaunchConversationService,
  type LaunchConversationAssistant,
} from './conversation-service.js';
import { createLaunchWorkspaceService } from './workspace-service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const words = (maxLength: number) =>
  ({ type: 'string', pattern: '\\S', maxLength }) as const;
const choice = <const T extends string>(values: readonly T[]) =>
  ({ type: 'string', enum: [...values] }) as const;
const nullable = <const T extends object>(schema: T) =>
  ({ ...schema, nullable: true }) as const;
const list = <const T extends object>(items: T, maxItems?: number) =>
  ({
    type: 'array',
    items,
    ...(maxItems === undefined ? {} : { maxItems }),
  }) as const;
const text = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const count = { type: 'integer', minimum: 0 } as const;
const time = { type: 'string', format: 'date-time' } as const;
const revision = { type: 'integer', minimum: 0, maximum: 2147483646 } as const;
const path = { type: 'string', maxLength: 122 } as const;

const evidence = list(
  record({ inputId: uuidSchema, start: revision, end: revision }, [
    'start',
    'end',
  ]),
  20,
);
const briefField = {
  ...record(
    {
      state: choice(['known', 'unknown', 'conflicted']),
      value: {},
      basis: choice(basisValues),
      evidence,
      note: words(1000),
      alternatives: list(record({ value: {}, evidence }, ['evidence']), 5),
    },
    ['value', 'basis', 'evidence', 'note', 'alternatives'],
  ),
  description:
    'known carries value and basis; unknown carries only an optional note; conflicted carries 2 to 5 alternatives. Evidence offsets count Unicode characters.',
};
const fields = { type: 'object', additionalProperties: briefField } as const;
const changes = record({
  set: { ...fields, maxProperties: 60 },
  clear: { ...list(path, 60), uniqueItems: true },
});

const streamProperties = {
  key: choice(workstreamKeys),
  state: choice(workstreamStates),
  revision,
  briefRevision: revision,
  blocker: nullable(text),
  updatedAt: time,
  openProposals: revision,
  generation: record({
    ready: flag,
    missing: list(text),
    unresolved: list(text),
    undecided: list(text),
  }),
};
const stream = record({
  ...streamProperties,
  fields,
  decidedPaths: list(text),
  definitions: list(
    record({
      path: text,
      label: text,
      type: choice(fieldTypes),
      required: flag,
      options: list(text),
    }),
  ),
});
const gate = record({ ready: flag, blockers: list(text) });
const workspace = record({
  launchId: uuidSchema,
  launchState: text,
  opened: flag,
  workstreams: list(record(streamProperties)),
  readiness: record({ generate: gate, published: gate, operate: gate }),
});
const input = record({
  id: uuidSchema,
  workstream: nullable(text),
  kind: choice(['text', 'url', 'document']),
  label: text,
  content: nullable(text),
  sourceUri: nullable(text),
  documentVersionId: nullable(uuidSchema),
  digest: text,
  observedAt: nullable(time),
  rightsBasis: text,
  createdBy: uuidSchema,
  createdAt: time,
  redactedAt: nullable(time),
});
const briefRevision = record({
  id: uuidSchema,
  revision,
  schema: text,
  fields,
  changes,
  digest: text,
  proposalId: nullable(uuidSchema),
  createdBy: uuidSchema,
  createdAt: time,
});
const decision = record({
  id: uuidSchema,
  path: text,
  field: briefField,
  briefRevision: revision,
  state: choice(['approved', 'reconsidered']),
  decidedBy: uuidSchema,
  decidedAt: time,
  reconsideredBy: nullable(uuidSchema),
  reconsideredAt: nullable(time),
  reason: nullable(text),
});
const proposal = record({
  id: uuidSchema,
  baseBriefRevision: revision,
  origin: choice(['person', 'assistant']),
  changes,
  findings: list(
    record(
      {
        kind: choice(findingKinds),
        message: text,
        path: text,
        options: list(text),
        evidence,
      },
      ['path', 'options', 'evidence'],
    ),
  ),
  generator: nullable(
    record({ provider: text, model: text, task: text, inputDigest: text }),
  ),
  state: choice(['submitted', 'applied', 'rejected']),
  createdBy: uuidSchema,
  createdAt: time,
  decidedBy: nullable(uuidSchema),
  decidedAt: nullable(time),
  decisionNote: nullable(text),
  appliedBriefRevision: nullable(revision),
});
const outputProperties = {
  id: uuidSchema,
  kind: choice(['website_revision', 'course_version', 'document_version']),
  outputId: uuidSchema,
  briefRevision: revision,
} as const;
const output = record(outputProperties);
const outputRecord = record({
  ...outputProperties,
  createdBy: uuidSchema,
  createdAt: time,
});

const launchParams = {
  organizationId: uuidSchema,
  operationId: uuidSchema,
  siteId: uuidSchema,
  launchId: uuidSchema,
} as const;
const streamParams = {
  ...launchParams,
  workstream: choice(workstreamKeys),
} as const;
const errors = Object.fromEntries(
  [400, 401, 403, 404, 409, 422].map((status) => [status, errorSchema]),
);
const launch =
  '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId';
const workstream = `${launch}/workstreams/:workstream`;

const route = <
  const P extends Record<string, object>,
  const E extends { body?: object; querystring?: object } = object,
>(
  operationId: string,
  params: P,
  response: object,
  extra?: E & { statuses?: number[] },
) => {
  const { statuses = [], ...rest } =
    extra ?? ({} as E & { statuses?: number[] });
  return {
    schema: {
      operationId,
      tags: ['Launch'],
      security: [{ bearerAuth: [] }],
      params: record(params),
      ...rest,
      response: {
        200: response,
        ...errors,
        ...Object.fromEntries(statuses.map((status) => [status, errorSchema])),
      },
    },
  };
};
const page = { querystring: pageQuerySchema } as const;
const credential = (request: FastifyRequest) =>
  bearerCredential(request.headers.authorization);

const section = record({
  key: choice(workstreamKeys),
  title: text,
  purpose: text,
  opening: text,
});
const assistantState = record({ available: flag });
const turn = record({
  id: uuidSchema,
  sequence: revision,
  author: choice(['person', 'assistant']),
  state: choice(['pending', 'submitted', 'completed', 'failed', 'uncertain']),
  body: nullable(text),
  replyTo: nullable(uuidSchema),
  failure: nullable(text),
  proposal: nullable(proposal),
  createdBy: uuidSchema,
  createdAt: time,
  settledAt: nullable(time),
});
const conversation = record({
  section,
  assistant: assistantState,
  workstream: stream,
  turns: list(turn),
});

export function registerLaunchWorkspaceRoutes(
  server: FastifyInstance,
  database: Database,
  assistant?: LaunchConversationAssistant | null,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createLaunchWorkspaceService(database);
  const conversations = createLaunchConversationService(database, assistant);
  const site =
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId';

  app.get(
    `${site}/launches/current`,
    route(
      'getCurrentSiteLaunch',
      {
        organizationId: uuidSchema,
        operationId: uuidSchema,
        siteId: uuidSchema,
      },
      record({
        launchId: nullable(uuidSchema),
        completedLaunchId: nullable(uuidSchema),
      }),
    ),
    (request) => conversations.current(credential(request), request.params),
  );
  app.get(
    `${launch}/studio`,
    route(
      'getLaunchStudio',
      launchParams,
      record({ assistant: assistantState, sections: list(section) }),
    ),
    (request) => conversations.sections(credential(request), request.params),
  );
  app.get(
    `${workstream}/conversation`,
    route('getLaunchConversation', streamParams, conversation),
    (request) =>
      conversations.conversation(credential(request), request.params),
  );
  app.post(
    `${workstream}/conversation/messages`,
    route('postLaunchConversationMessage', streamParams, conversation, {
      body: record({
        body: { ...words(4000), minLength: 1 },
        idempotencyKey: idempotencyKeySchema,
      }),
      statuses: [422, 429],
    }),
    (request) =>
      conversations.post(credential(request), request.params, request.body),
  );

  app.post(
    `${launch}/workspace`,
    route('openLaunchWorkspace', launchParams, workspace),
    (request) => service.open(credential(request), request.params),
  );
  app.get(
    `${launch}/workspace`,
    route('getLaunchWorkspace', launchParams, workspace),
    (request) => service.workspace(credential(request), request.params),
  );
  app.get(
    `${launch}/setup-progress`,
    route(
      'getLaunchSetupProgress',
      launchParams,
      record({
        websites: count,
        publishedWebsites: count,
        invitationsSent: count,
        invitationsAccepted: count,
        programs: count,
        classes: count,
        siteDetails: record({
          missing: list(choice(['description', 'contact'])),
        }),
      }),
    ),
    (request) => service.progress(credential(request), request.params),
  );

  app.post(
    `${launch}/inputs`,
    route('appendLaunchInput', launchParams, input, {
      body: record(
        {
          workstream: choice(workstreamKeys),
          kind: choice(['text', 'url', 'document']),
          label: words(200),
          content: words(50000),
          sourceUri: {
            type: 'string',
            pattern: '^https?://\\S+$',
            maxLength: 2000,
          },
          documentVersionId: uuidSchema,
          observedAt: time,
          rightsBasis: choice([
            'owned',
            'licensed',
            'permission',
            'public_reference',
            'unknown',
          ]),
          idempotencyKey: idempotencyKeySchema,
        },
        [
          'workstream',
          'content',
          'sourceUri',
          'documentVersionId',
          'observedAt',
        ],
      ),
    }),
    (request) =>
      service.appendInput(credential(request), request.params, request.body),
  );
  app.get(
    `${launch}/inputs`,
    route('listLaunchInputs', launchParams, collectionSchemaOf(input), page),
    (request) =>
      service.listInputs(credential(request), request.params, request.query),
  );
  app.get(
    `${launch}/inputs/:inputId`,
    route('getLaunchInput', { ...launchParams, inputId: uuidSchema }, input),
    (request) =>
      service.input(
        credential(request),
        request.params,
        request.params.inputId,
      ),
  );
  app.post(
    `${launch}/inputs/:inputId/redaction`,
    route(
      'redactLaunchInput',
      { ...launchParams, inputId: uuidSchema },
      input,
      { body: record({ reason: words(500) }) },
    ),
    (request) =>
      service.redactInput(
        credential(request),
        request.params,
        request.params.inputId,
        request.body.reason,
      ),
  );

  app.get(
    workstream,
    route('getLaunchWorkstream', streamParams, stream),
    (request) => service.workstream(credential(request), request.params),
  );
  app.post(
    `${workstream}/transitions`,
    route('transitionLaunchWorkstream', streamParams, stream, {
      body: record(
        {
          state: choice(workstreamStates),
          blocker: words(500),
          expectedRevision: revision,
        },
        ['blocker'],
      ),
    }),
    (request) =>
      service.transition(credential(request), request.params, request.body),
  );

  app.post(
    `${workstream}/brief-revisions`,
    route('reviseLaunchBrief', streamParams, stream, {
      body: record({
        changes,
        expectedRevision: revision,
        idempotencyKey: idempotencyKeySchema,
      }),
    }),
    (request) =>
      service.reviseBrief(credential(request), request.params, request.body),
  );
  app.get(
    `${workstream}/brief-revisions`,
    route(
      'listLaunchBriefRevisions',
      streamParams,
      collectionSchemaOf(briefRevision),
      page,
    ),
    (request) =>
      service.listBriefRevisions(
        credential(request),
        request.params,
        request.query,
      ),
  );
  app.get(
    `${workstream}/brief-revisions/:revision`,
    route(
      'getLaunchBriefRevision',
      { ...streamParams, revision },
      briefRevision,
    ),
    (request) =>
      service.briefRevision(
        credential(request),
        request.params,
        request.params.revision,
      ),
  );

  app.post(
    `${workstream}/decisions`,
    route('approveLaunchDecisions', streamParams, stream, {
      body: record({
        paths: { ...list(path, 60), minItems: 1, uniqueItems: true },
        expectedRevision: revision,
        idempotencyKey: idempotencyKeySchema,
      }),
    }),
    (request) =>
      service.approveDecisions(
        credential(request),
        request.params,
        request.body,
      ),
  );
  app.get(
    `${workstream}/decisions`,
    route(
      'listLaunchDecisions',
      streamParams,
      collectionSchemaOf(decision),
      page,
    ),
    (request) =>
      service.listDecisions(credential(request), request.params, request.query),
  );
  app.post(
    `${workstream}/decisions/:decisionId/reconsideration`,
    route(
      'reconsiderLaunchDecision',
      { ...streamParams, decisionId: uuidSchema },
      stream,
      { body: record({ reason: words(1000), expectedRevision: revision }) },
    ),
    (request) =>
      service.reconsiderDecision(
        credential(request),
        request.params,
        request.params.decisionId,
        request.body,
      ),
  );

  app.post(
    `${workstream}/proposals`,
    route('submitLaunchProposal', streamParams, proposal, {
      body: record({
        changes,
        baseBriefRevision: revision,
        idempotencyKey: idempotencyKeySchema,
      }),
    }),
    (request) =>
      service.submitProposal(credential(request), request.params, request.body),
  );
  app.get(
    `${workstream}/proposals`,
    route(
      'listLaunchProposals',
      streamParams,
      collectionSchemaOf(proposal),
      page,
    ),
    (request) =>
      service.listProposals(credential(request), request.params, request.query),
  );
  app.post(
    `${workstream}/proposals/:proposalId/decision`,
    route(
      'decideLaunchProposal',
      { ...streamParams, proposalId: uuidSchema },
      proposal,
      {
        body: record(
          {
            decision: choice(['applied', 'rejected']),
            note: words(1000),
            expectedRevision: revision,
          },
          ['note'],
        ),
      },
    ),
    (request) =>
      service.decideProposal(
        credential(request),
        request.params,
        request.params.proposalId,
        request.body,
      ),
  );

  app.post(
    `${workstream}/outputs`,
    route('linkLaunchOutput', streamParams, output, {
      body: record({
        kind: outputProperties.kind,
        outputId: uuidSchema,
        briefRevision: revision,
        idempotencyKey: idempotencyKeySchema,
      }),
    }),
    (request) =>
      service.linkOutput(credential(request), request.params, request.body),
  );
  app.get(
    `${workstream}/outputs`,
    route(
      'listLaunchOutputs',
      streamParams,
      collectionSchemaOf(outputRecord),
      page,
    ),
    (request) =>
      service.listOutputs(credential(request), request.params, request.query),
  );
}
