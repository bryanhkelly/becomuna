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
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider } = await import('../src/lib/session.js');
const { StudentServicesPage } =
  await import('../src/pages/student-services-page.js');

const organizationId = '11111111-1111-4111-8111-111111111111';
const operationId = '22222222-2222-4222-8222-222222222222';
const blockId = '33333333-3333-4333-8333-333333333333';
const ada = '44444444-4444-4444-8444-444444444444';
const ben = '55555555-5555-4555-8555-555555555555';
const realFetch = globalThis.fetch;

afterEach(() => {
  cleanup();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const child = (presenceId: string, givenName: string) => ({
  enrollmentId: presenceId,
  personId: presenceId,
  givenName,
  familyName: 'Obi',
  presenceId,
  onSite: true,
  arrivedAt: new Date().toISOString(),
  departure: 'release_required',
});

/** One room with two children; only Ada has an approved adult. */
function serve() {
  const now = Date.now();
  const answers: Record<string, unknown> = {
    '/auth/sessions/current': {
      credential: 'token',
      expiresAt: new Date(now + 3_600_000).toISOString(),
      actor: { personId: 'person' },
      context: { grantId: 'grant' },
      workspace: {
        state: 'resolved',
        organizationId,
        operationId,
        operationIds: [operationId],
        roles: [],
        capabilities: ['write_presence'],
      },
    },
    '/supervision-assignments': {
      items: [
        {
          id: blockId,
          blockId,
          operationId,
          role: 'lead',
          spaceName: 'Room 2',
          startsAt: new Date(now - 60_000).toISOString(),
          endsAt: new Date(now + 60_000).toISOString(),
          assignedAt: new Date(now - 60_000).toISOString(),
          releasedAt: null,
        },
      ],
      nextCursor: null,
    },
    [`/supervision-blocks/${blockId}/presence/roster`]: {
      items: [child(ada, 'Ada'), child(ben, 'Ben')],
      nextCursor: null,
    },
    [`/room-presence/${ada}/release-collectors`]: {
      items: [
        {
          authorizationId: organizationId,
          collectorId: operationId,
          givenName: 'Ngozi',
          familyName: 'Obi',
          relationship: 'Aunt',
        },
      ],
    },
    [`/room-presence/${ben}/release-collectors`]: { items: [] },
  };
  globalThis.fetch = (input, init) => {
    const { pathname } = new URL(new Request(input, init).url);
    const body = answers[pathname.replace('/api/v1', '')];
    return Promise.resolve(
      Response.json(body ?? { items: [] }, body ? {} : { status: 404 }),
    );
  };
}

void test('pickup offers only the adults approved for the chosen child', async () => {
  serve();
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  dom.window.localStorage.setItem(
    'becomuna.app.context',
    JSON.stringify({
      baseUrl: 'https://api.example',
      organizationId,
      operationId,
    }),
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <ApiContextProvider>
        <SessionProvider>
          <MemoryRouter initialEntries={['/student-services']}>
            <StudentServicesPage />
          </MemoryRouter>
        </SessionProvider>
      </ApiContextProvider>,
    );
    await Promise.resolve();
  });
  await waitFor(() => view.getByRole('option', { name: /^Ada Obi · Room 2/ }));
  const children = () => view.getByRole('combobox', { name: /^Child/ });
  assert.equal(view.queryAllByRole('radio').length, 0);
  fireEvent.change(children(), { target: { value: ada } });
  const aunt = await waitFor(() => view.getByRole('radio', { name: /Ngozi/ }));
  assert.match(view.container.textContent ?? '', /Aunt/);
  fireEvent.click(aunt);
  assert.equal((aunt as HTMLInputElement).checked, true);
  // Another child never inherits the adult chosen for the first one.
  fireEvent.change(children(), { target: { value: ben } });
  assert.equal(view.queryByRole('radio', { name: /Ngozi/ }), null);
  await waitFor(() => view.getByText(/^No approved adult on record/));
  fireEvent.change(children(), { target: { value: ada } });
  const again = await waitFor(() => view.getByRole('radio', { name: /Ngozi/ }));
  assert.equal((again as HTMLInputElement).checked, false);
  // People read names, never references.
  assert.ok(!view.container.textContent?.includes(ada));
});
