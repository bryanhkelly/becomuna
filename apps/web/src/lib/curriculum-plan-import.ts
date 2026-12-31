import type { paths } from '@becomuna/sdk';
import type { createApi } from './api.js';
import { ApiRequestError, unwrap } from './api-error.js';
import {
  fileSha256,
  uploadDocument,
  type UploadTarget,
} from './document-upload.js';

type Client = ReturnType<typeof createApi>;
type OrganizationHeaders = { 'x-becomuna-organization'?: string };

export type CurriculumPlanImport =
  paths['/api/v1/curriculum/plan-imports/{importId}']['get']['responses'][200]['content']['application/json'];
export type PlannedContent = CurriculumPlanImport['content'][number];

/** The API's limits for one content batch. */
export const contentBatchMaximumFiles = 20;
export const contentBatchMaximumBytes = 200 * 1024 * 1024;
export const contentFileMaximumBytes = 100 * 1024 * 1024;

const contentTypes: Readonly<Record<string, readonly string[]>> = {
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

const contentDescriptions: Readonly<Record<string, string>> = {
  video: 'An MP4 or WebM video up to 100 MB.',
  audio: 'An MP3, MP4 or WebM audio file up to 100 MB.',
  image: 'A PNG, JPEG or WebP image up to 100 MB.',
  presentation: 'A PDF or PowerPoint presentation up to 100 MB.',
  captions: 'A WebVTT or plain text caption file up to 100 MB.',
};

/** The file description shown beside a planned item's upload. */
export function contentFileDescription(kind: string) {
  return contentDescriptions[kind] ?? 'A PDF, text or HTML file up to 100 MB.';
}

/** The file types a planned item takes, as a file input's accept list. */
export function contentAccept(kind: string) {
  return (contentTypes[kind] ?? []).join(',');
}

export const contentStates = {
  planned: { label: 'Planned', tone: 'neutral' },
  loaded: { label: 'Loaded', tone: 'success' },
  rights_lapsed: { label: 'Rights not current', tone: 'attention' },
  placement_missing: { label: 'Missing from a lesson', tone: 'attention' },
} as const;

/** An import can be taken back until one of its courses leaves draft. */
export function canDiscard(plan: CurriculumPlanImport) {
  return plan.courses.every((course) => course.state === 'draft');
}

export type ImportedCourse = CurriculumPlanImport['courses'][number];
type Blocker = ImportedCourse['release']['blockers'][number];

/** What must change before a course can be approved, in the author's words. */
export function blockerText({ reason, title }: Blocker) {
  const item = title ?? 'A planned item';
  switch (reason) {
    case 'not_loaded':
      return `${item} is required and not loaded.`;
    case 'cannot_be_loaded':
      return `${item} is required, but it cannot be loaded here yet. Make it optional in the plan, or place it in an activity that can hold that kind of file.`;
    case 'rights_lapsed':
      return `The rights to ${title ?? 'a planned item'} are no longer current.`;
    case 'not_placed':
      return `${item} is missing from a lesson.`;
    case 'plan_rights_lapsed':
      return 'The rights to the plan itself are no longer current.';
    case 'no_delivery_plan':
      return 'The plan does not say how this course is delivered.';
  }
}

/** Where a course stands between import and publication. */
export function releaseStatus({ state, release }: ImportedCourse) {
  if (state === 'published') {
    return { label: 'Published', tone: 'success' } as const;
  }
  if (state === 'retired') {
    return { label: 'Withdrawn', tone: 'neutral' } as const;
  }
  if (!release.ready) {
    return { label: 'Not ready', tone: 'attention' } as const;
  }
  switch (release.review) {
    case 'approved':
      return { label: 'Approved', tone: 'success' } as const;
    case 'rejected':
      return { label: 'Rejected', tone: 'attention' } as const;
    case 'outdated':
      return { label: 'Changed since review', tone: 'attention' } as const;
    case 'none':
      return { label: 'Ready to review', tone: 'neutral' } as const;
  }
}

/** Why the chosen files cannot be loaded together, or null when they can. */
export function contentSelectionProblem(
  selection: readonly { item: PlannedContent; file: File }[],
): string | null {
  if (selection.length === 0) return 'Choose at least one file.';
  if (selection.length > contentBatchMaximumFiles) {
    return `Load at most ${contentBatchMaximumFiles} files at a time.`;
  }
  for (const { item, file } of selection) {
    if (!contentTypes[item.kind]?.includes(file.type)) {
      return `${item.title} needs ${contentFileDescription(item.kind).replace(' up to 100 MB.', '')}.`;
    }
    if (file.size < 1 || file.size > contentFileMaximumBytes) {
      return `The file for ${item.title} must have content and be at most 100 MB.`;
    }
  }
  const total = selection.reduce((sum, { file }) => sum + file.size, 0);
  return total > contentBatchMaximumBytes
    ? 'The files are over 200 MB together. Load fewer at a time.'
    : null;
}

/**
 * Record that the organization may use a file for instruction. The import
 * receipt pins the grant, so a retry must name the same one: the key follows
 * the file, not the attempt.
 */
async function grantRights(
  client: Client,
  headers: OrganizationHeaders,
  operationId: string,
  assetId: string,
) {
  const granted = unwrap(
    await client.POST('/api/v1/curriculum/rights', {
      headers,
      body: {
        operationId,
        assetId,
        idempotencyKey: `curriculum-rights-${assetId}`,
      },
    }),
  );
  return granted.grantId;
}

/** Confirm the rights to an uploaded plan and create its private drafts. */
export async function importCurriculumPlan(
  client: Client,
  headers: OrganizationHeaders,
  input: { operationId: string; assetId: string },
) {
  const { operationId, assetId } = input;
  const rightsGrantId = await grantRights(
    client,
    headers,
    operationId,
    assetId,
  );
  try {
    return unwrap(
      await client.POST('/api/v1/curriculum/plan-imports', {
        headers,
        body: { operationId, uploadId: assetId, rightsGrantId },
      }),
    );
  } catch (error) {
    if (
      error instanceof ApiRequestError &&
      ['conflict', 'conflict_revision'].includes(error.body?.code ?? '')
    ) {
      throw new Error(
        'A plan with this package key is already imported. To correct it, open it below and discard it, then create the drafts again. Or give the new plan its own package key.',
      );
    }
    throw error;
  }
}

/**
 * Upload the chosen files, confirm their rights, then load them together. The
 * batch id makes each step resumable: a retry reuses uploads that finished.
 */
export async function loadCurriculumContent(
  client: Client,
  headers: OrganizationHeaders,
  input: {
    operationId: string;
    plan: CurriculumPlanImport;
    selection: readonly { item: PlannedContent; file: File }[];
    batchId: string;
    transfer: (target: UploadTarget, file: Blob) => Promise<void>;
    onStep?: (message: string) => void;
  },
) {
  const { operationId, plan, selection, batchId, transfer, onStep } = input;
  const problem = contentSelectionProblem(selection);
  if (problem) throw new Error(problem);
  const upload = async (file: File, name: string) => {
    const uploaded = await uploadDocument(client, headers, {
      operationId,
      file,
      idempotencyKey: `curriculum-content-${batchId}-${name}`,
      purpose: {},
      scans: true,
      transfer,
    });
    if (!uploaded.assetId) throw new Error('The file was not activated.');
    return {
      assetId: uploaded.assetId,
      rightsGrantId: await grantRights(
        client,
        headers,
        operationId,
        uploaded.assetId,
      ),
    };
  };
  const assets = [];
  for (const [index, { item, file }] of selection.entries()) {
    onStep?.(
      `Uploading and checking ${item.title} (${index + 1} of ${selection.length}).`,
    );
    assets.push({
      assetKey: item.assetKey,
      kind: item.kind,
      digest: await fileSha256(file),
      ...(await upload(file, String(index))),
    });
  }
  onStep?.('Linking the files to their lessons.');
  const manifest = await upload(
    new File(
      [
        JSON.stringify({
          schemaVersion: 'curriculum-content-batch/v1',
          packageKey: plan.packageKey,
          planRevision: plan.revision,
          planDigest: plan.planDigest,
          batchKey: `batch-${batchId}`,
          assets,
        }),
      ],
      'content-batch.json',
      { type: 'application/json' },
    ),
    'list',
  );
  return unwrap(
    await client.POST(
      '/api/v1/curriculum/plan-imports/{importId}/content-batches',
      {
        headers,
        params: { path: { importId: plan.importId } },
        body: {
          operationId,
          uploadId: manifest.assetId,
          rightsGrantId: manifest.rightsGrantId,
        },
      },
    ),
  );
}
