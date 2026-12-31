import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import type { ReactNode } from 'react';
import { installTestDom } from './dom.js';

const dom = installTestDom();
// jsdom does not implement modal dialogs; Brentwood opens them natively.
const dialogPrototype = dom.window.HTMLDialogElement.prototype;
dialogPrototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
dialogPrototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute('open');
};
for (const name of ['sessionStorage', 'localStorage'] as const)
  Object.defineProperty(globalThis, name, {
    value: dom.window[name],
    configurable: true,
  });
// Vite supplies the API address at build time; tests run without Vite.
registerHooks({
  load: (url, context, next) =>
    /\/src\/lib\/config\.ts(?:\?|$)/.test(url)
      ? {
          format: 'module',
          shortCircuit: true,
          source:
            "export const webConfiguration = { apiBaseUrl: 'https://api.example' };",
        }
      : next(url, context),
});
const { cleanup, fireEvent, render, waitFor } =
  await import('@testing-library/react');
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { clearQueryCache } = await import('../src/lib/query.js');
const { DocumentUploadAction, documentField } =
  await import('../src/components/document-choice.js');
const { OperationForm } = await import('../src/components/operation-form.js');
const { AssignmentFilesEditor } =
  await import('../src/components/assignment-files-editor.js');
const { AssignmentsPanel } =
  await import('../src/components/class-assignments-panel.js');
const { WebsiteQuestionForm } =
  await import('../src/components/website-question-form.js');
const { fileLabel } = await import('../src/lib/file-label.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  clearQueryCache();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const id = (digit: number) =>
  `${String(digit).repeat(8)}-0000-4000-8000-000000000000`;
const [PERSON, ORGANIZATION, PROGRAM, CLASS, ASSIGNMENT, REVISION] = [
  id(1),
  id(2),
  id(3),
  id(4),
  id(5),
  id(6),
] as const;
const [UPLOAD, DOCUMENT, VERSION, COLLEAGUE_FILE, SITE, WEBSITE] = [
  id(7),
  id(8),
  id(9),
  'aaaaaaaa-0000-4000-8000-000000000000',
  'bbbbbbbb-0000-4000-8000-000000000000',
  'cccccccc-0000-4000-8000-000000000000',
] as const;

type Handler = (body: Record<string, unknown>) => Response;
const problem = (status: number, code: string) =>
  Response.json(
    { code, message: 'Not available.', correlationId: 'ref' },
    { status },
  );

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

/** Shows a screen signed in with these permissions, answering these requests. */
function open(
  screen: ReactNode,
  handlers: Record<string, Handler>,
  capabilities: string[] = [],
) {
  const calls: { key: string; body: Record<string, unknown> }[] = [];
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.hostname === 'storage.example') {
      calls.push({ key: 'STORED', body: {} });
      return new Response(null, { status: 200 });
    }
    const key = `${request.method} ${url.pathname.replace('/api/v1', '')}`;
    if (key.endsWith('/auth/sessions/current'))
      return Response.json({
        credential: 'token',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        actor: { personId: PERSON },
        context: {
          grantId: 'grant',
          grantKind: 'self',
          representedPersonId: PERSON,
        },
        workspace: {
          state: 'resolved',
          organizationId: ORGANIZATION,
          operationIds: [PROGRAM],
          capabilities,
        },
      });
    const body = request.body
      ? ((await request.json()) as Record<string, unknown>)
      : {};
    calls.push({ key, body });
    return (
      handlers[key]?.(body) ?? Response.json({ items: [], nextCursor: null })
    );
  };
  const view = render(
    <MemoryRouter>
      <ApiContextProvider>
        <SessionProvider>
          <SignedIn>{screen}</SignedIn>
        </SessionProvider>
      </ApiContextProvider>
    </MemoryRouter>,
  );
  const sent = (key: string) => calls.filter((call) => call.key === key);
  return { view, calls, sent };
}

