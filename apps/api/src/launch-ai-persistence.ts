import { z } from 'zod';
import { withSessionPrincipal } from './foundation/context.js';
import type { Database } from './foundation/database.js';
import { ApiError, requireVisibleResult } from './foundation/errors.js';
import { deterministicId } from './foundation/identity.js';
import { semanticDigest, sha256 } from './foundation/semantic-identity.js';
import {
  launchIntelligenceJob,
  launchIntelligenceSubmission,
} from './launch-ai-job.js';
import {
  prepareLaunchIntelligenceTask,
  validateLaunchIntelligenceOutput,
  type LaunchIntelligenceContext,
} from './modules/launch/intelligence-task.js';
import { requireLaunchScope } from './modules/launch/service.js';
import {
  listInputs,
  listProposals,
  readWorkspace,
  submitProposal,
} from './modules/launch/workspace-repository.js';
import type { StreamTarget } from './modules/launch/workspace-service.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const acceptedRun = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  jobType: z.literal('launch.proposal'),
  jobVersion: z.literal('v1'),
  inputDigest: digest,
  contractDigest: digest,
  workState: z.literal('accepted'),
  outputDigest: digest,
  artifactAssetId: z.uuid(),
  attempts: z.array(
    z.object({
      id: z.uuid(),
      state: z.string(),
      provider: z.string().min(1),
      actualModel: z.string().nullable(),
      artifactDigest: digest.nullable(),
    }),
  ),
});
const artifactSchema = z.strictObject({
  schema: z.literal('ai-job-output/v1'),
  parents: z.tuple([digest]),
  content: z.strictObject({ text: z.string().max(64000) }),
});

/** Revalidate actual accepted artifact bytes, never a caller's proposed JSON. */
export function validateAcceptedLaunchOutput(input: {
  organizationId: string;
  runId: string;
  assetId: string;
  context: LaunchIntelligenceContext;
  run: unknown;
  artifact: string;
}) {
  const run = acceptedRun.parse(input.run);
  const task = prepareLaunchIntelligenceTask(input.context);
  const submission = launchIntelligenceSubmission(input.context);
  const expectedInput = semanticDigest(
    'ai-job-input/v1',
    [launchIntelligenceJob.definitionDigest],
    submission,
  );
  if (
    run.id !== input.runId ||
    run.organizationId !== input.organizationId ||
    run.contractDigest !== launchIntelligenceJob.definitionDigest ||
    run.inputDigest !== expectedInput ||
    run.artifactAssetId !== input.assetId ||
    input.artifact.length > 400000 ||
    sha256(input.artifact) !== run.outputDigest
  ) {
    throw new Error('Launch accepted artifact identity mismatch');
  }
  const attempt = run.attempts.filter((item) => item.state === 'accepted');
  const winner = attempt[0];
  if (
    attempt.length !== 1 ||
    !winner?.actualModel ||
    winner.artifactDigest !== run.outputDigest
  ) {
    throw new Error('Launch accepted attempt identity mismatch');
  }
  const artifact = artifactSchema.parse(JSON.parse(input.artifact) as unknown);
  if (artifact.parents[0] !== task.taskDigest) {
    throw new Error('Launch accepted task mismatch');
  }
  const output = validateLaunchIntelligenceOutput(task, artifact.content.text);
  return {
    output,
    generator: {
      provider: winner.provider,
      model: winner.actualModel,
      task: 'launch.proposal/v1',
      inputDigest: task.taskDigest,
    },
  };
}

/**
 * Internal handoff only. The trusted worker supplies the original authorized
 * context and the bytes of the attached private Files asset. No HTTP route
 * accepts these inputs. The accepted run and artifact digest are re-read under
 * the restricted application role before the existing proposal command runs.
 */
export function persistAcceptedLaunchOutput(
  database: Database,
  credential: string,
  scope: StreamTarget,
  input: {
    runId: string;
    assetId: string;
    context: LaunchIntelligenceContext;
    artifact: string;
  },
) {
  if (
    input.context.launchId !== scope.launchId ||
    input.context.workstream !== scope.workstream
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  return withSessionPrincipal(
    database,
    credential,
    false,
    async (sql, principal) => {
      requireLaunchScope(principal, scope);
      requireVisibleResult(
        (await readWorkspace(sql, scope)).rows.filter(
          (item) => item.key === scope.workstream,
        ),
      );
      for (const passage of input.context.passages) {
        const source = requireVisibleResult(
          (
            await listInputs(sql, scope, passage.inputId, {
              limit: 1,
              after: null,
            })
          ).rows,
        );
        if (
          source.redacted_at !== null ||
          source.kind !== 'text' ||
          source.content === null ||
          (source.workstream !== null &&
            source.workstream !== scope.workstream) ||
          sha256(source.content) !== source.digest ||
          !['owned', 'licensed', 'permission'].includes(source.rights_basis) ||
          [...source.content]
            .slice(passage.start, passage.start + [...passage.text].length)
            .join('') !== passage.text
        ) {
          throw new ApiError(
            422,
            'invalid_precondition',
            'The original launch source is no longer available.',
          );
        }
      }
      const row = requireVisibleResult(
        (
          await sql.query<{ run: unknown }>(
            'SELECT becomuna_auth.read_generation_run($1,$2,$3) AS run',
            [principal.sessionId, principal.digest, input.runId],
          )
        ).rows,
      );
      const { output, generator } = validateAcceptedLaunchOutput({
        ...input,
        organizationId: scope.organizationId,
        run: row.run,
      });
      if (output.kind === 'findings_only') {
        // The existing Foundation command requires actual changes. Findings
        // remain in the accepted immutable artifact, not a synthetic brief edit.
        return {
          kind: 'findings_only' as const,
          runId: input.runId,
          findings: output.findings,
        };
      }
      const id = deterministicId([
        'launch-assistant-proposal-v1',
        scope.organizationId,
        scope.operationId,
        scope.siteId,
        scope.launchId,
        scope.workstream,
        input.runId,
      ]);
      await submitProposal(
        sql,
        { ...scope, sessionId: principal.sessionId, digest: principal.digest },
        scope.workstream,
        {
          id,
          baseBriefRevision: output.baseBriefRevision,
          origin: 'assistant',
          changes: output.changes,
          findings: output.findings,
          generator,
        },
      );
      const proposal = requireVisibleResult(
        (
          await listProposals(sql, scope, scope.workstream, id, {
            limit: 1,
            after: null,
          })
        ).rows,
      );
      return { kind: 'proposal' as const, proposal };
    },
    scope.organizationId,
    'serializable',
  );
}
