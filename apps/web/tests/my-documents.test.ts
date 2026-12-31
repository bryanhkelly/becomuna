import assert from 'node:assert/strict';
import test from 'node:test';
import { createBecomunaClient } from '@becomuna/sdk';
import {
  documentFile,
  documentIsSaved,
  documentOrigin,
  documentRecordPath,
  openDocument,
  type MyDocument,
} from '../src/lib/my-documents.js';

const item = (
  source: MyDocument['source'],
  change: Partial<MyDocument> = {},
): MyDocument => ({
  key: `${source}:d`,
  group: 'mine',
  source,
  title: 'Transcript',
  fileName: null,
  context: null,
  contentType: 'application/pdf',
  size: null,
  updatedAt: '2026-12-30T12:00:00.000Z',
  versions: null,
  documentId: 'd',
  recordId: 'r',
  personId: null,
  personName: null,
  organizationId: 'o',
  operationId: 'p',
  deploymentId: 'dep',
  classId: 'c',
  siteId: 's',
  revisionId: 'v',
  assetKey: 'k',
  ...change,
});
const everyone = { personId: 'me', learner: true, family: true };
const nobody = { personId: 'me', learner: false, family: false };

void test('a document says what it is and where it comes from', () => {
  assert.equal(documentFile(item('official-record')), 'PDF');
  assert.equal(
    documentFile(item('submission', { size: 1_250_000, versions: 2 })),
    'PDF, 1.2 MB, version 2',
  );
  assert.equal(
    documentFile(item('material', { contentType: 'image/png', size: 200 })),
    'Image, 200 bytes',
  );
  assert.equal(
    documentFile(item('material', { contentType: 'application/x-odd' })),
    'File',
  );
  assert.equal(
    documentOrigin(
      item('student-work', { context: 'Biology', personName: 'Ada Fixture' }),
    ),
    'Student work, Biology, for Ada Fixture',
  );
});

void test('each document opens the record it belongs to', () => {
  const staff = { group: 'organization', personId: 'kid' } as const;
  const child = { group: 'shared', personId: 'kid' } as const;
  const expected: [MyDocument, string][] = [
    [item('application-document'), '/discover/dep?personId=me'],
    [item('application-document', child), '/discover/dep?personId=kid'],
    [item('application-document', staff), '/enrollments?application=r'],
    [item('official-record'), '/learning/records'],
    [
      item('official-record', child),
      '/family?learnerId=kid&section=transcripts',
    ],
    [item('official-record', staff), '/organizations/o/people/kid'],
    [item('released-record', child), '/learning/records'],
    [item('credential'), '/learning/credentials?credential=d'],
    [
      item('credential', child),
      '/family?learnerId=kid&section=credentials&credential=d',
    ],
    [item('material'), '/me/settings/purchases'],
    [item('submission'), '/learning/classes/c?view=assignments&assignment=r'],
    [
      item('assignment-file'),
      '/learning/classes/c?view=assignments&assignment=r',
    ],
    [item('class-material'), '/learning/classes/c?view=curriculum&activity=r'],
    [item('student-work'), '/teaching/classes/c?view=assignments&assignment=r'],
    [
      item('assignment-attachment'),
      '/teaching/classes/c?view=assignments&assignment=r',
    ],
    [item('class-curriculum'), '/teaching/classes/c?view=curriculum'],
    [
      item('uploaded-document', staff),
      '/organizations/o/operations/p/sites/s/launches/r',
    ],
    [item('issued-credential', staff), '/organizations/o/people/kid'],
    [
      item('site-document', staff),
      '/organizations/o/sites/s/settings/documents',
    ],
  ];
  for (const [document, path] of expected)
    assert.equal(documentRecordPath(document, everyone), path, document.source);
});

void test('a reader without the page of a record gets no link to it', () => {
  for (const source of [
    'official-record',
    'released-record',
    'credential',
    'submission',
    'assignment-file',
    'class-material',
  ] as const) {
    assert.equal(documentRecordPath(item(source), nobody), null, source);
    // Kept by itself, not for a launch.
    assert.equal(
      documentRecordPath(item('uploaded-document', { siteId: null }), everyone),
      null,
    );
    if (source === 'official-record' || source === 'credential')
      assert.equal(
        documentRecordPath(item(source, { personId: 'kid' }), {
          ...nobody,
          learner: true,
        }),
        null,
        source,
      );
  }
});

void test('every file opens through the download of its own record', async () => {
  const expected: Record<MyDocument['source'], string> = {
    'application-document': 'GET /api/v1/applications/r/documents/d/file',
    submission: 'POST /api/v1/operations/p/files/uploads/d/download',
    'official-record': 'GET /api/v1/academic-records/d/file',
    'released-record': 'POST /api/v1/credential-releases/d/file',
    credential:
      'GET /api/v1/issuers/o/credentials/d/artifact?operationId=p&learnerId=kid',
    material: 'POST /api/v1/me/materials/d/download',
    'assignment-file': 'POST /api/v1/classes/c/assignments/r/files/d/download',
    'class-material':
      'POST /api/v1/classes/c/curriculum/activities/r/files/d/download',
    'student-work':
      'POST /api/v1/classes/c/submission-revisions/v/files/d/download',
    'assignment-attachment':
      'POST /api/v1/classes/c/staff-assignments/r/files/d/download',
    'class-curriculum':
      'POST /api/v1/classes/c/staff-curriculum/activities/r/files/d/download',
    'issued-credential': 'GET /api/v1/credential-issuances/d/file',
    'course-plan-file':
      'POST /api/v1/curriculum/plan-imports/r/content/k/download',
    'uploaded-document': 'POST /api/v1/files/document-versions/d/download',
    'site-document':
      'GET /api/v1/organizations/o/sites/s/compliance-documents/d/file',
  };
  const calls: string[] = [];
  const client = createBecomunaClient({
    baseUrl: 'https://api.example',
    fetch: (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      calls.push(`${request.method} ${url.pathname}${url.search}`);
      return Promise.resolve(
        Response.json({
          url: 'https://files.example/d',
          contentBase64: '',
          contentType: 'application/pdf',
          filename: 'd.pdf',
          // The checksum of no bytes.
          sha256:
            'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        }),
      );
    },
  });
  const opened: string[] = [];
  Object.assign(globalThis, {
    window: {
      open: () => null,
      location: { assign: (url: string) => opened.push(url) },
    },
  });
  try {
    for (const source of Object.keys(expected) as MyDocument['source'][]) {
      const before = opened.length;
      // The page has moved on, so nothing is saved.
      await openDocument(
        item(source, { personId: source === 'credential' ? 'kid' : null }),
        { client, headers: {} },
        () => false,
      );
      assert.equal(calls.at(-1), expected[source]);
      assert.equal(
        opened.length - before,
        documentIsSaved(item(source)) ? 0 : 1,
        source,
      );
    }
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
  }
});
