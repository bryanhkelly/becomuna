import { previewCurriculumContentBatch } from './curriculum-import-preview.js';
import { validateCurriculumPlan } from './curriculum-plan.js';
import { compileCurriculumScaffold } from './curriculum-scaffold.js';
import type { createFileUploadService } from '../files/service.js';

type ManifestReader = Pick<
  ReturnType<typeof createFileUploadService>,
  'readCurriculumManifest'
>;

/** Prepare a native draft from Files, not from a caller's compiled JSON. */
export async function prepareManagedCurriculumScaffold(
  files: ManifestReader,
  credential: string,
  operationId: string,
  uploadId: string,
) {
  const source = await files.readCurriculumManifest(
    credential,
    operationId,
    uploadId,
  );
  const plan = validateCurriculumPlan(source.data);
  const compiled = compileCurriculumScaffold(plan, source.organizationId);
  return {
    sourceAssetId: source.assetId,
    sourceDigest: source.sourceDigest,
    plan,
    compiled,
  };
}

/** Prepare content metadata against the authoritative imported plan. */
export async function prepareManagedCurriculumBatch(
  files: ManifestReader,
  credential: string,
  operationId: string,
  uploadId: string,
  importedPlan: unknown,
) {
  const source = await files.readCurriculumManifest(
    credential,
    operationId,
    uploadId,
  );
  const preview = previewCurriculumContentBatch(source.data, importedPlan);
  return {
    sourceAssetId: source.assetId,
    sourceDigest: source.sourceDigest,
    preview,
  };
}
