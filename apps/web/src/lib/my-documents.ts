import type { createBecomunaClient, paths } from '@becomuna/sdk';
import { unwrap } from './api-error.js';
import {
  downloadVerifiedArtifact,
  type VerifiedArtifact,
} from './artifact-download.js';
import { openInNewTab } from './open-in-new-tab.js';
import { recordPath } from './record-routes.js';

export type DocumentsPage =
  paths['/api/v1/me/documents']['get']['responses'][200]['content']['application/json'];
export type MyDocument = DocumentsPage['items'][number];
export type DocumentGroup = MyDocument['group'];

export const documentGroupLabels: Record<DocumentGroup, string> = {
  mine: 'My documents',
  shared: 'Shared with me',
  classes: 'Class files',
  organization: 'Organization documents',
};
export const documentGroups = Object.keys(
  documentGroupLabels,
) as DocumentGroup[];

const sourceLabels: Record<MyDocument['source'], string> = {
  'application-document': 'Application',
  submission: 'Work you handed in',
  'official-record': 'Official record',
  'released-record': 'Copy released to you',
  credential: 'Certificate or badge',
  material: 'Purchased file',
  'assignment-file': 'Assignment',
  'assignment-attachment': 'Assignment file',
  'class-material': 'Class material',
  'class-curriculum': 'Class material',
  'student-work': 'Student work',
  'site-document': 'Site document',
  'uploaded-document': 'Uploaded document',
  'issued-credential': 'Certificate or badge',
  'course-plan-file': 'Course plan file',
};

/** What kind of record it comes from, such as "Assignment". */
export const documentSource = ({ source }: Pick<MyDocument, 'source'>) =>
  sourceLabels[source];

/** Where it comes from, such as "Assignment, Biology, for Ada Fixture". */
export const documentOrigin = (item: MyDocument) =>
  [
    sourceLabels[item.source],
    item.context,
    item.personName ? `for ${item.personName}` : null,
  ]
    .filter(Boolean)
    .join(', ');

const typeNames: Readonly<Record<string, string>> = {
  'application/pdf': 'PDF',
  'application/msword': 'Word document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'Word document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'Presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    'Spreadsheet',
  'text/csv': 'Spreadsheet',
};
const typeFamilies: Readonly<Record<string, string>> = {
  image: 'Image',
  audio: 'Audio',
  video: 'Video',
  text: 'Text',
};

const sizeLabel = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** What the file is, such as "PDF, 1.2 MB, version 2". */
export const documentFile = (item: MyDocument) =>
  [
    typeNames[item.contentType] ??
      typeFamilies[item.contentType.split('/')[0] ?? ''] ??
      'File',
    item.size === null ? null : sizeLabel(item.size),
    item.versions && item.versions > 1 ? `version ${item.versions}` : null,
  ]
    .filter(Boolean)
    .join(', ');

/** What decides which record pages the reader can open. */
export interface DocumentReader {
  personId: string;
  learner: boolean;
  family: boolean;
}

/**
 * The page of the record a file belongs to, or null when this reader has no
 * page for it. The page checks access again.
 */
