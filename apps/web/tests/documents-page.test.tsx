import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import type { ReactNode } from 'react';
import { installTestDom } from './dom.js';

const dom = installTestDom();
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
  state: { items: ReturnType<typeof file>[]; refuse?: boolean },
  address = '/documents',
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
          },
        }),
      );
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
              <SignedIn>
                <DocumentsPage />
              </SignedIn>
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

void test('a person reads on, narrows by group and name, and opens the record', async () => {
  const { view, reads, router } = open({
    items: [file(1), file(2), file(3, { group: 'mine', title: 'Diploma' })],
  });
  await view.findByText('Essay 1');
  view.getByText('Assignment, Writing');
  view.getByText('PDF, 2 KB');
  assert.equal(view.queryByText('Essay 2'), null);
  // Only someone working in an organization is offered its documents.
  assert.equal(view.queryByText('Organization documents'), null);
  fireEvent.click(view.getByRole('button', { name: 'Show more' }));
  await view.findByText('Essay 2');
  view.getByText('Essay 1');

  fireEvent.click(view.getByRole('button', { name: 'My documents' }));
  await view.findByText('Diploma');
  assert.equal(router.state.location.search, '?group=mine');
  assert.equal(reads.at(-1)?.get('group'), 'mine');
  fireEvent.click(view.getByRole('button', { name: 'All' }));
  fireEvent.change(view.getByLabelText('Find a document'), {
    target: { value: 'Essay 2' },
  });
  await waitFor(() => assert.equal(reads.at(-1)?.get('query'), 'Essay 2'));
  await view.findByText('Essay 2');
  await waitFor(() => assert.equal(view.queryByText('Essay 1'), null));
  // What someone searches for stays out of the address.
  assert.equal(router.state.location.search, '');

  fireEvent.click(view.getByRole('button', { name: /^Open the record/ }));
  await waitFor(() =>
    assert.equal(
      router.state.location.pathname + router.state.location.search,
      '/learning/classes/c1?view=assignments&assignment=a2',
    ),
  );
});

void test('an address opens its group, and a refused file says so', async () => {
  const { view, reads, downloads } = open(
    { items: [file(1)] },
    '/documents?group=classes',
  );
  await view.findByText('Essay 1');
  assert.equal(reads[0]?.get('group'), 'classes');
  fireEvent.click(view.getByRole('button', { name: /^Open file/ }));
  await view.findByText(/Reference ref/);
  assert.deepEqual(downloads, [
    '/api/v1/classes/c1/assignments/a1/files/f1/download',
  ]);
  view.getByText('Essay 1');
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