const uploads = {
  'POST /files/uploads/batch': () =>
    Response.json({
      items: [
        {
          uploadId: UPLOAD,
          state: 'pending',
          upload: { url: 'https://storage.example/object', headers: {} },
        },
      ],
    }),
  [`POST /operations/${PROGRAM}/files/uploads/${UPLOAD}/complete`]: () =>
    Response.json({ uploadId: UPLOAD, state: 'verified' }),
  [`POST /operations/${PROGRAM}/files/uploads/${UPLOAD}/activate`]: () =>
    Response.json({ uploadId: UPLOAD, state: 'verified', assetId: UPLOAD }),
} satisfies Record<string, Handler>;
const pdf = () =>
  new File(['%PDF letter'], 'letter.pdf', { type: 'application/pdf' });
const versions = `POST /operations/${PROGRAM}/files/documents/versions`;

function DocumentForm({ onSent }: { onSent: (values: unknown) => void }) {
  return (
    <OperationForm
      fields={[
        { name: 'reason', label: 'Reason', required: true },
        documentField(
          { name: 'evidence', label: 'Evidence', required: true },
          ORGANIZATION,
          { relatedId: PROGRAM },
        ),
      ]}
      submitLabel="Send"
      onSubmit={(values) => {
        onSent([values['reason'], values['evidence']]);
        return Promise.resolve(null);
      }}
    />
  );
}

void test('a document is uploaded inside a half-filled form and used by it', async () => {
  const sentForms: unknown[] = [];
  const { view, sent } = open(
    <DocumentForm onSent={(values) => sentForms.push(values)} />,
    {
      ...uploads,
      [versions]: () =>
        Response.json({
          documentId: DOCUMENT,
          versionId: VERSION,
          revision: 1,
        }),
    },
    ['write_catalog'],
  );
  fireEvent.change(await view.findByLabelText(/^Reason/), {
    target: { value: 'Half written' },
  });
  fireEvent.click(view.getByRole('button', { name: 'Upload a document' }));
  const use = await view.findByRole('button', { name: 'Upload and use it' });
  fireEvent.change(await view.findByLabelText(/^File/), {
    target: { files: [pdf()] },
  });
  assert.equal((use as HTMLButtonElement).disabled, true, 'it needs a title');
  fireEvent.change(view.getByLabelText(/title/i), {
    target: { value: 'Duty letter' },
  });
  fireEvent.click(use);
  await waitFor(() => assert.equal(sent(versions).length, 1));
  const declared = sent(versions)[0]?.body;
  assert.equal(declared?.['title'], 'Duty letter');
  assert.equal(declared['expectedRevision'], 0);
  assert.equal('documentId' in declared, false);
  assert.equal(sent('STORED').length, 1);
  await waitFor(() =>
    assert.equal(
      view.queryByRole('button', { name: 'Upload and use it' }),
      null,
    ),
  );
  assert.deepEqual(sentForms, [], 'uploading does not send the form');
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  await waitFor(() => assert.deepEqual(sentForms, [['Half written', VERSION]]));
});

