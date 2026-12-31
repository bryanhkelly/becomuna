import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import type { ReactNode } from 'react';
import type { MyDocument } from '../src/lib/my-documents.js';
import { installTestDom } from './dom.js';

const dom = installTestDom();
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
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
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
const { createMemoryRouter, RouterProvider } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { clearQueryCache } = await import('../src/lib/query.js');
const { documentCanBeRead } = await import('../src/lib/my-documents.js');
const { DocumentList } = await import('../src/components/document-list.js');
const { DocumentsPage } = await import('../src/pages/documents-page.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  clearQueryCache();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const ADA = '11111111-0000-4000-8000-000000000000';
const file = (n: number, change: object = {}) => ({
  key: `assignment-file:${n}`,
  group: 'classes',
  source: 'assignment-file',
  title: `Essay ${n}`,
  fileName: null,
  context: 'Writing',
  contentType: 'application/pdf',
  size: 2000,
  updatedAt: '2026-12-30T12:00:00.000Z',
  versions: null,
  documentId: `f${n}`,
  recordId: `a${n}`,
  personId: null,
  personName: null,
  organizationId: null,
  operationId: null,
  deploymentId: null,
  classId: 'c1',
  siteId: null,
  revisionId: null,
  ...change,
});

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

/** The documents page for a learner, one document to a page. */
function open(
  state: {
    items: ReturnType<typeof file>[];
    refuse?: boolean;
    /** Where the person works, and what they may do there. */
    staff?: {
      organizationId: string;
      capabilities: string[];
      operationIds?: string[];
    };
    answers?: Readonly<Record<string, () => unknown>>;
  },
  address = '/documents',
  shown: ReactNode = <DocumentsPage />,
) {
  const reads: URLSearchParams[] = [];
  const downloads: string[] = [];
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  globalThis.fetch = (input, init) => {
    const url = new URL(new Request(input, init).url);
    if (url.pathname.endsWith('/auth/sessions/current'))
      return Promise.resolve(
        Response.json({
          credential: 'token',
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          actor: { personId: ADA },
          context: {
            grantId: 'grant',
            grantKind: 'self',
            representedPersonId: ADA,
          },
          workspace: {
            state: 'resolved',
            operationIds: [],
            capabilities: ['read_learner'],
            roles: ['learner'],
            ...state.staff,
          },
        }),
      );
    const answer = Object.entries(state.answers ?? {}).find(([path]) =>
      url.pathname.endsWith(path),
    )?.[1];
    if (answer) return Promise.resolve(Response.json(answer()));
    if (url.pathname.endsWith('/download')) {
      downloads.push(url.pathname);
      return Promise.resolve(
        Response.json(
          { code: 'not_found', message: 'No.', correlationId: 'ref' },
          { status: 404 },
        ),
      );
    }
    if (!url.pathname.endsWith('/me/documents'))
      return Promise.resolve(Response.json({ items: [], nextCursor: null }));
    reads.push(url.searchParams);
    if (state.refuse)
      return Promise.resolve(
        Response.json(
          { code: 'internal', message: 'No.', correlationId: 'ref' },
          { status: 500 },
        ),
      );
    const group = url.searchParams.get('group');
    const query = url.searchParams.get('query') ?? '';
    const from = Number(url.searchParams.get('cursor') ?? 0);
    const all = state.items.filter(
      (item) => (!group || item.group === group) && item.title.includes(query),
    );
    return Promise.resolve(
      Response.json({
        items: all.slice(from, from + 1),
        nextCursor: from + 1 < all.length ? `${from + 1}` : null,
      }),
    );
  };
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <ApiContextProvider>
            <SessionProvider>
              <SignedIn>{shown}</SignedIn>
            </SessionProvider>
          </ApiContextProvider>
        ),
      },
    ],
    { initialEntries: [address] },
  );
  const view = render(<RouterProvider router={router} />);
  return { view, reads, downloads, router };
}

/** The groups are listed beside the files, and in a sheet on a phone. */
const groupButton = (view: ReturnType<typeof render>, name: string) => {
  const [button] = view.getAllByRole('button', { name });
  assert.ok(button);
  return button;
};