export function documentRecordPath(
  item: MyDocument,
  reader: DocumentReader,
): string | null {
  const { recordId, documentId, personId, organizationId, classId } = item;
  const staff = item.group === 'organization';
  switch (item.source) {
    case 'application-document':
      if (staff)
        return recordPath({ kind: 'application', applicationId: recordId });
      return item.deploymentId
        ? recordPath({
            kind: 'own-application',
            deploymentId: item.deploymentId,
            personId: personId ?? reader.personId,
          })
        : null;
    case 'official-record':
      if (staff)
        return organizationId && personId
          ? recordPath({ kind: 'person', organizationId, personId })
          : null;
      if (personId)
        return reader.family
          ? recordPath({ kind: 'child-records', learnerId: personId })
          : null;
      return reader.learner ? recordPath({ kind: 'own-records' }) : null;
    // A released copy is all its recipient has; a learner has a list of them.
    case 'released-record':
      return reader.learner ? recordPath({ kind: 'own-records' }) : null;
    case 'credential':
      if (personId)
        return reader.family
          ? recordPath({
              kind: 'child-credential',
              credentialId: documentId,
              learnerId: personId,
            })
          : null;
      return reader.learner
        ? recordPath({ kind: 'credential', credentialId: documentId })
        : null;
    case 'material':
      return recordPath({ kind: 'purchased-files' });
    case 'submission':
    case 'assignment-file':
      return classId && reader.learner
        ? recordPath({ kind: 'assignment', classId, assignmentId: recordId })
        : null;
    case 'class-material':
      return classId && reader.learner
        ? recordPath({ kind: 'class-activity', classId, activityId: recordId })
        : null;
    case 'student-work':
    case 'assignment-attachment':
      return classId
        ? recordPath({
            kind: 'assignment',
            classId,
            assignmentId: recordId,
            as: 'teaching',
          })
        : null;
    case 'class-curriculum':
      return classId
        ? recordPath({
            kind: 'class',
            classId,
            view: { as: 'teaching', tab: 'curriculum' },
          })
        : null;
    // The launch it is a source of; otherwise the document is the record.
    case 'uploaded-document':
      return organizationId && item.operationId && item.siteId
        ? recordPath({
            kind: 'launch',
            organizationId,
            operationId: item.operationId,
            siteId: item.siteId,
            launchId: recordId,
          })
        : null;
    // The person holds it; its class or program is where it was issued.
    case 'issued-credential':
      return organizationId && personId
        ? recordPath({ kind: 'person', organizationId, personId })
        : null;
    // A plan is worked on where courses are imported; it has no page.
    case 'course-plan-file':
      return null;
    case 'site-document':
      return organizationId && item.siteId
        ? recordPath({
            kind: 'site-documents',
            organizationId,
            siteId: item.siteId,
          })
        : null;
  }
}

/**
 * Whether help with reading it can be asked for: a document its reader keeps
 * for the organization, never one filed on a person's record, in a kind of
 * file whose words can be read.
 */
export const documentCanBeRead = (item: MyDocument) =>
  item.source === 'uploaded-document' &&
  item.personId === null &&
  item.organizationId !== null &&
  (item.contentType === 'text/plain' ||
    item.contentType.endsWith('.wordprocessingml.document'));

/** Files made as they are asked for are saved; stored ones open in a tab. */
export const documentIsSaved = ({ source }: MyDocument) =>
  source === 'official-record' ||
  source === 'released-record' ||
  source === 'credential' ||
  source === 'issued-credential';

interface DocumentAccess {
  client: ReturnType<typeof createBecomunaClient>;
  headers: HeadersInit;
}

const needed = (id: string | null) => {
  if (!id) throw new Error('This document could not be opened.');
  return id;
};

/** One version of a document staff uploaded. Call it from the click. */
export const openUploadedDocument = (
  versionId: string,
  { client, headers }: DocumentAccess,
) =>
  openInNewTab(
    async () =>
      unwrap(
        await client.POST(
          '/api/v1/files/document-versions/{versionId}/download',
          { headers, params: { path: { versionId } } },
        ),
      ).url,
  );

/**
 * Opens a file through the download its own record already has, which checks
 * access again and keeps any record of the opening. Call it from the click.
 */
