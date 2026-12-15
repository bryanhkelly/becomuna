import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateTemplateRelease } from '../../../../../packages/website-renderer/release.mjs';

const RELEASE_ROOT = fileURLToPath(
  new URL(
    '../../../../../packages/website-renderer/releases/candidate-portfolio-v0.1.0',
    import.meta.url,
  ),
);

const APPROVAL_PATH = fileURLToPath(
  new URL(
    '../../../../../packages/website-renderer/releases/candidate-portfolio-v0.1.0.approval.json',
    import.meta.url,
  ),
);

type ReleaseApproval = {
  manifestSha256: string;
  sourceRevision: string;
};

/** Committed operator-approved release directory (validate-release.mjs contract). */
export function pinnedTemplateReleaseDirectory(): string {
  return RELEASE_ROOT;
}

export function pinnedTemplateReleaseApproval(): ReleaseApproval {
  const record = JSON.parse(readFileSync(APPROVAL_PATH, 'utf8')) as {
    manifestSha256: string;
    sourceRevision: string;
    note?: string;
  };
  return {
    manifestSha256: record.manifestSha256,
    sourceRevision: record.sourceRevision,
  };
}

/** Platform install body: membership-validated packs from the pinned directory. */
export function pinnedTemplateReleaseInstallBody() {
  const approval = pinnedTemplateReleaseApproval();
  const plan = validateTemplateRelease(RELEASE_ROOT, approval);
  return {
    manifestSha256: approval.manifestSha256,
    sourceRevision: approval.sourceRevision,
    packs: plan.packs.map((pack) => {
      const packRecord = pack.contract.pack as { name?: string } | undefined;
      const displayName =
        packRecord &&
        typeof packRecord === 'object' &&
        typeof packRecord.name === 'string' &&
        packRecord.name.trim()
          ? packRecord.name.trim()
          : pack.id;
      return {
        code: pack.id,
        displayName,
        contract: pack.contract,
      };
    }),
  };
}