void test('a newer version is offered only for a document this person can update', async () => {
  const added: { id: string; label: string; reference: string | null }[] = [];
  const own = `GET /operations/${PROGRAM}/files/documents/versions/${VERSION}`;
  const action = (
    <DocumentUploadAction
      organizationId={ORGANIZATION}
      relatedId={PROGRAM}
      value={VERSION}
      disabled={false}
      onAdded={(record) => added.push(record)}
    />
  );
  const { view, sent } = open(
    action,
    {
      ...uploads,
      [own]: () =>
        Response.json({
          documentId: DOCUMENT,
          title: 'Duty letter',
          revision: 2,
        }),
      [versions]: () =>
        Response.json({ documentId: DOCUMENT, versionId: id(4), revision: 3 }),
    },
    ['write_catalog'],
  );
  fireEvent.click(
    await view.findByRole('button', { name: 'Upload a document' }),
  );
  fireEvent.change(await view.findByLabelText(/^What is this file/), {
    target: { value: 'version' },
  });
  assert.equal(view.queryByLabelText(/title/i), null, 'it keeps its title');
  fireEvent.change(await view.findByLabelText(/^File/), {
    target: { files: [pdf()] },
  });
  fireEvent.click(view.getByRole('button', { name: 'Upload and use it' }));
  await waitFor(() => assert.equal(added.length, 1));
  const { idempotencyKey, ...declared } = sent(versions)[0]?.body ?? {};
  assert.ok(idempotencyKey);
  assert.deepEqual(declared, {
    uploadId: UPLOAD,
    title: 'Duty letter',
    expectedRevision: 2,
    documentId: DOCUMENT,
  });
  assert.equal(added[0]?.id, id(4));
  assert.match(added[0].reference ?? '', /^[0-9a-f]{64}$/);
  cleanup();
  clearQueryCache();

  const other = open(action, { [own]: () => problem(404, 'not_found') }, [
    'write_catalog',
  ]);
  fireEvent.click(
    await other.view.findByRole('button', { name: 'Upload a document' }),
  );
  await waitFor(() => assert.equal(other.sent(own).length, 1));
  assert.equal(other.view.queryByLabelText(/^What is this file/), null);
  cleanup();

  // Whoever runs the organization or the site need not ask a registrar.
  const leader = open(action, { [own]: () => problem(404, 'not_found') }, [
    'manage_organization',
  ]);
  await leader.view.findByRole('button', { name: 'Upload a document' });
  cleanup();

  const reader = open(action, {});
  await reader.view.findByText(/administrator or the site’s leader can upload/);
  assert.equal(reader.view.queryByRole('button'), null);
});

const files = `/classes/${CLASS}/assignments/${ASSIGNMENT}/files`;
const draft = {
  assignmentId: ASSIGNMENT,
  title: 'Essay',
  state: 'draft',
  revisionId: REVISION,
  revision: 1,
  instructions: 'Write.',
  dueAt: null,
  itemId: null,
  maxPoints: null,
  forEveryone: true,
  operationId: PROGRAM,
  files: [
    {
      assetId: COLLEAGUE_FILE,
      contentType: 'image/png',
      size: 2048,
      fileName: null,
      own: false,
    },
  ],
};

void test('a teacher attaches a file to a draft and keeps a colleague’s', async () => {
  let reloads = 0;
  let answer: () => Response = () => Response.json({ items: [] });
  const { view, sent } = open(
    <AssignmentFilesEditor
      classId={CLASS}
      assignment={draft}
      reload={() => {
        reloads += 1;
        return Promise.resolve();
      }}
    />,
    { ...uploads, [`PUT ${files}`]: () => answer() },
  );
  await view.findByText('picture, 2 KB. Added by another teacher');
  view.getByRole('button', { name: 'Open File 1' });
  fireEvent.change(await view.findByLabelText(/^Add a file/), {
    target: { files: [pdf()] },
  });
  fireEvent.click(view.getByRole('button', { name: 'Attach file' }));
  await view.findByText('letter.pdf is attached.');
  const begun = sent('POST /files/uploads/batch')[0]?.body['files'] as {
    assignmentRevisionId: string;
  }[];
  assert.equal(begun[0]?.assignmentRevisionId, REVISION);
  assert.deepEqual(sent(`PUT ${files}`)[0]?.body, {
    revisionId: REVISION,
    expectedAssetIds: [COLLEAGUE_FILE],
    uploadIds: [COLLEAGUE_FILE, UPLOAD],
  });
  assert.equal(reloads, 1);

  answer = () => problem(409, 'conflict_revision');
  fireEvent.click(view.getByRole('button', { name: 'Remove File 1' }));
  await view.findByText(/These files changed since you opened them/);
  assert.equal(reloads, 2, 'the list is read again after a conflict');
});

