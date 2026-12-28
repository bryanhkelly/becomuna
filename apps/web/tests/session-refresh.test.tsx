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
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useAuthentication, useSession } =
  await import('../src/lib/session.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  dom.window.localStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const session = {
  credential: 'token',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  actor: { personId: 'person' },
  context: { grantId: 'grant' },
  workspace: {
    state: 'resolved',
    organizationId: '11111111-1111-4111-8111-111111111111',
    operationIds: [],
    capabilities: [],
  },
};

/** An API whose read of the current session waits until it is released. */
function serve() {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname.replace('/api/v1', '');
    if (path === '/auth/sessions/current' && request.method === 'GET') {
      reads++;
      await released;
      return Response.json(session);
    }
    if (path === '/auth/sessions') return Response.json(session);
    if (path === '/auth/contexts')
      return Response.json({ items: [{ grantId: 'grant' }] });
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    return Response.json({ items: [] });
  };
  return { release, reads: () => reads };
}

function Screen() {
  const { session: current, restoring, contexts, signOut } = useSession();
  const { signIn } = useAuthentication();
  if (restoring) return <p>Restoring</p>;
  if (!current)
    return (
      <button onClick={() => void signIn('a@example.test', 'code')}>
        Sign in
      </button>
    );
  return (
    <>
      <label>
        Draft <input />
      </label>
      <p>{contexts.length} contexts</p>
      <button onClick={() => void signOut()}>Sign out</button>
    </>
  );
}

async function signedIn(api: ReturnType<typeof serve>) {
  const view = render(
    <ApiContextProvider>
      <SessionProvider>
        <Screen />
      </SessionProvider>
    </ApiContextProvider>,
  );
  fireEvent.click(await view.findByRole('button', { name: 'Sign in' }));
  await view.findByLabelText('Draft');
  await waitFor(() => assert.equal(api.reads(), 1));
  return view;
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

void test('the refresh after signing in keeps the workspace on screen', async () => {
  const api = serve();
  const view = await signedIn(api);
  const draft = view.getByLabelText('Draft') as HTMLInputElement;
  assert.ok(view.getByText('1 contexts'), 'contexts arrive with the workspace');
  fireEvent.change(draft, { target: { value: 'kept' } });
  api.release();
  await settle();
  assert.equal(view.getByLabelText('Draft'), draft);
  assert.equal(draft.value, 'kept');
});

void test('a refresh that ends after signing out does not sign back in', async () => {
  const api = serve();
  const view = await signedIn(api);
  fireEvent.click(view.getByRole('button', { name: 'Sign out' }));
  await view.findByRole('button', { name: 'Sign in' });
  api.release();
  await settle();
  assert.ok(view.getByRole('button', { name: 'Sign in' }));
});

void test('a saved session still shows the restoring page first', async () => {
  const api = serve();
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  const view = render(
    <ApiContextProvider>
      <SessionProvider>
        <Screen />
      </SessionProvider>
    </ApiContextProvider>,
  );
  assert.ok(view.getByText('Restoring'));
  api.release();
  await view.findByLabelText('Draft');
});
