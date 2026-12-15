import { validateTemplateRelease } from '../../../../../packages/website-renderer/release.mjs';
import {
  ApiError,
  requireMutationResult as one,
} from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import type { Sql } from '../../foundation/database.js';
import type { LaunchCommand } from './repository.js';
import { validateInstalledContract } from '../../../../../packages/website-renderer/snapshot.mjs';
import * as repository from './repository.js';

export type TemplateReleaseApproval = {
  manifestSha256: string;
  sourceRevision: string;
};

function packDisplayName(pack: Record<string, unknown>, code: string): string {
  const raw = pack['name'];
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }
  return code
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export async function installTemplateReleasePacks(
  sql: Sql,
  command: LaunchCommand,
  approval: TemplateReleaseApproval,
  packs: ReadonlyArray<{
    code: string;
    displayName: string;
    contract: Record<string, unknown>;
  }>,
) {
  const installed = [];
  for (const pack of packs) {
    try {
      validateInstalledContract(pack.contract);
    } catch (error) {
      throw new ApiError(
        422,
        'invalid_precondition',
        error instanceof Error
          ? error.message
          : 'Invalid template pack contract.',
      );
    }
    const release = pack.contract['release'] as { fileSha256: string };
    if (!release?.fileSha256) {
      throw new ApiError(
        422,
        'invalid_precondition',
        'Missing release fileSha256.',
      );
    }
    const templateId = deterministicId(['website-template', pack.code]);
    const versionId = deterministicId([
      'website-template-version',
      release.fileSha256,
    ]);
    const row = one(
      (
        await repository.registerInstalledTemplatePack(
          sql,
          command,
          templateId,
          versionId,
          pack.code,
          pack.displayName,
          pack.contract,
        )
      ).rows,
    );
    installed.push({
      code: pack.code,
      templateId: row.template_id,
      versionId: row.version_id,
      revision: row.revision,
      state: row.state,
      replayed: row.replayed,
    });
  }
  return {
    manifestSha256: approval.manifestSha256,
    sourceRevision: approval.sourceRevision,
    installed,
  };
}

export async function installTemplateReleaseDirectory(
  sql: Sql,
  command: LaunchCommand,
  directory: string,
  approval: TemplateReleaseApproval,
) {
  let plan: ReturnType<typeof validateTemplateRelease>;
  try {
    plan = validateTemplateRelease(directory, approval);
  } catch (error) {
    throw new ApiError(
      422,
      'invalid_precondition',
      error instanceof Error
        ? error.message
        : 'Template release validation failed',
    );
  }
  return installTemplateReleasePacks(
    sql,
    command,
    approval,
    plan.packs.map((pack) => ({
      code: pack.id,
      displayName: packDisplayName(
        pack.contract['pack'] as Record<string, unknown>,
        pack.id,
      ),
      contract: pack.contract,
    })),
  );
}
