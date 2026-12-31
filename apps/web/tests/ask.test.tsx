import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import { useState, type ReactNode } from 'react';
import type { AskAnswer, AskReference, AskTurn } from '../src/lib/ask.js';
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
const { createMemoryRouter, RouterProvider, useLocation } =
  await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { clearQueryCache } = await import('../src/lib/query.js');
const { askEvidence, askLimits, askRecordPath } =
  await import('../src/lib/ask.js');
const { AskProvider } = await import('../src/components/ask/ask-provider.js');
const { AskButton, AskPanel } =
  await import('../src/components/ask/ask-panel.js');
const { AskPage } = await import('../src/pages/ask-page.js');
const { AskSettingsPage } = await import('../src/pages/ask-settings-page.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  clearQueryCache();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const ADA = '11111111-0000-4000-8000-000000000000';
const TALK = '22222222-0000-4000-8000-000000000000';

const reference = (change: Partial<AskReference>): AskReference => ({
  source: 'learning',
  kind: 'class',
  id: null,
  title: 'Writing',
  state: null,
  role: null,
  startsAt: null,
  sourceId: null,
  participantId: null,
  personId: null,
  organizationId: null,
  operationId: null,
  classId: null,
  deploymentId: null,
  siteId: null,
  launchId: null,
  ...change,
});
const answer = (change: Partial<AskAnswer> = {}): AskAnswer => ({
  blocks: [
    { kind: 'heading', text: 'This week', records: [] },
    { kind: 'item', text: 'Writing meets on Tuesday.', records: [0] },
  ],
  records: [reference({ id: 'c1', classId: 'c1' })],
  readings: [],
  ...change,
});
const turn = (change: Partial<AskTurn> = {}): AskTurn => ({
  turnId: 't1',
  conversationId: TALK,
  question: 'What is on this week?',
  askedAt: '2026-12-30T12:00:00.000Z',
  state: 'ready',
  failure: null,
  answer: answer(),
  stage: null,
  rating: null,
  ratingReasons: [],
  ratingNote: null,
  ...change,
});

interface Call {
  method: string;
  path: string;
  body: Record<string, unknown>;
}
type Reply = (call: Call) => Response | Promise<Response> | undefined;
const refusal = (status: number, code: string, message: string) =>
  Response.json({ code, message, correlationId: 'ref' }, { status });

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

function Shell({ children }: { children: ReactNode }) {
  const [dock, setDock] = useState<HTMLElement | null>(null);
  return (
    <AskProvider>
      <AskButton />
      {children}
      <div ref={setDock} />
      <AskPanel dock={dock} />
    </AskProvider>
  );
}

function AskPageAt() {
  return useLocation().pathname === '/ask' ? <AskPage /> : null;
}

function open(address: string, shown: ReactNode, reply: Reply) {
  const calls: Call[] = [];
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    if (path.endsWith('/auth/sessions/current'))
      return Response.json({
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
          capabilities: [],
          roles: [],
        },
      });
    const text = await request.text();
    const call = {
      method: request.method,
      path: path.replace('/api/v1', ''),
      body: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
    };
    calls.push(call);
    const own = await reply(call);
    if (own) return own;
    if (call.path === '/me/ask')
      return Response.json({ access: 'adult', available: true });
    return Response.json({ items: [], nextCursor: null });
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
  const asked = () => calls.filter(({ path }) => path === '/me/ask/questions');
  return { view, calls, asked, router };
}

const conversation = (...turns: AskTurn[]) =>
  Response.json({ conversationId: TALK, title: 'This week', turns });

function type(view: ReturnType<typeof render>, text: string) {
  fireEvent.change(view.getByLabelText('Message Ask'), {
    target: { value: text },
  });
  fireEvent.click(view.getByRole('button', { name: 'Send message' }));
}

void test('records open on their own pages, once each', () => {
  assert.equal(
    askRecordPath(reference({ kind: 'assignment', id: 'a1', classId: 'c1' })),
    '/learning/classes/c1?view=assignments&assignment=a1',
  );
  assert.match(
    askRecordPath(reference({ id: 'c1', classId: 'c1' })) ?? '',
    /^\/learning\/classes\/c1/,
  );
  assert.equal(askRecordPath(reference({ kind: 'award' })), undefined);
  assert.equal(
    askRecordPath(reference({ source: 'work', kind: 'not-known' })),
    undefined,
  );
  const record = reference({ id: 'c1', classId: 'c1' });
  assert.equal(
    askEvidence(answer({ records: [record, { ...record }] })).length,
    1,
  );
});

void test('an answer says what it could not take into account', () => {
  assert.equal(askLimits(answer()), undefined);
  assert.equal(
    askLimits(
      answer({
        readings: [
          { source: 'work', state: 'refused', found: 0, partial: false },
          { source: 'calendar', state: 'read', found: 40, partial: true },
        ],
      }),
    ),
    'You do not have access to your work list in this workspace. Ask read only part of your calendar.',
  );
});

