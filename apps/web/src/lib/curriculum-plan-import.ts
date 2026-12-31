import type { paths } from '@becomuna/sdk';
import type { createApi } from './api.js';
import { ApiRequestError, unwrap } from './api-error.js';
import {
  contentBatches,
  contentBatchMaximumBytes,
  contentBatchMaximumFiles,
  contentFileMaximumBytes,
  contentTypes,
  type CurriculumPackage,
} from './curriculum-package.js';
import {
  fileSha256,
  uploadDocument,
  type UploadTarget,
} from './document-upload.js';

type Client = ReturnType<typeof createApi>;
type OrganizationHeaders = { 'x-becomuna-organization'?: string };

export type CurriculumPlanImport =
  paths['/api/v1/curriculum/plan-imports/{importId}']['get']['responses'][200]['content']['application/json'];
export type CurriculumPlanCheck =
  paths['/api/v1/curriculum/plan-checks']['post']['responses'][200]['content']['application/json'];
export type PlannedContent = CurriculumPlanImport['content'][number];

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

export const deliveryModes: Record<string, string> = {
  onsite: 'On site',
  online_live: 'Live online',
  self_paced: 'Self-paced',
  blended: 'Blended',
  facilitated: 'Facilitated',
};

/** An import can be taken back until one of its courses leaves draft. */
export function canDiscard(plan: CurriculumPlanImport) {
  return plan.courses.every((course) => course.state === 'draft');
}

export type ImportedCourse = CurriculumPlanImport['courses'][number];

/** The import a draft version came from, looking at the newest import first.
 * A version written by hand has none. */
export async function importedCourseOf(
  client: Client,
  headers: OrganizationHeaders,
  {
    operationId,
    courseVersionId,
    signal,
  }: { operationId: string; courseVersionId: string; signal?: AbortSignal },
): Promise<{ importId: string; course: ImportedCourse } | null> {
  const options = { headers, ...(signal ? { signal } : {}) };
  const { items } = unwrap(
    await client.GET('/api/v1/curriculum/plan-imports', {
      ...options,
      params: { query: { operationId } },
    }),
  );
  for (const { importId } of items) {
    const { courses } = unwrap(
      await client.GET('/api/v1/curriculum/plan-imports/{importId}', {
        ...options,
        params: { path: { importId }, query: { operationId } },
      }),
    );
    const course = courses.find(
      (item) => item.courseVersionId === courseVersionId,
    );
    if (course) return { importId, course };
  }
  return null;
}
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
      return { label: 'Declined', tone: 'danger' } as const;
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
  input: {
    operationId: string;
    assetId: string;
    /** Planned files that come with this plan, not from the revision before. */
    replacedAssetKeys?: readonly string[];
  },
) {
  const { operationId, assetId, replacedAssetKeys } = input;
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
        body: {
          operationId,
          uploadId: assetId,
          rightsGrantId,
          ...(replacedAssetKeys?.length
            ? { replacedAssetKeys: [...replacedAssetKeys] }
            : {}),
        },
      }),
    );
  } catch (error) {
    if (
      error instanceof ApiRequestError &&
      ['conflict', 'conflict_revision'].includes(error.body?.code ?? '')
    ) {
      throw new Error(
        'Someone imported this plan, or another revision of it, after it was checked. Choose the file again to see what to do.',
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

/** Everything that would stop this plan from being imported, before it is. */
export async function checkCurriculumPlan(
  client: Client,
  headers: OrganizationHeaders,
  input: { operationId: string; plan: Record<string, unknown> },
) {
  return unwrap(
    await client.POST('/api/v1/curriculum/plan-checks', {
      headers,
      body: input,
    }),
  );
}

/**
 * Import a checked package: its plan, unless that is already imported, then
 * every file it brings that is still to be loaded, a batch at a time. A retry
 * with the same attempt continues where the last one stopped.
 */
export async function importCurriculumPackage(
  client: Client,
  headers: OrganizationHeaders,
  input: {
    operationId: string;
    source: CurriculumPackage;
    /** The import to continue, when this exact plan is already imported. */
    importId: string | null;
    attemptId: string;
    transfer: (target: UploadTarget, file: Blob) => Promise<void>;
    onStep?: (message: string) => void;
    onImported?: (importId: string) => void;
  },
) {
  const { operationId, source, attemptId, transfer, onStep } = input;
  let importId = input.importId;
  if (!importId) {
    onStep?.('Uploading and checking the plan.');
    const uploaded = await uploadDocument(client, headers, {
      operationId,
      file: source.planFile,
      idempotencyKey: `curriculum-package-${attemptId}`,
      purpose: {},
      scans: true,
      transfer,
    });
    if (!uploaded.assetId) throw new Error('The plan was not activated.');
    onStep?.('Creating the course drafts.');
    ({ importId } = await importCurriculumPlan(client, headers, {
      operationId,
      assetId: uploaded.assetId,
      replacedAssetKeys: source.files.map((file) => file.assetKey),
    }));
  }
  input.onImported?.(importId);
  if (source.files.length === 0) return { importId, loaded: 0, skipped: 0 };
  const plan = unwrap(
    await client.GET('/api/v1/curriculum/plan-imports/{importId}', {
      headers,
      params: { path: { importId }, query: { operationId } },
    }),
  );
  const items = new Map(plan.content.map((item) => [item.assetKey, item]));
  const waiting = source.files.flatMap((file, index) => {
    const item = items.get(file.assetKey);
    return item?.loadable ? [{ file, index, item, size: file.size }] : [];
  });
  const batches = contentBatches(waiting);
  for (const [number, batch] of batches.entries()) {
    const selection = [];
    for (const { file, item } of batch) {
      selection.push({ item, file: await file.read() });
    }
    await loadCurriculumContent(client, headers, {
      operationId,
      plan,
      selection,
      // The file it starts with names a batch, so a retry repeats it exactly.
      batchId: `${attemptId}-${batch[0]!.index}`,
      transfer,
      onStep: (message) =>
        onStep?.(
          batches.length > 1
            ? `Batch ${number + 1} of ${batches.length}. ${message}`
            : message,
        ),
    });
  }
  return {
    importId,
    loaded: waiting.length,
    skipped: source.files.length - waiting.length,
  };
}