void test('a person reads on, narrows by group and name, and opens the record', async () => {
  const { view, reads, router } = open({
    items: [file(1), file(2), file(3, { group: 'mine', title: 'Diploma' })],
  });
  await view.findByText('Essay 1');
  view.getByText('Assignment');
  view.getByText('PDF, 2 KB');
  assert.equal(view.queryByText('Essay 2'), null);
  // Only someone working in an organization is offered its documents.
  assert.equal(view.queryByText('Organization documents'), null);
  fireEvent.click(view.getByRole('button', { name: 'Show more' }));
  await view.findByText('Essay 2');
  view.getByText('Essay 1');

  fireEvent.click(groupButton(view, 'My documents'));
  await view.findByText('Diploma');
  assert.equal(router.state.location.search, '?group=mine');
  assert.equal(reads.at(-1)?.get('group'), 'mine');
  fireEvent.click(groupButton(view, 'All documents'));
  fireEvent.change(view.getByLabelText('Find a document'), {
    target: { value: 'Essay 2' },
  });
  await waitFor(() => assert.equal(reads.at(-1)?.get('query'), 'Essay 2'));
  await view.findByText('Essay 2');
  await waitFor(() => assert.equal(view.queryByText('Essay 1'), null));
  // What someone searches for stays out of the address.
  assert.equal(router.state.location.search, '');

  assert.equal(
    view.getByRole('link', { name: 'Writing' }).getAttribute('href'),
    '/learning/classes/c1?view=assignments&assignment=a2',
  );
});

void test('an address opens its group, and a refused file says so', async () => {
  const { view, reads, downloads } = open(
    { items: [file(1)] },
    '/documents?group=classes',
  );
  await view.findByText('Essay 1');
  assert.equal(reads[0]?.get('group'), 'classes');
  fireEvent.click(view.getByRole('button', { name: 'Essay 1' }));
  fireEvent.click(view.getByRole('button', { name: 'Open file' }));
  await view.findAllByText(/Reference ref/);
  assert.deepEqual(downloads, [
    '/api/v1/classes/c1/assignments/a1/files/f1/download',
  ]);
  view.getByRole('button', { name: 'Essay 1' });
});

void test('no documents and a failed read never look the same', async () => {
  const empty = open({ items: [] });
  await empty.view.findByText('No documents here yet');
  cleanup();
  clearQueryCache();
  const { view } = open({ items: [], refuse: true });
  await waitFor(() => assert.ok(view.queryByRole('alert')), { timeout: 8000 });
  assert.equal(view.queryByText('No documents here yet'), null);
});

void test('a record lists its own documents without revealing what is withheld', async () => {
  const { view, reads } = open(
    { items: [] },
    '/organizations/o/people/kid',
    <DocumentList personId="kid" />,
  );
  await view.findByText('No documents you can open here');
  assert.equal(reads[0]?.get('personId'), 'kid');
  assert.equal(reads[0]?.get('classId'), null);
  cleanup();
  clearQueryCache();
  const ofClass = open(
    { items: [file(1)] },
    '/teaching/classes/c1',
    <DocumentList classId="c1" />,
  );
  await ofClass.view.findByText('Essay 1');
  assert.equal(ofClass.reads[0]?.get('classId'), 'c1');
});