void test('the side panel and the full page hold one conversation', async () => {
  const { view, asked, router } = open(
    '/home',
    <Shell>
      <AskPageAt />
    </Shell>,
    ({ path }) =>
      path === '/me/ask/questions'
        ? Response.json(turn())
        : path === `/me/ask/conversations/${TALK}`
          ? conversation(turn())
          : undefined,
  );
  fireEvent.click(await view.findByRole('button', { name: 'Ask' }));
  await view.findByText('What can I help you with?');
  type(view, 'What is on this week?');
  await view.findByText('Writing meets on Tuesday.');
  view.getByRole('link', { name: /Writing/ });
  assert.equal(asked().length, 1);
  assert.equal(asked()[0]?.body['conversationId'], undefined);
  assert.ok(asked()[0]?.body['timeZone']);

  await router.navigate('/ask');
  await waitFor(() =>
    assert.ok(!view.queryByRole('button', { name: 'Close Ask' })),
  );
  await view.findByText('Writing meets on Tuesday.');
  type(view, 'And next week?');
  await waitFor(() => assert.equal(asked().length, 2));
  assert.equal(asked()[1]?.body['conversationId'], TALK);
});

const askPage = (
  <Shell>
    <AskPage />
  </Shell>
);

void test('a lost question is asked again with the same key', async () => {
  let tries = 0;
  const { view, asked } = open('/ask', askPage, ({ path }) => {
    if (path === '/me/ask/questions') {
      tries += 1;
      if (tries === 1) throw new TypeError('Failed to fetch');
      return Response.json(turn());
    }
    return path === `/me/ask/conversations/${TALK}`
      ? conversation(turn())
      : undefined;
  });
  await view.findByText('What can I help you with?');
  type(view, 'What is on this week?');
  fireEvent.click(await view.findByRole('button', { name: 'Ask again' }));
  await view.findByText('Writing meets on Tuesday.');
  assert.equal(asked().length, 2);
  assert.ok(asked()[0]?.body['idempotencyKey']);
  assert.equal(
    asked()[0]?.body['idempotencyKey'],
    asked()[1]?.body['idempotencyKey'],
  );
});

void test('a refused question goes back to be changed', async () => {
  const { view } = open('/ask', askPage, ({ path }) =>
    path === '/me/ask/questions'
      ? refusal(400, 'invalid_request', 'Shorten your question.')
      : undefined,
  );
  await view.findByText('What can I help you with?');
  type(view, 'What is on this week?');
  await view.findByText(/Shorten your question/);
  assert.equal(
    (view.getByLabelText('Message Ask') as HTMLTextAreaElement).value,
    'What is on this week?',
  );
});

void test('an answer that failed for good is a new question', async () => {
  const failed = turn({
    state: 'failed',
    answer: null,
    failure: {
      code: 'unavailable',
      message: 'The AI provider did not answer.',
    },
  });
  const { view, asked } = open('/ask', askPage, ({ path }) =>
    path === '/me/ask/questions'
      ? Response.json(failed)
      : path === '/me/ask/conversations'
        ? Response.json({
            items: [
              {
                conversationId: TALK,
                title: 'This week',
                createdAt: failed.askedAt,
                lastAskedAt: failed.askedAt,
              },
            ],
            nextCursor: null,
          })
        : path === `/me/ask/conversations/${TALK}`
          ? conversation(failed)
          : undefined,
  );
  await view.findByText('What can I help you with?');
  type(view, 'What is on this week?');
  await view.findByText('The AI provider did not answer.');
  fireEvent.click(view.getByRole('button', { name: 'Ask again' }));
  await waitFor(() => assert.equal(asked().length, 2));
  assert.notEqual(
    asked()[0]?.body['idempotencyKey'],
    asked()[1]?.body['idempotencyKey'],
  );
});

