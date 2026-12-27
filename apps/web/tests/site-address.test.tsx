import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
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
const { MemoryRouter, Route, Routes, useLocation } =
  await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider } = await import('../src/lib/session.js');
const { SiteAddressPage } = await import('../src/components/site-address.js');
const { clearAddresses, nameAddress } = await import('../src/lib/address.js');
const { useCanonicalAddress } =
  await import('../src/lib/use-canonical-address.js');

const home = '11111111-1111-4111-8111-111111111111';
const away = '22222222-2222-4222-8222-222222222222';
const siteId = '33333333-3333-4333-8333-333333333333';
const realFetch = globalThis.fetch;

afterEach(() => {
  cleanup();
  clearAddresses();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

function session(organizationId: string) {
  return {
    credential: 'token',
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    actor: { personId: 'person' },
    context: { grantId: 'grant' },
    workspace: {
      state: 'resolved',
      organizationId,
      operationIds: [],
      capabilities: [],
    },
  };
}

/** An API holding one site, renamed from `old-hall` to `new-hall`. */
function serve(siteOrganization: string) {
  const calls: { method: string; path: string; organization: string | null }[] =
    [];
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname.replace('/api/v1', '');
    calls.push({
      method: request.method,
      path,
      organization: request.headers.get('x-becomuna-organization'),
    });
    const answers: Record<string, unknown> = {
      '/auth/sessions/current': session(home),
      '/auth/context': session(away),
      '/auth/contexts': { items: [] },
      '/me/sites': {
        items: [
          { siteId, siteName: 'New Hall', organizationName: 'Harbor School' },
        ],
      },
      '/site-route-identities/harbor/old-hall': {
        organizationId: siteOrganization,
        siteId,
        organizationSlug: 'harbor',
        siteSlug: 'new-hall',
      },
      [`/organizations/${siteOrganization}/sites/${siteId}`]: {
        id: siteId,
        operationId: null,
      },
    };
    const body = answers[path];
    return Promise.resolve(
      Response.json(
        body ?? { items: [] },
        body || path.endsWith('/operations') ? {} : { status: 404 },
      ),
    );
  };
  return calls;
}

function Shown() {
  const { pathname } = useLocation();
  return <p data-testid="address">{pathname}</p>;
}

async function open(address: string) {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  dom.window.localStorage.setItem(
    'becomuna.app.context',
    JSON.stringify({ baseUrl: 'https://api.example', organizationId: home }),
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <ApiContextProvider>
        <SessionProvider>
          <MemoryRouter initialEntries={[address]}>
            <Shown />
            <Routes>
              <Route
                path="/o/:organizationSlug/:siteSlug/*"
                element={<SiteAddressPage />}
              />
              <Route path="*" element={<p>Site page</p>} />
            </Routes>
          </MemoryRouter>
        </SessionProvider>
      </ApiContextProvider>,
    );
    await Promise.resolve();
  });
  return view;
}

const settings = (organizationId: string) =>
  `/organizations/${organizationId}/sites/${siteId}/settings/rooms`;

void test('an old site name opens the same page of the site', async () => {
  serve(home);
  const view = await open('/o/harbor/old-hall/settings/rooms');
  await waitFor(() => view.getByText('Site page'));
  assert.equal(view.getByTestId('address').textContent, settings(home));
});

void test('a site in another organization opens after the person switches', async () => {
  const calls = serve(away);
  const view = await open('/o/harbor/old-hall/settings/rooms');
  await waitFor(() => view.getByText(/New Hall, in Harbor School,/));
  assert.ok(
    calls
      .filter((call) => call.path.startsWith('/site-route-identities/'))
      .every((call) => call.organization === null),
    'the lookup is not limited to the current workspace',
  );
  assert.ok(!calls.some((call) => call.path === '/auth/context'));
  await act(async () => {
    fireEvent.click(
      view.getByRole('button', { name: 'Switch and open the site' }),
    );
    await Promise.resolve();
  });
  await waitFor(() => view.getByText('Site page'));
  assert.equal(
    calls.find((call) => call.path === '/auth/context')?.organization,
    away,
  );
  assert.equal(view.getByTestId('address').textContent, settings(away));
});

void test('a public page names one address for search engines', () => {
  function Page({ path }: { path: string | undefined }) {
    useCanonicalAddress(path);
    return null;
  }
  const canonical = () =>
    [...document.head.querySelectorAll('link[rel="canonical"]')].map((link) =>
      link.getAttribute('href'),
    );
  const view = render(<Page path={undefined} />);
  assert.deepEqual(canonical(), []);
  act(() => nameAddress(siteId, 'Evening Robotics'));
  view.rerender(<Page path={`/public/programs/${siteId}`} />);
  assert.equal(canonical().length, 1);
  assert.match(
    canonical()[0] ?? '',
    /\/public\/programs\/evening-robotics-[\w-]{22}$/,
  );
  act(() => nameAddress(siteId, 'Night Robotics'));
  assert.equal(canonical().length, 1);
  assert.match(canonical()[0] ?? '', /night-robotics-/);
  view.unmount();
  assert.deepEqual(canonical(), []);
});
