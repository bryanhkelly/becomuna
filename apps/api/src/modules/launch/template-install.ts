import type {
  TemplateReleaseApproval,
  TemplateReleasePayloadPack,
} from '../../../../../packages/website-renderer/release.mjs';
import {
  canonicalJson,
  sha256,
} from '../../../../../packages/website-renderer/identity.mjs';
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
 * derived from the pack code, and from the pack file digest together with the
 * renderer and release identity (0108), so a repeated install replays while a
 * renderer upgrade installs a new revision. A template that already exists
 * keeps its id: the designs seeded by 0176 derive theirs differently, and the
 * registry refuses a second identity for the same code.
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
  const existing = new Map(
    (await repository.listWebsiteTemplates(sql)).rows.map((row) => [
      row.code,
      row.id,
    ]),
  );
  const installed = [];
  for (const pack of packs) {
    const release = pack.contract['release'] as { fileSha256: string };
    const identity = sha256(
      canonicalJson({
        renderer: pack.contract['renderer'],
        release: pack.contract['release'],
      }),
    );
    const row = one(
      (
        await repository.registerInstalledTemplatePack(sql, command, {
          templateId:
            existing.get(pack.code) ??
            deterministicId(['website-template', pack.code]),
          versionId: deterministicId([
            'website-template-version',
            release.fileSha256,
            identity,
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