void test('an answer is rated down and explained', async () => {
  let rated: Partial<AskTurn> = {};
  let refuse = true;
  const { view, calls } = open('/ask', askPage, ({ path, method, body }) => {
    if (path === '/me/ask/turns/t1/feedback' && method === 'PUT') {
      if (refuse) return refusal(503, 'unavailable', 'Try again soon.');
      rated = {
        rating: body['rating'] as AskTurn['rating'],
        ratingReasons: (body['reasons'] ?? []) as AskTurn['ratingReasons'],
        ratingNote: (body['note'] as string | undefined) ?? null,
      };
      return Response.json(rated);
    }
    return path === '/me/ask/questions'
      ? Response.json(turn())
      : path === `/me/ask/conversations/${TALK}`
        ? conversation(turn(rated))
        : undefined;
  });
  await view.findByText('What can I help you with?');
  type(view, 'What is on this week?');
  const down = await view.findByRole('button', { name: 'Bad answer' });
  fireEvent.click(down);
  await view.findByText(/Your rating was not saved/);
  assert.equal(down.getAttribute('aria-pressed'), 'false');
  refuse = false;
  fireEvent.click(down);
  fireEvent.click(await view.findByLabelText('Something is wrong'));
  fireEvent.change(view.getByLabelText(/Tell us more/), {
    target: { value: 'It meets on Monday.' },
  });
  await waitFor(() => assert.ok(rated.rating));
  const send = view.getByRole('button', { name: 'Send' });
  await waitFor(() => assert.ok(!(send as HTMLButtonElement).disabled));
  fireEvent.click(send);
  await view.findByText(/Thank you/);
  assert.equal(down.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(
    calls.filter(({ method }) => method === 'PUT').map(({ body }) => body),
    [
      { rating: 'down' },
      { rating: 'down' },
      { rating: 'down', reasons: ['wrong'], note: 'It meets on Monday.' },
    ],
  );
});

void test('a question shows what is being done and stops at once', async () => {
  let stopped = false;
  const { view, asked } = open('/ask', askPage, ({ path }) => {
    const halted = turn({ state: 'stopped', answer: null });
    // The provider never comes back: stopping must not wait for it.
    if (path === '/me/ask/questions') return new Promise<Response>(() => {});
    if (path === '/me/ask/current')
      return Response.json({
        turn: { conversationId: TALK, turnId: 't1', stage: 'calendar' },
      });
    if (path === '/me/ask/turns/t1/stop') {
      stopped = true;
      return Response.json(halted);
    }
    return path === `/me/ask/conversations/${TALK}`
      ? conversation(halted)
      : undefined;
  });
  await view.findByText('What can I help you with?');
  type(view, 'What is on this week?');
  await view.findByText('Looking at your calendar…');
  fireEvent.click(view.getByRole('button', { name: 'Stop answering' }));
  await view.findByText('You stopped this answer.');
  assert.ok(stopped);
  fireEvent.click(await view.findByRole('button', { name: 'Ask again' }));
  await waitFor(() => assert.equal(asked().length, 2));
  assert.notEqual(
    asked()[0]?.body['idempotencyKey'],
    asked()[1]?.body['idempotencyKey'],
  );
});

void test('a known minor is not offered Ask', async () => {
  const { view, calls } = open(
    '/home',
    <Shell>
      <p>Home</p>
    </Shell>,
    ({ path }) =>
      path === '/me/ask'
        ? Response.json({ access: 'minor', available: true })
        : undefined,
  );
  await view.findByText('Home');
  await waitFor(() => assert.ok(calls.some(({ path }) => path === '/me/ask')));
  assert.ok(!view.queryByRole('button', { name: 'Ask' }));
});

void test('a missing birth date is asked for once', async () => {
  let saved: unknown;
  const { view } = open('/ask', askPage, ({ path, body }) => {
    if (path === '/me/birth-date') {
      saved = body['birthDate'];
      return Response.json({ birthDate: saved });
    }
    return path === '/me/ask'
      ? Response.json({
          access: saved ? 'adult' : 'birth_date_needed',
          available: true,
        })
      : undefined;
  });
  const field = await view.findByLabelText(/Birth date/);
  assert.ok(!view.queryByLabelText('Message Ask'));
  fireEvent.change(field, { target: { value: '1990-04-02' } });
  fireEvent.submit(field.closest('form')!);
  await view.findByLabelText('Message Ask');
  assert.equal(saved, '1990-04-02');
});

void test('an administrator changes the provider with its own model', async () => {
  let settings = {
    version: 1,
    provider: 'gloo',
    childDetails: true,
    providers: [
      { provider: 'gloo', connected: true, model: 'model-one' },
      { provider: 'anthropic', connected: true, model: 'model-two' },
      { provider: 'openai', connected: false, model: null },
    ],
    changes: [],
  };
  const { view, calls } = open('/platform/ask', <AskSettingsPage />, (call) => {
    if (call.path !== '/platform/ask-settings') return undefined;
    if (call.method === 'PUT')
      settings = { ...settings, version: 2, provider: 'anthropic' };
    return Response.json(settings);
  });
  const provider = await view.findByRole('combobox', { name: /AI provider/ });
  fireEvent.change(provider, { target: { value: 'anthropic' } });
  await waitFor(() =>
    assert.equal(
      (view.getByRole('textbox', { name: /^Model/ }) as HTMLInputElement).value,
      'model-two',
    ),
  );
  fireEvent.click(view.getByRole('button', { name: 'Save settings' }));
  await view.findByText('Ask settings saved.');
  assert.deepEqual(calls.find(({ method }) => method === 'PUT')?.body, {
    expectedVersion: 1,
    provider: 'anthropic',
    childDetails: true,
    models: [{ provider: 'anthropic', model: 'model-two' }],
  });
});