export async function openDocument(
  item: MyDocument,
  { client, headers }: DocumentAccess,
  stillCurrent: () => boolean,
): Promise<void> {
  const { documentId } = item;
  const save = async (artifact: Promise<VerifiedArtifact>) =>
    downloadVerifiedArtifact(await artifact, stillCurrent);
  const open = (link: () => Promise<{ url: string }>) =>
    openInNewTab(async () => (await link()).url);
  switch (item.source) {
    case 'official-record':
      return save(
        client
          .GET('/api/v1/academic-records/{issuanceId}/file', {
            headers,
            params: { path: { issuanceId: documentId } },
          })
          .then(unwrap),
      );
    case 'released-record':
      return save(
        client
          .POST('/api/v1/credential-releases/{releaseId}/file', {
            headers,
            params: { path: { releaseId: documentId } },
            body: {},
          })
          .then(unwrap),
      );
    case 'credential':
      return save(
        client
          .GET('/api/v1/issuers/{issuerId}/credentials/{issuanceId}/artifact', {
            headers,
            params: {
              path: {
                issuerId: needed(item.organizationId),
                issuanceId: documentId,
              },
              query: item.personId
                ? {
                    operationId: needed(item.operationId),
                    learnerId: item.personId,
                  }
                : {},
            },
          })
          .then(unwrap),
      );
    case 'issued-credential':
      return save(
        client
          .GET('/api/v1/credential-issuances/{issuanceId}/file', {
            headers,
            params: { path: { issuanceId: documentId } },
          })
          .then(unwrap),
      );
    case 'course-plan-file':
      return open(async () =>
        unwrap(
          await client.POST(
            '/api/v1/curriculum/plan-imports/{importId}/content/{assetKey}/download',
            {
              headers,
              params: {
                path: {
                  importId: item.recordId,
                  assetKey: needed(item.assetKey),
                },
              },
              body: { operationId: needed(item.operationId) },
            },
          ),
        ),
      );
    case 'application-document':
      return open(async () =>
        unwrap(
          await client.GET(
            '/api/v1/applications/{applicationId}/documents/{documentId}/file',
            {
              headers,
              params: { path: { applicationId: item.recordId, documentId } },
            },
          ),
        ),
      );
    case 'material':
      return open(async () =>
        unwrap(
          await client.POST('/api/v1/me/materials/{entitlementId}/download', {
            headers,
            params: { path: { entitlementId: documentId } },
          }),
        ),
      );
    case 'submission':
      return open(async () =>
        unwrap(
          await client.POST(
            '/api/v1/operations/{operationId}/files/uploads/{uploadId}/download',
            {
              headers,
              params: {
                path: {
                  operationId: needed(item.operationId),
                  uploadId: documentId,
                },
              },
            },
          ),
        ),
      );
    case 'assignment-file':
      return open(async () =>
        unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/assignments/{assignmentId}/files/{assetId}/download',
            {
              headers,
              params: {
                path: {
                  classId: needed(item.classId),
                  assignmentId: item.recordId,
                  assetId: documentId,
                },
              },
            },
          ),
        ),
      );
    case 'class-material':
      return open(async () =>
        unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/curriculum/activities/{activityId}/files/{assetId}/download',
            {
              headers,
              params: {
                path: {
                  classId: needed(item.classId),
                  activityId: item.recordId,
                  assetId: documentId,
                },
              },
            },
          ),
        ),
      );
    case 'student-work':
      return open(async () =>
        unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/submission-revisions/{revisionId}/files/{assetId}/download',
            {
              headers,
              params: {
                path: {
                  classId: needed(item.classId),
                  revisionId: needed(item.revisionId),
                  assetId: documentId,
                },
              },
            },
          ),
        ),
      );
    case 'assignment-attachment':
      return open(async () =>
        unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/staff-assignments/{assignmentId}/files/{assetId}/download',
            {
              headers,
              params: {
                path: {
                  classId: needed(item.classId),
                  assignmentId: item.recordId,
                  assetId: documentId,
                },
              },
            },
          ),
        ),
      );
    case 'class-curriculum':
      return open(async () =>
        unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/staff-curriculum/activities/{activityId}/files/{assetId}/download',
            {
              headers,
              params: {
                path: {
                  classId: needed(item.classId),
                  activityId: item.recordId,
                  assetId: documentId,
                },
              },
            },
          ),
        ),
      );
    case 'uploaded-document':
      return openUploadedDocument(documentId, { client, headers });
    case 'site-document':
      return open(async () =>
        unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents/{documentId}/file',
            {
              headers,
              params: {
                path: {
                  organizationId: needed(item.organizationId),
                  siteId: needed(item.siteId),
                  documentId,
                },
              },
            },
          ),
        ),
      );
  }
}
