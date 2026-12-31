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
const { cleanup, render } = await import('@testing-library/react');
const { createMemoryRouter, RouterProvider } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { clearQueryCache } = await import('../src/lib/query.js');
const { RecordHistory } = await import('../src/components/record-history.js');
const { RelatedRecords } = await import('../src/components/related-records.js');
const { historyTitle, relatedGroups, relatedPlaces } =
  await import('../src/lib/record-connections.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  clearQueryCache();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const ORG = '22222222-0000-4000-8000-000000000000';
const workspace = {
  state: 'resolved',
  organizationId: ORG,
  operationId: 'op',
  operationIds: ['op'],
  capabilities: ['write_catalog', 'write_enrollment'],
  roles: ['registrar'],
};

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

function open(
  element: ReactNode,
  answer: (path: string, query: URLSearchParams) => Response,
) {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  globalThis.fetch = (input, init) => {
    const url = new URL(new Request(input, init).url);
    if (url.pathname.endsWith('/auth/sessions/current'))
      return Promise.resolve(
        Response.json({
          credential: 'token',
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          actor: { personId: 'ada' },
          context: {
            grantId: 'grant',
            grantKind: 'self',
            representedPersonId: 'ada',
          },
          workspace,
        }),
      );
    return Promise.resolve(
      url.pathname.includes('/me/records/')
        ? answer(url.pathname, url.searchParams)
        : Response.json({ items: [], nextCursor: null }),
    );
  };
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <ApiContextProvider>
          <SessionProvider>
            <SignedIn>{element}</SignedIn>
          </SessionProvider>
        </ApiContextProvider>
      ),
    },
  ]);
  return render(<RouterProvider router={router} />);
}

void test('a record names what it is connected to, with links', async () => {
  const view = open(
    <RelatedRecords kind="deployment" recordId="d1" />,
    (path, query) => {
      assert.equal(path, '/api/v1/me/records/deployment/d1/related');
      assert.equal(query.get('organizationId'), ORG);
      return Response.json({
        items: [
          { kind: 'program', id: 'p1', title: 'Marine science', total: 1 },
          { kind: 'person', id: 't1', title: 'Dana Ruiz', total: 7 },
        ],
      });
    },
  );
  const program = await view.findByRole('link', { name: 'Marine science' });
  assert.equal(program.getAttribute('href'), '/programs/p1');
  assert.equal(
    view.getByRole('link', { name: 'Dana Ruiz' }).getAttribute('href'),
    `/organizations/${ORG}/people/t1`,
  );
  view.getByText('Teachers');
  view.getByText('and 6 more');
  assert.equal(
    view
      .getByRole('link', { name: 'Applications and enrollment' })
      .getAttribute('href'),
    '/enrollments?deploymentId=d1',
  );
});

void test('someone without the list sees no error, only their own places', async () => {
  const view = open(<RelatedRecords kind="deployment" recordId="d1" />, () =>
    Response.json(
      { code: 'not_found', message: 'No.', correlationId: 'ref' },
      { status: 404 },
    ),
  );
  await view.findByRole('link', { name: 'Classes' });
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(view.queryByRole('alert'), null);
  assert.equal(view.queryByText(/No\./), null);
});

void test('history says what happened, who did it, and asks for no organization for an own application', async () => {
  const view = open(
    <RecordHistory kind="application" recordId="a1" own />,
    (path, query) => {
      assert.equal(path, '/api/v1/me/records/application/a1/history');
      assert.equal(query.has('organizationId'), false);
      return Response.json({
        items: [
          {
            key: 'k2',
            occurredAt: '2026-12-30T12:00:00.000Z',
            event: 'application.decided',
            subject: 'deny',
            actorName: null,
          },
          {
            key: 'k1',
            occurredAt: '2026-12-29T12:00:00.000Z',
            event: 'application.submitted',
            subject: null,
            actorName: 'Ada Lin',
          },
        ],
      });
    },
  );
  await view.findByText('Decision: Declined');
  view.getByText('Application submitted');
  view.getByText('By Ada Lin');
});

void test('links follow the menu: a closed page is not named', () => {
  const session = (capabilities: string[]) =>
    ({
      actor: { personId: 'ada' },
      context: { grantKind: 'self', representedPersonId: 'ada' },
      workspace: { ...workspace, capabilities, roles: [] },
    }) as never;
  const items = [
    { kind: 'program' as const, id: 'p1', title: 'Marine science', total: 1 },
    { kind: 'site' as const, id: 's1', title: 'North hall', total: 1 },
  ];
  assert.deepEqual(
    relatedGroups('class', items, session([])).map((group) => group.kind),
    ['site'],
  );
  assert.deepEqual(
    relatedGroups('class', items, session(['write_catalog'])).map(
      (group) => group.label,
    ),
    ['Program', 'Site'],
  );
  assert.deepEqual(
    relatedPlaces('program', 'p1', session(['read_finance'])).map(
      (place) => place.label,
    ),
    ['Invoices'],
  );
});

void test('every step reads as plain words', () => {
  const title = (event: string, subject: string | null = null) =>
    historyTitle({ event, subject } as Parameters<typeof historyTitle>[0]);
  assert.equal(title('program.changed', 'pricing'), 'Changed: prices');
  assert.equal(title('program.published', '3'), 'Version 3 published');
  assert.equal(
    title('site.status_changed', 'closed'),
    'Status changed to closed',
  );
  assert.equal(
    title('class.staff_added', 'Dana'),
    'Joined the class staff: Dana',
  );
});
