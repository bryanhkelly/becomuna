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
const { SavedViews } = await import('../src/components/saved-views.js');
const { FavoriteButton } = await import('../src/components/favorite-button.js');
const { HomeShortcuts } = await import('../src/components/home-panels.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  clearQueryCache();
  dom.window.sessionStorage.clear();
  dom.window.localStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const ADA = '11111111-0000-4000-8000-000000000000';
const CLASS = 'c2800000-0000-4000-8000-000000000001';
const VIEW = 'c2800000-0000-4000-8000-000000000002';

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

type View = {
  viewId: string;
  list: string;
  name: string;
  filters: Record<string, string>;
};

/** One component for a signed-in person whose shortcuts the API keeps. */
function open(
  element: ReactNode,
  {
    address = '/documents',
    views = [],
    favorite = false,
    named = true,
    actingFor = ADA,
  }: {
    address?: string;
    views?: View[];
    favorite?: boolean;
    /** Whether the person may open the class. */
    named?: boolean;
    actingFor?: string;
  } = {},
) {
  const state = { views, favorite, calls: [] as string[] };
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    if (pathname.endsWith('/auth/sessions/current'))
      return Response.json({
        accountId: 'account',
        credential: 'token',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        actor: { personId: ADA },
        context: {
          grantId: 'grant',
          grantKind: 'self',
          representedPersonId: actingFor,
        },
        workspace: {
          state: 'resolved',
          operationIds: [],
          capabilities: [],
          roles: [],
        },
      });
    if (!pathname.includes('/me/')) return Response.json({ items: [] });
    state.calls.push(`${request.method} ${pathname.split('/me/')[1]}`);
    const id = pathname.split('/').at(-1) ?? '';
    if (pathname.includes('/saved-views')) {
      if (request.method === 'GET')
        return Response.json({ items: state.views });
      const others = state.views.filter((view) => view.viewId !== id);
      if (request.method === 'DELETE') {
        state.views = others;
        return Response.json({ viewId: id, deleted: true });
      }
      const body = (await request.json()) as Omit<View, 'viewId'>;
      state.views = [...others, { viewId: id, ...body }];
      return Response.json({ viewId: id, ...body });
    }
    if (request.method === 'PUT') {
      state.favorite = (
        (await request.json()) as { favorite: boolean }
      ).favorite;
      return Response.json({ kind: 'class', id, favorite: state.favorite });
    }
    const record = {
      kind: 'class',
      id: CLASS,
      organizationId: ADA,
      title: 'Digital Skills',
      detail: 'Harbor evening',
      favorite: state.favorite,
    };
    const listed = named && (pathname.endsWith('/record-names') || favorite);
    return Response.json({ items: listed ? [record] : [] });
  };
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <ApiContextProvider>
            <SessionProvider>
              <SignedIn>
                <p>Page</p>
                {element}
              </SignedIn>
            </SessionProvider>
          </ApiContextProvider>
        ),
      },
    ],
    { initialEntries: [address] },
  );
  return { state, router, view: render(<RouterProvider router={router} />) };
}

void test('a person saves the filters showing, under a name', async () => {
  const { state, router, view } = open(<SavedViews list="documents" />, {
    address: '/documents?group=certificates&q=Ada',
  });
  fireEvent.click(
    await view.findByRole('button', { name: 'Save current view' }),
  );
  const confirm = () =>
    view
      .getAllByRole('button', { name: 'Save view' })
      .at(-1) as HTMLButtonElement;
  assert.equal(confirm().disabled, true);
  fireEvent.change(view.getByRole('textbox', { name: 'Name' }), {
    target: { value: ' My certificates ' },
  });
  fireEvent.click(confirm());
  await view.findByRole('option', { name: 'My certificates' });
  assert.deepEqual(
    state.views.map(({ list, name, filters }) => ({ list, name, filters })),
    [
      {
        list: 'documents',
        name: 'My certificates',
        filters: { group: 'certificates' },
      },
    ],
  );
  const picker = () => view.getByRole('combobox') as HTMLSelectElement;
  assert.equal(picker().value, state.views[0]?.viewId);
  // Going back to no view clears the filters it held.
  fireEvent.change(picker(), { target: { value: '' } });
  await waitFor(() =>
    assert.ok(!router.state.location.search.includes('group')),
  );
});