void test('someone who uploaded a document sees its versions and may add one', async () => {
  const lease = (own: boolean) =>
    file(own ? 1 : 2, {
      key: `uploaded-document:${own}`,
      group: 'organization',
      source: 'uploaded-document',
      title: own ? 'Lease' : 'Charter',
      versions: own ? 2 : null,
      documentId: own ? 'v2' : 'w1',
      organizationId: ADA,
      operationId: 'p',
      classId: null,
    });
  const staff = { organizationId: ADA, capabilities: ['write_catalog'] };
  const { view } = open(
    {
      items: [lease(true)],
      staff,
      answers: {
        '/files/document-versions/v2': () => ({
          documentId: 'd',
          title: 'Lease',
          operationId: 'p',
          canAddVersion: true,
          complete: true,
          items: [2, 1].map((revision) => ({
            versionId: `v${revision}`,
            revision,
            addedAt: '2026-12-30T12:00:00.000Z',
            fileName: revision === 2 ? 'signed lease.pdf' : null,
            contentType: 'application/pdf',
            size: 2000,
          })),
        }),
        '/files/documents/versions/v2': () => ({
          documentId: 'd',
          title: 'Lease',
          revision: 2,
        }),
      },
    },
    '/documents?group=organization',
  );
  await view.findByText(/PDF, 2 KB, version 2$/);
  view.getByRole('button', { name: 'Upload a document' });
  fireEvent.click(view.getByRole('button', { name: 'Lease' }));
  await view.findByText(/^signed lease\.pdf \(PDF, 2 KB\)\. Added/);
  view.getByRole('button', { name: 'Open: Version 1' });
  fireEvent.click(view.getByRole('button', { name: 'Add a new version' }));
  await view.findByRole('button', { name: 'Add this version' });
  // It joins this document, so nothing asks for a name or offers a new one.
  assert.equal(view.queryByText('What is this file?'), null);
  cleanup();
  clearQueryCache();

  // Someone who may only open it is not offered its versions or an upload.
  const reader = open(
    { items: [lease(false)], staff: { ...staff, capabilities: [] } },
    '/documents?group=organization',
  );
  await reader.view.findByText('Charter');
  fireEvent.click(reader.view.getByRole('button', { name: 'Charter' }));
  await reader.view.findByRole('button', { name: 'Open file' });
  assert.equal(reader.view.queryByText('Versions'), null);
  assert.equal(
    reader.view.queryByRole('button', { name: 'Upload a document' }),
    null,
  );
});

void test('a document uploaded from Documents joins the list', async () => {
  const items: ReturnType<typeof file>[] = [];
  const upload = '/operations/p/files/uploads/u';
  const { view } = open(
    {
      items,
      staff: {
        organizationId: ADA,
        operationIds: ['p'],
        capabilities: ['manage_organization'],
      },
      answers: {
        [`/organizations/${ADA}/operations`]: () => ({
          items: [{ id: 'p', name: 'Evening program', kind: 'school' }],
          nextCursor: null,
        }),
        '/files/uploads/batch': () => ({
          items: [{ uploadId: 'u', state: 'verified', upload: null }],
        }),
        [`${upload}/complete`]: () => ({ uploadId: 'u', state: 'verified' }),
        [`${upload}/activate`]: () => ({ uploadId: 'u', assetId: 'u' }),
        '/files/documents/versions': () => {
          items.push(file(1, { title: 'Fire plan', group: 'organization' }));
          return { documentId: 'd', versionId: 'v', revision: 1 };
        },
      },
    },
    '/documents?group=organization',
  );
  await view.findByText('No documents here yet');
  fireEvent.click(view.getByRole('button', { name: 'Upload a document' }));
  fireEvent.change(await view.findByLabelText(/^File/), {
    target: { files: [new File(['%PDF'], 'plan.pdf')] },
  });
  fireEvent.change(view.getByLabelText(/title|name/i), {
    target: { value: 'Fire plan' },
  });
  const submit = view.getByRole('button', { name: 'Upload' });
  await waitFor(() => assert.equal(submit.hasAttribute('disabled'), false));
  fireEvent.click(submit);
  await view.findByText('Fire plan is in your documents.');
  await view.findByText('Fire plan');
});

void test('only a readable document kept for the organization can be summarized', async () => {
  const word =
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const uploaded = (n: number, change: object = {}) =>
    file(n, {
      source: 'uploaded-document',
      group: 'organization',
      contentType: word,
      organizationId: ADA,
      ...change,
    });
  assert.equal(documentCanBeRead(uploaded(1) as MyDocument), true);
  for (const other of [
    uploaded(2, { contentType: 'application/pdf' }),
    uploaded(3, { personId: ADA }),
    file(4, { source: 'student-work', contentType: word }),
    file(5, { source: 'application-document', contentType: word }),
  ])
    assert.equal(documentCanBeRead(other as MyDocument), false);

  const { view } = open({
    items: [uploaded(1)],
    staff: { organizationId: ADA, capabilities: ['manage_organization'] },
    answers: {
      '/writing-help': () => ({ available: false, provider: null, left: 0 }),
    },
  });
  await view.findByText('Essay 1');
  fireEvent.click(view.getByRole('button', { name: 'Essay 1' }));
  fireEvent.click(view.getByRole('button', { name: 'Summarize' }));
  await view.findByText(/Help from AI is not turned on here yet/);
});
