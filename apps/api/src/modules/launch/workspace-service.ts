import { isDeepStrictEqual } from 'node:util';
import {
  withAttributedPrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { pageOf, pageInput } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import type { LaunchTarget } from './contracts.js';
import { launchOverview } from './repository.js';
import { requireLaunchScope } from './service.js';
import {
  briefChangeProblems,
  briefFields,
  generationReadiness,
  isStorableText,
  type BriefChanges,
  type WorkstreamKey,
  type WorkstreamState,
} from './workspace-contracts.js';
import * as repository from './workspace-repository.js';
import type {
  Page,
  WorkspaceCommand,
  WorkstreamRow,
} from './workspace-repository.js';

export interface StreamTarget extends LaunchTarget {
  workstream: WorkstreamKey;
}
export interface PageQuery {
  limit?: number;
  cursor?: string;
}
export interface InputBody {
  workstream?: WorkstreamKey;
  kind: 'text' | 'url' | 'document';
  label: string;
  content?: string;
  sourceUri?: string;
  documentVersionId?: string;
  observedAt?: string;
  rightsBasis: string;
  idempotencyKey: string;
}

const ONE: Page = { limit: 1, after: null };
const iso = (value: Date | null) => value?.toISOString() ?? null;

function invalid(fields: Record<string, string[]>): ApiError {
  return new ApiError(
    400,
    'invalid_request',
    'The request could not be validated.',
    { fields },
  );
}

function requireStorable(fields: Record<string, string | null | undefined>) {
  for (const [name, value] of Object.entries(fields)) {
    if (value && !isStorableText(value)) {
      throw invalid({ [name]: ['contains characters that cannot be stored'] });
    }
  }
}

function requireChanges(workstream: WorkstreamKey, changes: BriefChanges) {
  const problems = briefChangeProblems(workstream, changes);
  if (Object.keys(problems).length > 0) throw invalid(problems);
}

// The database enforces this too. Checking here lets the caller see which
// approved choices must be reconsidered first.
function requireUndecided(stream: WorkstreamRow, changes: BriefChanges) {
  const blocked = stream.decided_paths.filter(
    (path) =>
      changes.clear.includes(path) ||
      (changes.set[path] !== undefined &&
        !isDeepStrictEqual(changes.set[path], stream.fields[path])),
  );
  if (blocked.length > 0) {
    throw new ApiError(
      409,
      'decision_protected',
      'An approved decision must be reconsidered before it can change.',
      {
        fields: Object.fromEntries(
          blocked.map((path) => [path, ['has an approved decision']]),
        ),
      },
    );
  }
}

function streamView(row: WorkstreamRow) {
  return {
    key: row.key,
    state: row.state,
    revision: row.revision,
    briefRevision: row.brief_revision,
    blocker: row.blocker,
    updatedAt: row.updated_at.toISOString(),
    openProposals: row.open_proposals,
    generation: generationReadiness(row.key, row.fields, row.decided_paths),
  };
}

function inputView(row: repository.InputRow) {
  return {
    id: row.id,
    workstream: row.workstream,
    kind: row.kind,
    label: row.redacted_at ? 'Redacted source' : row.label,
    content: row.redacted_at ? null : row.content,
    sourceUri: row.redacted_at ? null : row.source_uri,
    documentVersionId: row.document_version_id,
    digest: row.digest,
    observedAt: iso(row.observed_at),
    rightsBasis: row.rights_basis,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    redactedAt: iso(row.redacted_at),
  };
}

function revisionView(row: repository.BriefRevisionRow) {
  return {
    id: row.id,
    revision: row.revision,
    schema: row.schema,
    fields: row.content.fields,
    changes: row.changes,
    digest: row.digest,
    proposalId: row.proposal_id,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
  };
}

export function proposalView(row: repository.ProposalRow) {
  return {
    id: row.id,
    baseBriefRevision: row.base_brief_revision,
    origin: row.origin,
    changes: row.changes,
    findings: row.findings,
    generator: row.generator,
    state: row.state,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    decidedBy: row.decided_by,
    decidedAt: iso(row.decided_at),
    decisionNote: row.decision_note,
    appliedBriefRevision: row.applied_brief_revision,
  };
}

function outputView(row: repository.OutputRow) {
  return {
    id: row.id,
    kind: row.kind,
    outputId: row.output_id,
    briefRevision: row.brief_revision,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
  };
}

export async function readStream(sql: Sql, scope: StreamTarget) {
  const { rows } = await repository.readWorkspace(sql, scope);
  return requireVisibleResult(
    rows.filter((row) => row.key === scope.workstream),
  );
}

export async function streamDetail(sql: Sql, scope: StreamTarget) {
  const row = await readStream(sql, scope);
  return {
    ...streamView(row),
    fields: row.fields,
    decidedPaths: row.decided_paths,
    definitions: Object.entries(briefFields[row.key]).map(
      ([path, definition]) => ({
        path,
        label: definition.label,
        type: definition.type,
        required: definition.required,
        options: [...(definition.options ?? [])],
      }),
    ),
  };
}

async function workspaceView(sql: Sql, scope: LaunchTarget) {
  const { rows } = await repository.readWorkspace(sql, scope);
  const overview = requireVisibleResult(
    (await launchOverview(sql, scope, scope.launchId)).rows,
  );
  const order = Object.keys(briefFields);
  const workstreams = rows
    .map(streamView)
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const website = workstreams.find((item) => item.key === 'website_brand');
  const siteMissing = repository.siteDetailsMissing(
    await repository.readSiteFacts(sql, scope),
  );
  const operateBlockers = [
    ...overview.blockers,
    ...(siteMissing.length > 0 ? ['site_details_incomplete'] : []),
  ];
  const publishBlockers = [
    ...(website?.state === 'approved' ? [] : ['website_brief_not_approved']),
    ...overview.blockers.filter((code) => code === 'website_not_published'),
  ];
  return {
    launchId: scope.launchId,
    launchState: overview.state,
    opened: workstreams.length > 0,
    workstreams,
    // Three separate questions. Private briefs never answer the last two;
    // those facts come from the domains that publish and authorize.
    readiness: {
      generate: {
        ready:
          workstreams.length > 0 &&
          workstreams.every((item) => item.generation.ready),
        blockers: workstreams
          .filter((item) => !item.generation.ready)
          .map((item) => item.key),
      },
      published: {
        ready: publishBlockers.length === 0,
        blockers: publishBlockers,
      },
      operate: {
        ready: overview.stages.open.ready && operateBlockers.length === 0,
        blockers: operateBlockers,
      },
    },
  };
}

async function readProposal(sql: Sql, scope: StreamTarget, id: string) {
  return requireVisibleResult(
    (await repository.listProposals(sql, scope, scope.workstream, id, ONE))
      .rows,
  );
}

/** The protected read and write transactions every launch command shares. */
export function launchTransactions(database: Database) {
  function read<T, S extends LaunchTarget>(
    credential: string,
    scope: S,
    work: (sql: Sql) => Promise<T>,
  ) {
    return withAttributedPrincipal(
      database,
      credential,
      true,
      (sql, principal) => {
        requireLaunchScope(principal, scope);
        return work(sql);
      },
    );
  }

  function write<T>(
    credential: string,
    scope: LaunchTarget,
    work: (
      sql: Sql,
      command: WorkspaceCommand,
      identify: (kind: string, ...parts: string[]) => string,
      principal: Principal,
    ) => Promise<T>,
  ) {
    return withAttributedPrincipal(
      database,
      credential,
      false,
      (sql, principal: Principal) => {
        requireLaunchScope(principal, scope);
        return work(
          sql,
          {
            organizationId: scope.organizationId,
            operationId: scope.operationId,
            siteId: scope.siteId,
            launchId: scope.launchId,
            sessionId: principal.sessionId,
            digest: principal.digest,
          },
          (kind, ...parts) =>
            deterministicId([
              kind,
              principal.actorPersonId,
              scope.organizationId,
              ...parts,
            ]),
          principal,
        );
      },
    );
  }

  return { read, write };
}

export function createLaunchWorkspaceService(database: Database) {
  const { read, write } = launchTransactions(database);

  function list<Row extends { id: string }, View>(
    credential: string,
    scope: LaunchTarget,
    query: PageQuery,
    load: (sql: Sql, page: Page) => Promise<{ rows: Row[] }>,
    view: (row: Row) => View,
  ) {
    const { limit, fetchLimit, after } = pageInput(query);
    return read(credential, scope, async (sql) => {
      const { rows } = await load(sql, { limit: fetchLimit, after });
      const page = pageOf(rows, limit, (row) => row.id);
      return { items: page.items.map(view), nextCursor: page.nextCursor };
    });
  }

  return {
    open(credential: string, scope: LaunchTarget) {
      return write(credential, scope, async (sql, command) => {
        await repository.openWorkspace(sql, command);
        return workspaceView(sql, scope);
      });
    },
    workspace(credential: string, scope: LaunchTarget) {
      return read(credential, scope, (sql) => workspaceView(sql, scope));
    },
    /** What the site has set up for each Launch Studio section. */
    progress(credential: string, scope: LaunchTarget) {
      return read(credential, scope, async (sql) => {
        const progress = requireVisibleResult(
          (await repository.setupProgress(sql, scope)).rows,
        ).progress;
        return {
          ...progress,
          siteDetails: {
            missing: repository.siteDetailsMissing(
              await repository.readSiteFacts(sql, scope),
            ),
          },
        };
      });
    },
    workstream(credential: string, scope: StreamTarget) {
      return read(credential, scope, (sql) => streamDetail(sql, scope));
    },
    transition(
      credential: string,
      scope: StreamTarget,
      body: {
        state: WorkstreamState;
        blocker?: string;
        expectedRevision: number;
      },
    ) {
      requireStorable({ blocker: body.blocker });
      if ((body.state === 'blocked') !== (body.blocker !== undefined)) {
        throw invalid({
          blocker: ['is required when blocked and not allowed otherwise'],
        });
      }
      return write(credential, scope, async (sql, command) => {
        const stream = await readStream(sql, scope);
        // A matching revision pins this check to what the command will lock.
        // Otherwise the command decides between a replay and a conflict.
        if (
          stream.revision === body.expectedRevision &&
          (body.state === 'ready_for_review' || body.state === 'approved')
        ) {
          const { missing, unresolved, undecided } = generationReadiness(
            stream.key,
            stream.fields,
            stream.decided_paths,
          );
          const incomplete = [
            ...missing.map((path) => [path, 'is required']),
            ...unresolved.map((path) => [path, 'is unresolved']),
            ...(body.state === 'approved'
              ? undecided.map((path) => [path, 'needs an approved decision'])
              : []),
          ] as [string, string][];
          if (incomplete.length > 0) {
            throw new ApiError(
              422,
              'brief_incomplete',
              'The brief is not complete enough for this step.',
              {
                fields: Object.fromEntries(
                  incomplete.map(([path, problem]) => [path, [problem]]),
                ),
              },
            );
          }
        }
        await repository.transitionWorkstream(
          sql,
          command,
          scope.workstream,
          body.expectedRevision,
          body.state,
          body.blocker ?? null,
        );
        return streamDetail(sql, scope);
      });
    },
    appendInput(credential: string, scope: LaunchTarget, body: InputBody) {
      requireStorable({
        label: body.label,
        content: body.content,
        sourceUri: body.sourceUri,
      });
      const expected = {
        text: 'content',
        url: 'sourceUri',
        document: 'documentVersionId',
      }[body.kind];
      for (const name of [
        'content',
        'sourceUri',
        'documentVersionId',
      ] as const) {
        if ((name === expected) !== (body[name] !== undefined)) {
          throw invalid({
            [name]: [
              name === expected
                ? `is required for ${body.kind} input`
                : `is not allowed for ${body.kind} input`,
            ],
          });
        }
      }
      if (body.observedAt !== undefined) {
        const observed = new Date(body.observedAt);
        const year = observed.getUTCFullYear();
        if (
          !Number.isFinite(year) ||
          body.observedAt.startsWith('0000-') ||
          year < 1 ||
          year > 9999
        ) {
          throw invalid({
            observedAt: ['must identify a date in years 0001–9999 UTC'],
          });
        }
      }
      if (body.sourceUri !== undefined) {
        const url = URL.canParse(body.sourceUri)
          ? new URL(body.sourceUri)
          : undefined;
        if (!url || url.username || url.password) {
          throw invalid({
            sourceUri: ['must be a web address without sign-in details'],
          });
        }
      }
      return write(credential, scope, async (sql, command, identify) => {
        const id = identify('launch-input', body.idempotencyKey);
        await repository.appendInput(sql, command, {
          id,
          workstream: body.workstream ?? null,
          kind: body.kind,
          label: body.label,
          content: body.content ?? null,
          sourceUri: body.sourceUri ?? null,
          documentVersionId: body.documentVersionId ?? null,
          observedAt: body.observedAt ?? null,
          rightsBasis: body.rightsBasis,
        });
        return inputView(
          requireVisibleResult(
            (await repository.listInputs(sql, scope, id, ONE)).rows,
          ),
        );
      });
    },
    input(credential: string, scope: LaunchTarget, inputId: string) {
      return read(credential, scope, async (sql) =>
        inputView(
          requireVisibleResult(
            (await repository.listInputs(sql, scope, inputId, ONE)).rows,
          ),
        ),
      );
    },
    listInputs(credential: string, scope: LaunchTarget, query: PageQuery) {
      return list(
        credential,
        scope,
        query,
        (sql, page) => repository.listInputs(sql, scope, null, page),
        inputView,
      );
    },
    redactInput(
      credential: string,
      scope: LaunchTarget,
      inputId: string,
      reason: string,
    ) {
      requireStorable({ reason });
      return write(credential, scope, async (sql, command) => {
        await repository.redactInput(sql, command, inputId, reason);
        return inputView(
          requireVisibleResult(
            (await repository.listInputs(sql, scope, inputId, ONE)).rows,
          ),
        );
      });
    },
    reviseBrief(
      credential: string,
      scope: StreamTarget,
      body: {
        changes: BriefChanges;
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      requireChanges(scope.workstream, body.changes);
      return write(credential, scope, async (sql, command, identify) => {
        const stream = await readStream(sql, scope);
        if (stream.revision === body.expectedRevision) {
          requireUndecided(stream, body.changes);
        }
        await repository.reviseBrief(
          sql,
          command,
          scope.workstream,
          identify('launch-brief', body.idempotencyKey),
          body.expectedRevision,
          body.changes,
        );
        return streamDetail(sql, scope);
      });
    },
    listBriefRevisions(
      credential: string,
      scope: StreamTarget,
      query: PageQuery,
    ) {
      return list(
        credential,
        scope,
        query,
        (sql, page) =>
          repository.listBriefRevisions(
            sql,
            scope,
            scope.workstream,
            null,
            page,
          ),
        revisionView,
      );
    },
    briefRevision(credential: string, scope: StreamTarget, revision: number) {
      return read(credential, scope, async (sql) =>
        revisionView(
          requireVisibleResult(
            (
              await repository.listBriefRevisions(
                sql,
                scope,
                scope.workstream,
                revision,
                ONE,
              )
            ).rows,
          ),
        ),
      );
    },
    approveDecisions(
      credential: string,
      scope: StreamTarget,
      body: {
        paths: string[];
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      if (
        body.paths.some(
          (path) => !Object.hasOwn(briefFields[scope.workstream], path),
        )
      ) {
        throw invalid({ paths: ['must name fields of this workstream'] });
      }
      const paths = [...body.paths].sort();
      return write(credential, scope, async (sql, command, identify) => {
        await repository.approveDecisions(
          sql,
          command,
          scope.workstream,
          body.expectedRevision,
          paths.map((_, index) =>
            identify('launch-decision', body.idempotencyKey, String(index)),
          ),
          paths,
        );
        return streamDetail(sql, scope);
      });
    },
    reconsiderDecision(
      credential: string,
      scope: StreamTarget,
      decisionId: string,
      body: { reason: string; expectedRevision: number },
    ) {
      requireStorable({ reason: body.reason });
      return write(credential, scope, async (sql, command) => {
        await repository.reconsiderDecision(
          sql,
          command,
          scope.workstream,
          decisionId,
          body.expectedRevision,
          body.reason,
        );
        return streamDetail(sql, scope);
      });
    },
    listDecisions(credential: string, scope: StreamTarget, query: PageQuery) {
      return list(
        credential,
        scope,
        query,
        (sql, page) =>
          repository.listDecisions(sql, scope, scope.workstream, page),
        (row) => ({
          id: row.id,
          path: row.path,
          field: row.field,
          briefRevision: row.brief_revision,
          state: row.state,
          decidedBy: row.decided_by,
          decidedAt: row.decided_at.toISOString(),
          reconsideredBy: row.reconsidered_by,
          reconsideredAt: iso(row.reconsidered_at),
          reason: row.reason,
        }),
      );
    },
    // A person's proposal. Only server-side intelligence may record an
    // assistant origin, so callers cannot choose it here.
    submitProposal(
      credential: string,
      scope: StreamTarget,
      body: {
        changes: BriefChanges;
        baseBriefRevision: number;
        idempotencyKey: string;
      },
    ) {
      requireChanges(scope.workstream, body.changes);
      return write(credential, scope, async (sql, command, identify) => {
        const stream = await readStream(sql, scope);
        if (stream.brief_revision === body.baseBriefRevision) {
          requireUndecided(stream, body.changes);
        }
        const id = identify('launch-proposal', body.idempotencyKey);
        await repository.submitProposal(sql, command, scope.workstream, {
          id,
          baseBriefRevision: body.baseBriefRevision,
          origin: 'person',
          changes: body.changes,
          findings: [],
          generator: null,
        });
        return proposalView(await readProposal(sql, scope, id));
      });
    },
    decideProposal(
      credential: string,
      scope: StreamTarget,
      proposalId: string,
      body: {
        decision: 'applied' | 'rejected';
        note?: string;
        expectedRevision: number;
      },
    ) {
      requireStorable({ note: body.note });
      return write(credential, scope, async (sql, command) => {
        const proposal = await readProposal(sql, scope, proposalId);
        if (body.decision === 'applied' && proposal.state === 'submitted') {
          requireChanges(scope.workstream, proposal.changes);
          const stream = await readStream(sql, scope);
          if (stream.brief_revision === proposal.base_brief_revision) {
            requireUndecided(stream, proposal.changes);
          }
        }
        await repository.decideProposal(sql, command, scope.workstream, {
          proposalId,
          expectedRevision: body.expectedRevision,
          decision: body.decision,
          note: body.note ?? null,
          // At most one brief revision can ever come from a proposal.
          briefRevisionId: deterministicId([
            'launch-proposal-brief',
            proposal.id,
          ]),
        });
        return proposalView(await readProposal(sql, scope, proposalId));
      });
    },
    listProposals(credential: string, scope: StreamTarget, query: PageQuery) {
      return list(
        credential,
        scope,
        query,
        (sql, page) =>
          repository.listProposals(sql, scope, scope.workstream, null, page),
        proposalView,
      );
    },
    linkOutput(
      credential: string,
      scope: StreamTarget,
      body: {
        kind: string;
        outputId: string;
        briefRevision: number;
        idempotencyKey: string;
      },
    ) {
      return write(credential, scope, async (sql, command, identify) => {
        const id = identify('launch-output', body.idempotencyKey);
        await repository.linkOutput(
          sql,
          command,
          scope.workstream,
          id,
          body.briefRevision,
          body.kind,
          body.outputId,
        );
        return {
          id,
          kind: body.kind,
          outputId: body.outputId,
          briefRevision: body.briefRevision,
        };
      });
    },
    listOutputs(credential: string, scope: StreamTarget, query: PageQuery) {
      return list(
        credential,
        scope,
        query,
        (sql, page) =>
          repository.listOutputs(sql, scope, scope.workstream, page),
        outputView,
      );
    },
  };
}