void test('a view opens, takes another name and goes away', async () => {
  const { state, router, view } = open(<SavedViews list="documents" />, {
    views: [
      {
        viewId: VIEW,
        list: 'documents',
        name: 'Certificates',
        filters: { group: 'certificates' },
      },
      { viewId: CLASS, list: 'work', name: 'Other', filters: { type: 'a' } },
    ],
  });
  const picker = await view.findByRole('combobox');
  assert.equal(view.queryByRole('option', { name: 'Other' }), null);
  assert.equal(view.queryByRole('button', { name: 'Edit saved view' }), null);
  fireEvent.change(picker, { target: { value: VIEW } });
  await waitFor(() =>
    assert.equal(router.state.location.search, '?group=certificates'),
  );
  fireEvent.click(view.getByRole('button', { name: 'Edit saved view' }));
  fireEvent.change(view.getByRole('textbox', { name: 'Name' }), {
    target: { value: 'Awards' },
  });
  fireEvent.click(view.getByRole('button', { name: 'Save name' }));
  await view.findByRole('option', { name: 'Awards' });
  assert.equal(state.views.length, 2);
  fireEvent.click(view.getByRole('button', { name: 'Edit saved view' }));
  fireEvent.click(view.getByRole('button', { name: 'Remove this view' }));
  await waitFor(() => assert.equal(state.views.length, 1));
});

void test('someone acting for another person has no saved views or favorites there', async () => {
  const { state, view } = open(
    <>
      <SavedViews list="documents" />
      <FavoriteButton record={{ kind: 'class', id: CLASS }} />
    </>,
    { address: '/documents?group=certificates', actingFor: CLASS },
  );
  await view.findByText('Page');
  assert.equal(view.queryByRole('button'), null);
  assert.deepEqual(state.calls, []);
});

void test('a record is marked and unmarked as a favorite', async () => {
  const { state, view } = open(
    <FavoriteButton record={{ kind: 'class', id: CLASS }} />,
  );
  const star = await view.findByRole('button', { name: 'Favorite' });
  assert.equal(star.getAttribute('aria-pressed'), 'false');
  fireEvent.click(star);
  await waitFor(() =>
    assert.equal(view.getByRole('button').getAttribute('aria-pressed'), 'true'),
  );
  assert.ok(state.calls.includes(`PUT favorites/class/${CLASS}`));
});

void test('nothing is offered for a record the person may not open', async () => {
  const { state, view } = open(
    <FavoriteButton record={{ kind: 'class', id: CLASS }} />,
    { named: false },
  );
  await waitFor(() => assert.deepEqual(state.calls, ['GET record-names']));
  assert.equal(view.queryByRole('button'), null);
});

void test('Home names favorites and recent records, and leaves out closed ones', async () => {
  const recent = () =>
    dom.window.localStorage.setItem(
      'becomuna.recent.v2:account:-:-',
      JSON.stringify([{ kind: 'class', id: CLASS }]),
    );
  recent();
  const { view } = open(<HomeShortcuts />, { favorite: true });
  await view.findByText('Favorites');
  await view.findByText('Recently opened');
  assert.equal(view.getAllByText('Digital Skills').length, 2);
  view.unmount();
  clearQueryCache();
  recent();
  const closed = open(<HomeShortcuts />, { favorite: true, named: false });
  await waitFor(() => assert.equal(closed.state.calls.length, 2));
  assert.equal(closed.view.queryByText('Recently opened'), null);
  assert.equal(closed.view.queryByText('Favorites'), null);
});
