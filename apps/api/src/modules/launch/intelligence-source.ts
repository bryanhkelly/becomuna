import { withAttributedPrincipal } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { sha256 } from '../../foundation/semantic-identity.js';
import { requireLaunchScope } from './service.js';
import {
  listInputs,
  readWorkspace,
  type InputRow,
  type WorkstreamRow,
} from './workspace-repository.js';
import type { StreamTarget } from './workspace-service.js';
import type { LaunchIntelligenceContext } from './intelligence-task.js';

export interface LaunchSourceSelection {
  inputId: string;
  start: number;
  end: number;
}

function invalidSource(): never {
  throw new ApiError(
    422,
    'invalid_precondition',
    'The source is not available for this launch workstream.',
  );
}

/** Private retained text only. A stored rights basis is NOT an egress grant. */
export function projectLaunchSource(
  stream: WorkstreamRow,
  source: InputRow,
  scope: StreamTarget,
  request: {
    expectedBriefRevision: number;
    intent: string;
    selection: LaunchSourceSelection;
  },
) {
  if (
    stream.key !== scope.workstream ||
    stream.brief_revision !== request.expectedBriefRevision
  ) {
    throw new ApiError(
      409,
      'conflict_revision',
      'The brief changed. Refresh before requesting assistance.',
    );
  }
  const { selection } = request;
  if (
    source.id !== selection.inputId ||
    (source.workstream !== null && source.workstream !== scope.workstream) ||
    source.kind !== 'text' ||
    source.redacted_at !== null ||
    source.content === null ||
    sha256(source.content) !== source.digest ||
    !['owned', 'licensed', 'permission'].includes(source.rights_basis)
  ) {
    return invalidSource();
  }
  const characters = [...source.content];
  if (
    !Number.isSafeInteger(selection.start) ||
    !Number.isSafeInteger(selection.end) ||
    selection.start < 0 ||
    selection.end <= selection.start ||
    selection.end > characters.length ||
    selection.end - selection.start > 12000
  ) {
    return invalidSource();
  }
  const context: LaunchIntelligenceContext = {
    launchId: scope.launchId,
    workstream: scope.workstream,
    baseBriefRevision: stream.brief_revision,
    fields: stream.fields,
    decidedPaths: stream.decided_paths,
    intent: request.intent,
    passages: [
      {
        inputId: source.id,
        start: selection.start,
        text: characters.slice(selection.start, selection.end).join(''),
      },
    ],
  };
  return {
    context,
    source: {
      inputId: source.id,
      text: source.content,
      digest: source.digest,
      rightsBasis: source.rights_basis,
    },
  };
}

/**
 * Resolves the actual scoped brief and source in the restricted transaction.
 * Deliberately returns no VerifiedAiJobAuthority: the native asset/grant,
 * full-context egress permission and spend authorization are separate gates.
 */
export function resolvePrivateLaunchSource(
  database: Database,
  credential: string,
  scope: StreamTarget,
  request: {
    expectedBriefRevision: number;
    intent: string;
    selection: LaunchSourceSelection;
  },
) {
  return withAttributedPrincipal(
    database,
    credential,
    true,
    async (sql, principal) => {
      requireLaunchScope(principal, scope);
      const stream = requireVisibleResult(
        (await readWorkspace(sql, scope)).rows.filter(
          (row) => row.key === scope.workstream,
        ),
      );
      const source = requireVisibleResult(
        (
          await listInputs(sql, scope, request.selection.inputId, {
            limit: 1,
            after: null,
          })
        ).rows,
      );
      return projectLaunchSource(stream, source, scope, request);
    },
    scope.organizationId,
    'serializable',
  );
}