void test('a learner opens the file they handed in', async () => {
  const opened: string[] = [];
  dom.window.open = (() => ({
    opener: null,
    close: () => undefined,
    location: {
      set href(url: string) {
        opened.push(url);
      },
    },
  })) as unknown as typeof dom.window.open;
  const { view } = open(<AssignmentsPanel classId={CLASS} />, {
    [`GET /classes/${CLASS}/assignments`]: () =>
      Response.json({
        items: [
          {
            id: id(8),
            assignmentId: ASSIGNMENT,
            revisionId: REVISION,
            title: 'Essay',
            instructions: 'Write.',
            dueAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        nextCursor: null,
      }),
    // Nobody to write to about it, now that the learner has left.
    [`GET /me/message-records/assignment/${ASSIGNMENT}`]: () =>
      Response.json({
        about: {
          kind: 'assignment',
          id: ASSIGNMENT,
          title: 'Essay',
          side: 'own',
          organizationId: ORGANIZATION,
          classId: CLASS,
          deploymentId: null,
          personId: null,
        },
        people: [],
      }),
    [`GET /assignments/${ASSIGNMENT}/my-work`]: () =>
      Response.json({
        // The learner has left the class, and the due date is past.
        operationId: null,
        items: [
          {
            submissionId: id(9),
            attempt: 1,
            state: 'submitted',
            submittedAt: '2025-12-31T00:00:00.000Z',
            text: null,
            returnNote: null,
            returnedAt: null,
            files: [
              {
                operationId: PROGRAM,
                assetId: UPLOAD,
                contentType: 'application/pdf',
                size: 245_760,
                fileName: 'my essay.pdf',
              },
            ],
          },
        ],
        reopening: null,
      }),
    [`POST /operations/${PROGRAM}/files/uploads/${UPLOAD}/download`]: () =>
      Response.json({
        assetId: UPLOAD,
        url: 'https://storage.example/mine',
        expiresInSeconds: 60,
      }),
  });
  fireEvent.click(
    await view.findByRole('button', {
      name: 'Open my essay.pdf (PDF, 240 KB)',
    }),
  );
  await waitFor(() =>
    assert.deepEqual(opened, ['https://storage.example/mine']),
  );
});

void test('the website form says whether it is on and does not promise delivery', async () => {
  const path = `/organizations/${ORGANIZATION}/operations/${PROGRAM}/sites/${SITE}/websites/${WEBSITE}/forms`;
  let items: unknown[] = [];
  const { view, sent } = open(
    <WebsiteQuestionForm
      scope={{
        organizationId: ORGANIZATION,
        operationId: PROGRAM,
        siteId: SITE,
      }}
      websiteId={WEBSITE}
      published
    />,
    {
      [`GET ${path}`]: () =>
        Response.json({ hostedDelivery: 'not_configured', items }),
      [`POST ${path}`]: (body) => {
        items = [
          {
            id: id(4),
            kind: 'inquiry',
            versionId: id(5),
            revision: 1,
            consentText: body['consentText'],
            publishedAt: '2026-12-30T00:00:00.000Z',
          },
        ];
        return Response.json({
          id: id(4),
          versionId: id(5),
          revision: 1,
          state: 'published',
        });
      },
    },
  );
  await view.findByText(/^The form is off\./);
  await view.findByText(/missing its website form key/);
  fireEvent.click(view.getByRole('button', { name: 'Turn on the form' }));
  await view.findByText('The form is on.');
  assert.ok(view.getByText(/missing its website form key/));
  assert.equal(sent(`POST ${path}`)[0]?.body['kind'], 'inquiry');
  assert.ok(view.getByRole('button', { name: 'Save new wording' }));
  assert.ok(view.getByText(/cannot be turned off on its own yet/));
});

void test('a stored file is described in words', () => {
  assert.equal(fileLabel('application/pdf', 900), 'PDF, 900 bytes');
  assert.equal(fileLabel('image/jpeg', 3 * 1024 * 1024), 'picture, 3.0 MB');
  assert.equal(fileLabel('application/x-unknown'), 'file');
});
