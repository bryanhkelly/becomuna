import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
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
const { ReuseAssignment } =
  await import('../src/components/reuse-assignment.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const HERE = '22222222-2222-4222-8222-222222222222';
const THERE = '33333333-3333-4333-8333-333333333333';

function open(classes: { id: string; title: string }[]) {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  const added: string[] = [];
  const asked: string[] = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    asked.push(path);
    if (path.endsWith('/auth/sessions/current'))
      return Response.json({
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
      });
    if (request.method === 'POST') {
      sent.push({
        path,
        body: (await request.json()) as Record<string, unknown>,
      });
      return Response.json(
        { assignmentId: 'copy', revisionId: 'revision' },
        { status: 201 },
      );
    }
    if (path.endsWith('/teaching-classes'))
      return Response.json({ items: classes, nextCursor: null });
    return Response.json({
      items: [
        {
          assignmentId: 'old',
          title: 'Air journal',
          instructions: 'Write a week.',
          state: 'published',
          files: [{ assetId: 'file' }],
        },
        {
          assignmentId: 'gone',
          title: 'Withdrawn work',
          instructions: 'No.',
          state: 'withdrawn',
          files: [],
        },
      ],
      nextCursor: null,
    });
  };
  const view = render(
    <MemoryRouter>
      <ApiContextProvider>
        <SessionProvider>
          <ReuseAssignment
            classId={HERE}
            onAdded={(id) => {
              added.push(id);
              return Promise.resolve();
            }}
          />
        </SessionProvider>
      </ApiContextProvider>
    </MemoryRouter>,
  );
  return { view, sent, added, asked };
}

void test('an assignment of another class becomes a draft here', async () => {
  const { view, sent, added } = open([
    { id: HERE, title: 'This class' },
    { id: THERE, title: 'Last spring' },
  ]);
  const select = await view.findByRole('combobox', {
    name: /Another class you teach/,
  });
  assert.ok(!view.queryByText('This class'));
  fireEvent.change(select, { target: { value: THERE } });
  assert.ok(await view.findByText('1 file to add again'));
  assert.ok(!view.queryByText('Withdrawn work'));
  fireEvent.click(view.getByRole('button', { name: 'Use Air journal here' }));
  await waitFor(() => assert.deepEqual(added, ['copy']));
  assert.equal(sent[0]?.path, `/api/v1/classes/${HERE}/assignments`);
  assert.deepEqual(
    { ...sent[0].body, idempotencyKey: undefined },
    {
      title: 'Air journal',
      instructions: 'Write a week.',
      dueAt: null,
      idempotencyKey: undefined,
    },
  );
});

void test('nothing is offered to someone who teaches one class', async () => {
  const { view, asked } = open([{ id: HERE, title: 'This class' }]);
  await waitFor(() => assert.ok(asked.includes('/api/v1/teaching-classes')));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.ok(!view.queryByText('Use an assignment again'));
});
