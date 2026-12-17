import type {
  TemplateReleaseApproval,
  TemplateReleasePayloadPack,
} from '../../../../../packages/website-renderer/release.mjs';
import { validateSiteReleasePayload } from '../../../../../packages/website-renderer/site-release.mjs';
import type { OrganizationCommand } from '../../foundation/context.js';
import type { Sql } from '../../foundation/database.js';
import {
  ApiError,
  requireMutationResult as one,
} from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './repository.js';

export type { TemplateReleaseApproval, TemplateReleasePayloadPack };

/**
 * Registers packs of the trusted composition release through the 0107
 * registry command. Every pack must be byte-identical to the contract built
 * from the deployed, digest-verified renderer bundle; a caller-supplied
 * manifest digest is never a source of trust. Template and version ids are
 * derived from the pack code and file digest so a repeated install replays.
 */
export async function installTemplateReleasePacks(
  sql: Sql,
  command: OrganizationCommand,
  approval: TemplateReleaseApproval,
  packs: ReadonlyArray<TemplateReleasePayloadPack>,
) {
  try {
    validateSiteReleasePayload(approval, packs);
  } catch (error) {
    throw new ApiError(
      422,
      'invalid_precondition',
      error instanceof Error ? error.message : 'Invalid template release.',
    );
  }
  const installed = [];
  for (const pack of packs) {
    const release = pack.contract['release'] as { fileSha256: string };
    const row = one(
      (
        await repository.registerInstalledTemplatePack(sql, command, {
          templateId: deterministicId(['website-template', pack.code]),
          versionId: deterministicId([
            'website-template-version',
            release.fileSha256,
          ]),
          code: pack.code,
          displayName: pack.displayName,
          contract: pack.contract,
        })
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
