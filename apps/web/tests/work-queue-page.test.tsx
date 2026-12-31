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
const { act, cleanup, fireEvent, render, waitFor } =
  await import('@testing-library/react');
const { createMemoryRouter, RouterProvider } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { clearQueryCache, refreshSdkResources } =
  await import('../src/lib/query.js');
const { WorkQueuePage } = await import('../src/pages/work-queue-page.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  clearQueryCache();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const ADA = '11111111-0000-4000-8000-000000000000';
const assignment = (n: number, urgency: string) => ({
  key: `assignments:${n}`,
  kind: 'assignments',
  role: 'learner',
  urgency,
  recordId: `a${n}`,
  title: `Essay ${n}`,
  context: 'Writing',
  state: 'due',
  count: null,
  total: null,
  dueAt: '2026-12-30T12:00:00.000Z',
  dueOn: null,
  since: null,
  personId: null,
  personName: null,
  organizationId: null,
  organizationName: null,
  operationId: null,
  classId: 'c1',
  deploymentId: null,
  siteId: null,
  launchId: null,
});

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

/** The Work queue for a learner, whose waiting work is `items`. */
function open(state: {
  items: ReturnType<typeof assignment>[];
  size: number;
  fail?: boolean;
}) {
  const reads: URLSearchParams[] = [];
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
    if (!url.pathname.endsWith('/me/work-items'))
      return Promise.resolve(Response.json({ items: [], nextCursor: null }));
    reads.push(url.searchParams);
    if (state.fail)
      return Promise.resolve(
        Response.json(
          { code: 'internal', message: 'No.', correlationId: 'ref' },
          { status: 500 },
        ),
      );
    const kind = url.searchParams.get('kind');
    const from = Number(url.searchParams.get('cursor') ?? 0);
    const all = state.items.filter((item) => !kind || item.kind === kind);
    const count = (urgency: string) =>
      state.items.filter((item) => item.urgency === urgency).length;
    const by = {
      overdue: count('overdue'),
      today: count('today'),
      upcoming: count('upcoming'),
      waiting: count('waiting'),
    };
    return Promise.resolve(
      Response.json({
        items: all.slice(from, from + state.size),
        counts: by,
        kinds: state.items.length
          ? [{ kind: 'assignments', count: state.items.length, ...by }]
          : [],
        nextCursor:
          from + state.size < all.length ? `${from + state.size}` : null,
      }),
    );
  };
  const router = createMemoryRouter([
    {
      path: '*',
      element: (
        <ApiContextProvider>
          <SessionProvider>
            <SignedIn>
              <WorkQueuePage />
            </SignedIn>
          </SessionProvider>
        </ApiContextProvider>
      ),
    },
  ]);
  return { view: render(<RouterProvider router={router} />), reads, router };
}

void test('a learner sees dated work by urgency, page by page, and opens it', async () => {
  const state = {
    items: [
      assignment(1, 'overdue'),
      assignment(2, 'today'),
      assignment(3, 'upcoming'),
    ],
    size: 2,
  };
  const { view, reads, router } = open(state);
  await view.findByText('Essay 1');
  view.getByRole('heading', { name: 'Overdue (1)' });
  view.getByRole('heading', { name: 'Today (1)' });
  view.getByText('1 due today');
  view.getByText('Showing 2 of 3');
  assert.equal(view.queryByText('Essay 3'), null);
  assert.match(reads[0]?.get('today') ?? '', /^\d{4}-\d{2}-\d{2}$/);
  fireEvent.click(view.getByRole('button', { name: 'Show more' }));
  // What is on screen stays while the rest is read.
  view.getByText('Essay 1');
  await view.findByText('Essay 3');
  assert.equal(view.queryByRole('button', { name: 'Show more' }), null);
  // Finished work leaves when any accepted command refreshes the list.
  state.items = state.items.slice(1);
  await act(() => refreshSdkResources('work-items'));
  await waitFor(() => assert.equal(view.queryByText('Essay 1'), null));
  view.getByText('Essay 2');
  fireEvent.click(
    view.getByRole('button', { name: 'Open assignment: Essay 2' }),
  );
  await waitFor(() =>
    assert.equal(
      router.state.location.pathname + router.state.location.search,
      '/learning/classes/c1?view=assignments&assignment=a2',
    ),
  );
});

void test('nothing waiting and a failed read never look the same', async () => {
  const empty = open({ items: [], size: 2 });
  await empty.view.findByText('Nothing is waiting for you');
  cleanup();
  clearQueryCache();
  const state = { items: [assignment(1, 'today')], size: 2, fail: true };
  const { view } = open(state);
  await view.findByRole('button', { name: 'Retry' }, { timeout: 8000 });
  assert.equal(view.queryByText('Nothing is waiting for you'), null);
  state.fail = false;
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  await view.findByText('Essay 1');
});
