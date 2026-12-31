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
const { cleanup, fireEvent, render, waitFor } =
  await import('@testing-library/react');
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider } = await import('../src/lib/session.js');
const { LaunchCompletion } =
  await import('../src/components/launch-completion.js');
const { SiteRoomRetirement } =
  await import('../src/components/site-room-retirement.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const id = (digit: number) =>
  `${String(digit).repeat(8)}-1111-4111-8111-111111111111`;
const target = {
  organizationId: id(1),
  operationId: id(2),
  siteId: id(3),
  launchId: id(4),
};
const session = {
  credential: 'token',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  actor: { personId: 'person' },
  context: { grantId: 'grant' },
  workspace: {
    state: 'resolved',
    organizationId: target.organizationId,
    operationIds: [],
    capabilities: [],
  },
};

/** Shows the content to a signed-in person, answering its commands. */
function show(content: ReactNode, answer: { status: number; body: unknown }) {
  const sent: string[] = [];
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    if (request.method !== 'POST')
      return Promise.resolve(Response.json({ message: path }, { status: 404 }));
    sent.push(path);
    return Promise.resolve(
      Response.json(answer.body, { status: answer.status }),
    );
  };
  dom.window.sessionStorage.setItem(
    'becomuna.session',
    JSON.stringify(session),
  );
  const view = render(
    <ApiContextProvider>
      <SessionProvider>
        <MemoryRouter>{content}</MemoryRouter>
      </SessionProvider>
    </ApiContextProvider>,
  );
  return { view, sent };
}

void test('Finishing a launch says what is left, sends the command and reads the launch again', async () => {
  let refreshed = 0;
  const { view, sent } = show(
    <LaunchCompletion
      target={target}
      state="in_progress"
      tasksLeft={2}
      refresh={[
        () => {
          refreshed += 1;
          return Promise.resolve();
        },
      ]}
    />,
    { status: 200, body: { id: target.launchId, state: 'completed' } },
  );
  assert.ok(view.getByText('2 launch tasks are not done yet.'));
  fireEvent.click(view.getByRole('button', { name: 'Finish launch' }));
  await waitFor(() => assert.equal(refreshed, 1));
  assert.deepEqual(sent, [
    `/api/v1/organizations/${target.organizationId}/operations/${target.operationId}/sites/${target.siteId}/launches/${target.launchId}/completion`,
  ]);
});

void test('A finished launch offers site settings and no way to finish it again', () => {
  const { view } = show(
    <LaunchCompletion
      target={target}
      state="completed"
      tasksLeft={0}
      refresh={[]}
    />,
    { status: 500, body: {} },
  );
  assert.equal(view.queryByRole('button'), null);
  assert.equal(
    view.getByRole('link').getAttribute('href'),
    `/organizations/${target.organizationId}/sites/${target.siteId}/settings`,
  );
});

void test('Only rooms in use can be retired, and a refusal says why', async () => {
  const room = (digit: number, name: string, status: string) => ({
    id: id(digit),
    name,
    kind: 'Classroom',
    capacity: '20',
    status,
  });
  const reason =
    'Classes or events still use this room. Move or cancel them first, then retire the room.';
  const { view, sent } = show(
    <SiteRoomRetirement
      organizationId={target.organizationId}
      rooms={[room(5, 'Room 1', 'active'), room(6, 'Old hall', 'retired')]}
      refresh={[]}
    />,
    {
      status: 422,
      body: {
        code: 'invalid_precondition',
        message: reason,
        correlationId: 'test',
      },
    },
  );
  assert.equal(view.queryByRole('button', { name: 'Retire Old hall' }), null);
  fireEvent.click(view.getByRole('button', { name: 'Retire Room 1' }));
  await waitFor(() => assert.ok(view.getByText(reason, { exact: false })));
  assert.deepEqual(sent, [
    `/api/v1/organizations/${target.organizationId}/spaces/${id(5)}/retirement`,
  ]);
});
