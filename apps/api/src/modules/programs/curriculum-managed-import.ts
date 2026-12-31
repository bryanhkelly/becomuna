import { previewCurriculumContentBatch } from './curriculum-import-preview.js';
import {
  CurriculumPlanProblems,
  reviewCurriculumPlan,
} from './curriculum-plan.js';
import { compileCurriculumScaffold } from './curriculum-scaffold.js';

// Dependency contract: assembled by the application, never a private
// cross-module import or a request-supplied implementation.
export interface CurriculumManifestReader {
  readCurriculumManifest(
    credential: string,
    operationId: string,
    uploadId: string,
  ): Promise<{
    assetId: string;
    organizationId: string;
    sourceDigest: string;
    data: unknown;
  }>;
}

/** Prepare a native draft from Files, not from a caller's compiled JSON. */
export async function prepareManagedCurriculumScaffold(
  files: CurriculumManifestReader,
  credential: string,
  operationId: string,
  uploadId: string,
) {
  const source = await files.readCurriculumManifest(
    credential,
    operationId,
    uploadId,
  );
  const { plan, problems } = reviewCurriculumPlan(source.data);
  if (!plan || problems.length) throw new CurriculumPlanProblems(problems);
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
  files: CurriculumManifestReader,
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

export interface CurriculumContentVerifier extends CurriculumManifestReader {
  verifyCurriculumContent(
    credential: string,
    operationId: string,
    expected: {
      assetId: string;
      organizationId: string;
      digest: string;
      maximumBytes: number;
    },
  ): Promise<{
    assetId: string;
    organizationId: string;
    digest: string;
    byteSize: number;
    contentType: string;
  }>;
}

const initialContentTypes: Readonly<Record<string, readonly string[]>> = {
  reading: ['application/pdf', 'text/plain', 'text/html'],
  guide: ['application/pdf', 'text/plain', 'text/html'],
  transcript: ['application/pdf', 'text/plain', 'text/html'],
  assessment: ['application/pdf', 'text/plain', 'text/html'],
  captions: ['text/vtt', 'text/plain'],
  presentation: [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
  image: ['image/png', 'image/jpeg', 'image/webp'],
  video: ['video/mp4', 'video/webm'],
  audio: ['audio/mpeg', 'audio/mp4', 'audio/webm'],
  activity: [
    'application/pdf',
    'text/plain',
    'text/html',
    'image/png',
    'image/jpeg',
  ],
  other: [
    'application/pdf',
    'text/plain',
    'text/html',
    'image/png',
    'image/jpeg',
  ],
};

/**
 * Bounded internal preflight for the initial native fulfillment slice.
 * No rights or transaction authority: the scoped command must recheck them.
 */
export async function verifyManagedCurriculumBatch(
  files: CurriculumContentVerifier,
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
  if (preview.batch.assets.length > 20) {
    throw new Error('Split content into verification batches of at most 20');
  }
  if (
    preview.batch.assets.some(
      (item) => !Object.hasOwn(initialContentTypes, item.kind),
    )
  ) {
    throw new Error('Content kind not supported');
  }
  const maximumBatchBytes = 200 * 1024 * 1024;
  let verifiedBytes = 0;
  const verified = [];
  for (const item of preview.batch.assets) {
    const maximumBytes = Math.min(
      100 * 1024 * 1024,
      maximumBatchBytes - verifiedBytes,
    );
    if (maximumBytes < 1) {
      throw new Error('Content verification byte budget exhausted');
    }
    const result = await files.verifyCurriculumContent(
      credential,
      operationId,
      {
        assetId: item.assetId,
        organizationId: source.organizationId,
        digest: item.digest,
        maximumBytes,
      },
    );
    if (
      result.assetId !== item.assetId ||
      result.organizationId !== source.organizationId ||
      result.digest !== item.digest ||
      !Number.isSafeInteger(result.byteSize) ||
      result.byteSize < 1 ||
      result.byteSize > maximumBytes ||
      !initialContentTypes[item.kind]!.includes(result.contentType)
    ) {
      throw new Error('Verified content does not match the batch');
    }
    verifiedBytes += result.byteSize;
    verified.push({ assetKey: item.assetKey, ...result });
  }
  return {
    sourceAssetId: source.assetId,
    sourceDigest: source.sourceDigest,
    organizationId: source.organizationId,
    batch: preview.batch,
    batchDigest: preview.batchDigest,
    verified,
    verifiedBytes,
    bytesVerified: true as const,
    rightsVerified: false as const,
    persisted: false as const,
    publicationAuthorized: false as const,
  };
}
