import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import {
  basisValues,
  fieldTypes,
  findingKinds,
  workstreamKeys,
  workstreamStates,
  type BriefChanges,
  type WorkstreamState,
} from './workspace-contracts.js';
import type { LaunchScope, LaunchTarget } from './contracts.js';
import {
  createLaunchConversationService,
  type LaunchConversationAssistant,
} from './conversation-service.js';
import {
  createLaunchWorkspaceService,
  type InputBody,
  type PageQuery,
  type StreamTarget,
} from './workspace-service.js';

const record = (
  properties: Record<string, object>,
  optional: readonly string[] = [],
) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties).filter((name) => !optional.includes(name)),
  properties,
});
const words = (maxLength: number) => ({
  type: 'string',
  pattern: '\\S',
  maxLength,
});
const choice = (values: readonly string[]) => ({
  type: 'string',
  enum: [...values],
});
const nullable = (schema: object) => ({ ...schema, nullable: true });
const list = (items: object, maxItems?: number) => ({
  type: 'array',
  items,
  ...(maxItems === undefined ? {} : { maxItems }),
});
const text = { type: 'string' };
const flag = { type: 'boolean' };
const count = { type: 'integer', minimum: 0 };
const time = { type: 'string', format: 'date-time' };
const revision = { type: 'integer', minimum: 0, maximum: 2147483646 };
const path = { type: 'string', maxLength: 122 };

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
const fields = { type: 'object', additionalProperties: briefField };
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
};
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
};
const streamParams = { ...launchParams, workstream: choice(workstreamKeys) };
const errors = Object.fromEntries(
  [400, 401, 403, 404, 409, 422].map((status) => [status, errorSchema]),
);
const launch =
  '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId';
const workstream = `${launch}/workstreams/:workstream`;

const route = (
  operationId: string,
  params: Record<string, object>,
  response: object,
  extra: { body?: object; querystring?: object; statuses?: number[] } = {},
) => {
  const { statuses = [], ...rest } = extra;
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
const page = { querystring: pageQuerySchema };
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
  app: FastifyInstance,
  database: Database,
  assistant?: LaunchConversationAssistant | null,
) {
  const service = createLaunchWorkspaceService(database);
  const conversations = createLaunchConversationService(database, assistant);
  const site =
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId';

  app.get<{ Params: LaunchScope }>(
    `${site}/launches/current`,
    route(
      'getCurrentSiteLaunch',
      {
        organizationId: uuidSchema,
        operationId: uuidSchema,
        siteId: uuidSchema,
      },
      record({ launchId: nullable(uuidSchema) }),
    ),
    (request) => conversations.current(credential(request), request.params),
  );
  app.get<{ Params: LaunchTarget }>(
    `${launch}/studio`,
    route(
      'getLaunchStudio',
      launchParams,
      record({ assistant: assistantState, sections: list(section) }),
    ),
    (request) => conversations.sections(credential(request), request.params),
  );
  app.get<{ Params: StreamTarget }>(
    `${workstream}/conversation`,
    route('getLaunchConversation', streamParams, conversation),
    (request) =>
      conversations.conversation(credential(request), request.params),
  );
  app.post<{
    Params: StreamTarget;
    Body: { body: string; idempotencyKey: string };
  }>(
    `${workstream}/conversation/messages`,
    route('postLaunchConversationMessage', streamParams, conversation, {
      body: record({
        body: { ...words(4000), minLength: 1 },
        idempotencyKey: idempotencyKeySchema,
      }),
      statuses: [429],
    }),
    (request) =>
      conversations.post(credential(request), request.params, request.body),
  );

  app.post<{ Params: LaunchTarget }>(
    `${launch}/workspace`,
    route('openLaunchWorkspace', launchParams, workspace),
    (request) => service.open(credential(request), request.params),
  );
  app.get<{ Params: LaunchTarget }>(
    `${launch}/workspace`,
    route('getLaunchWorkspace', launchParams, workspace),
    (request) => service.workspace(credential(request), request.params),
  );
  app.get<{ Params: LaunchTarget }>(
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

  app.post<{ Params: LaunchTarget; Body: InputBody }>(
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
  app.get<{ Params: LaunchTarget; Querystring: PageQuery }>(
    `${launch}/inputs`,
    route('listLaunchInputs', launchParams, collectionSchemaOf(input), page),
    (request) =>
      service.listInputs(credential(request), request.params, request.query),
  );
  app.get<{ Params: LaunchTarget & { inputId: string } }>(
    `${launch}/inputs/:inputId`,
    route('getLaunchInput', { ...launchParams, inputId: uuidSchema }, input),
    (request) =>
      service.input(
        credential(request),
        request.params,
        request.params.inputId,
      ),
  );
  app.post<{
    Params: LaunchTarget & { inputId: string };
    Body: { reason: string };
  }>(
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

  app.get<{ Params: StreamTarget }>(
    workstream,
    route('getLaunchWorkstream', streamParams, stream),
    (request) => service.workstream(credential(request), request.params),
  );
  app.post<{
    Params: StreamTarget;
    Body: {
      state: WorkstreamState;
      blocker?: string;
      expectedRevision: number;
    };
  }>(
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

  app.post<{
    Params: StreamTarget;
    Body: {
      changes: BriefChanges;
      expectedRevision: number;
      idempotencyKey: string;
    };
  }>(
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
  app.get<{ Params: StreamTarget; Querystring: PageQuery }>(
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
  app.get<{ Params: StreamTarget & { revision: number } }>(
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

  app.post<{
    Params: StreamTarget;
    Body: { paths: string[]; expectedRevision: number; idempotencyKey: string };
  }>(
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
  app.get<{ Params: StreamTarget; Querystring: PageQuery }>(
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
  app.post<{
    Params: StreamTarget & { decisionId: string };
    Body: { reason: string; expectedRevision: number };
  }>(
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

  app.post<{
    Params: StreamTarget;
    Body: {
      changes: BriefChanges;
      baseBriefRevision: number;
      idempotencyKey: string;
    };
  }>(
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
  app.get<{ Params: StreamTarget; Querystring: PageQuery }>(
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
  app.post<{
    Params: StreamTarget & { proposalId: string };
    Body: {
      decision: 'applied' | 'rejected';
      note?: string;
      expectedRevision: number;
    };
  }>(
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

  app.post<{
    Params: StreamTarget;
    Body: {
      kind: string;
      outputId: string;
      briefRevision: number;
      idempotencyKey: string;
    };
  }>(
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
  app.get<{ Params: StreamTarget; Querystring: PageQuery }>(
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
