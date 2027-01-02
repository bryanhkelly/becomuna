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
const { whoIsAffected } = await import('../src/lib/ask-appointments.js');
const { localDateTimeInput, proposedAppointment, proposedChange } =
  await import('../src/lib/personal-calendar.js');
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

const actions = [
  {
    kind: 'add_appointment',
    button: 'Add appointment',
    confirm: 'It goes on your calendar only when you press Add appointment.',
    canUndo: true,
    missing: [],
  },
  {
    kind: 'move_appointment',
    button: 'Move appointment',
    confirm: 'Nothing changes until you press Move appointment.',
    canUndo: true,
    missing: ['email'],
  },
  {
    kind: 'cancel_appointment',
    button: 'Cancel appointment',
    confirm: 'Nothing changes until you press Cancel appointment.',
    canUndo: false,
    missing: [],
  },
  {
    kind: 'reply_to_invitation',
    button: 'Reply',
    confirm: 'Nothing is answered until you press your reply.',
    canUndo: true,
    missing: [],
  },
];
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
  actions: [],
  ...change,
});
const answer = (change: Partial<AskAnswer> = {}): AskAnswer => ({
  blocks: [
    { kind: 'heading', text: 'This week', records: [] },
    { kind: 'item', text: 'Writing meets on Tuesday.', records: [0] },
  ],
  records: [reference({ id: 'c1', classId: 'c1' })],
  readings: [],
  action: null,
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
      return Response.json({ access: 'adult', available: true, actions });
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

const offered = {
  eventId: '33333333-0000-4000-8000-000000000000',
  title: 'Private meeting',
  startsAt: '2099-01-12T14:00:00.000Z',
  endsAt: '2099-01-12T15:00:00.000Z',
  timeZone: 'America/New_York',
};
const event = (change: object = {}) => ({
  id: offered.eventId,
  title: offered.title,
  state: 'scheduled',
  startsAt: offered.startsAt,
  endsAt: offered.endsAt,
  timezone: offered.timeZone,
  participants: [],
  ...change,
});
const eventPath = `/me/calendar/events/${offered.eventId}`;
const notFound = () => refusal(404, 'not_found', 'The record was not found.');

/** Ask with one answer, and the calendar behind it. */
async function openAnswer(reply: Reply, change: Partial<AskAnswer>) {
  const offering = turn({
    answer: answer({
      blocks: [{ kind: 'paragraph', text: 'Here it is.', records: [] }],
      records: [],
      ...change,
    }),
  });
  const shown = open(
    '/ask',
    askPage,
    (call) =>
      reply(call) ??
      (call.path === '/me/ask/questions'
        ? Response.json(offering)
        : call.path === `/me/ask/conversations/${TALK}`
          ? conversation(offering)
          : undefined),
  );
  await shown.view.findByText('What can I help you with?');
  type(shown.view, 'Something about Monday January 12 at 9am');
  await shown.view.findByText('Here it is.');
  const puts = () => shown.calls.filter(({ method }) => method === 'PUT');
  return { ...shown, puts };
}
const openOffer = (reply: Reply, change: Partial<typeof offered> = {}) =>
  openAnswer(reply, {
    action: {
      kind: 'add_appointment',
      appointment: { ...offered, ...change },
      found: [],
    },
  });

void test('an appointment is added by its button alone, and once', async () => {
  let added = false;
  let lost = true;
  const { view, puts } = await openOffer(({ path, method }) => {
    if (path !== eventPath) return undefined;
    if (method !== 'PUT') return added ? Response.json(event()) : notFound();
    if (lost) {
      lost = false;
      throw new TypeError('Failed to fetch');
    }
    added = true;
    return Response.json(event());
  });
  const button = await view.findByRole('button', { name: 'Add appointment' });
  view.getByText('Monday, January 12, 2099');
  view.getByText(/9:00.AM to 10:00.AM \(1 hour\)/);
  view.getByText('New York time');
  await waitFor(() => assert.ok(!(button as HTMLButtonElement).disabled));
  assert.equal(puts().length, 0);
  fireEvent.click(button);
  fireEvent.click(button);
  await view.findByText(/The appointment was not added/);
  assert.ok(!view.queryByText('This is on your calendar.'));
  assert.equal(puts().length, 1);
  fireEvent.click(view.getByRole('button', { name: 'Add appointment' }));
  await view.findByText('This is on your calendar.');
  assert.ok(!view.queryByRole('button', { name: 'Add appointment' }));
  assert.equal(
    view.getByRole('link', { name: 'Open appointment' }).getAttribute('href'),
    `/calendar/appointments/${offered.eventId}`,
  );
  assert.deepEqual(
    puts().map(({ path, body }) => [path, body]),
    Array(2).fill([
      eventPath,
      {
        title: offered.title,
        startsAt: offered.startsAt,
        endsAt: offered.endsAt,
        timezone: offered.timeZone,
        inviteePersonIds: [],
      },
    ]),
  );
});

void test('an appointment whose saving was not heard back reads as added', async () => {
  let added = false;
  const { view } = await openOffer(({ path, method }) => {
    if (path !== eventPath) return undefined;
    if (method !== 'PUT') return added ? Response.json(event()) : notFound();
    added = true;
    throw new TypeError('Failed to fetch');
  });
  const button = await view.findByRole('button', { name: 'Add appointment' });
  await waitFor(() => assert.ok(!(button as HTMLButtonElement).disabled));
  fireEvent.click(button);
  await view.findByText('This is on your calendar.');
});

void test('an appointment already added, cancelled or unknown is not offered', async () => {
  for (const [reply, words] of [
    [
      () => Response.json(event({ title: 'Moved' })),
      'This is on your calendar.',
    ],
    [
      () => Response.json(event({ state: 'cancelled' })),
      'This was on your calendar and is now cancelled.',
    ],
    [
      () => refusal(503, 'unavailable', 'Try again soon.'),
      /could not check whether this is on your calendar/,
    ],
  ] as const) {
    const { view, puts } = await openOffer(({ path }) =>
      path === eventPath ? reply() : undefined,
    );
    await view.findByText(words);
    assert.ok(!view.queryByRole('button', { name: 'Add appointment' }));
    assert.equal(puts().length, 0);
    cleanup();
    clearQueryCache();
  }
});

void test('changing details opens the form with the same appointment', async () => {
  const { view, router, puts } = await openOffer(({ path }) =>
    path === eventPath ? notFound() : undefined,
  );
  const button = await view.findByRole('button', { name: 'Change details' });
  await waitFor(() => assert.ok(!(button as HTMLButtonElement).disabled));
  fireEvent.click(button);
  const { pathname, search } = router.state.location;
  const start = localDateTimeInput(offered.startsAt);
  assert.equal(pathname, '/calendar/new');
  assert.equal(new URLSearchParams(search).get('start'), start);
  assert.ok(!search.includes('Private'));
  assert.deepEqual(proposedAppointment(router.state.location.state), {
    eventId: offered.eventId,
    title: offered.title,
    end: localDateTimeInput(offered.endsAt),
  });
  assert.equal(proposedAppointment(null), undefined);
  assert.equal(puts().length, 0);
});

void test('a time that has passed is not offered', async () => {
  const { view } = await openOffer(
    ({ path }) => (path === eventPath ? notFound() : undefined),
    {
      startsAt: '2026-01-12T14:00:00.000Z',
      endsAt: '2026-01-12T15:00:00.000Z',
    },
  );
  await view.findByText(/This time has passed/);
  assert.ok(!view.queryByRole('button', { name: 'Add appointment' }));
});

const BO = '44444444-0000-4000-8000-000000000000';
const person = (
  personId: string,
  personName: string,
  role: string,
  responseState = 'accepted',
) => ({
  id: personId,
  personId,
  personName,
  role,
  responseState,
  respondedAt: null,
});
const moved = {
  startsAt: '2099-01-14T20:00:00.000Z',
  endsAt: '2099-01-14T21:00:00.000Z',
};
/** A calendar with one appointment of Ada's that answers as the API does. */
function calendar(change: object = {}, guests: object[] = []) {
  const state = {
    event: event({
      organizerPersonId: ADA,
      participants: [
        person(ADA, 'Ada', 'organizer'),
        person(BO, 'Bo', 'invitee'),
      ],
      ...change,
    }) as Omit<ReturnType<typeof event>, 'participants'> & {
      participants: unknown[];
    },
    guests,
    loseNext: false,
  };
  const commands: Call[] = [];
  const reply: Reply = (call) => {
    const { path, method, body } = call;
    if (path === `/calendar-events/${offered.eventId}/guests`)
      return Response.json({ items: state.guests, nextCursor: null });
    if (path === `${eventPath}/series`) return notFound();
    if (!path.startsWith(eventPath)) return undefined;
    if (method !== 'GET') {
      commands.push(call);
      if (path.endsWith('/change'))
        state.event = {
          ...state.event,
          startsAt: String(body['startsAt']),
          endsAt: String(body['endsAt']),
        };
      if (path.endsWith('/cancellation'))
        state.event = { ...state.event, state: 'cancelled' };
      if (path.endsWith('/response'))
        state.event = {
          ...state.event,
          participants: [
            person(BO, 'Bo', 'organizer'),
            person(ADA, 'Ada', 'invitee', String(body['response'])),
          ],
        };
      if (state.loseNext) {
        state.loseNext = false;
        throw new TypeError('Failed to fetch');
      }
    }
    return Response.json(state.event);
  };
  return { state, commands, reply };
}
const offers = (
  kind: NonNullable<AskAnswer['action']>['kind'],
  change: Partial<NonNullable<AskAnswer['action']>['found'][number]> = {},
): Partial<AskAnswer> => ({
  action: {
    kind,
    appointment: null,
    found: [{ ...offered, to: null, response: null, ...change }],
  },
});
const press = (view: ReturnType<typeof render>, name: string | RegExp) =>
  fireEvent.click(view.getByRole('button', { name }));

void test('a move says whom it affects, happens once and can be moved back', async () => {
  const { state, commands, reply } = calendar({}, [
    { id: 'g', email: 'guest@example.test', emailState: 'sent' },
  ]);
  const { view } = await openAnswer(
    reply,
    offers('move_appointment', { to: moved }),
  );
  const button = await view.findByRole('button', { name: 'Move appointment' });
  view.getByText(/^Now: Monday, January 12, 2099/);
  view.getByText(/^New: Wednesday, January 14, 2099, 3:00.PM/);
  view.getByText('1 person gets a notice in Becomuna and can reply again: Bo.');
  view.getByText(
    'Becomuna can’t send email right now. Tell 1 outside guest yourself: guest@example.test.',
  );
  assert.equal(commands.length, 0);
  // The answer to the first press is lost, though the move went through.
  state.loseNext = true;
  fireEvent.click(button);
  fireEvent.click(button);
  await view.findByText(/appointment is at its new time/);
  assert.equal(commands.length, 1);
  assert.deepEqual(commands[0]?.body, {
    expectedStartsAt: offered.startsAt,
    expectedEndsAt: offered.endsAt,
    title: offered.title,
    ...moved,
  });
  press(view, 'Move it back');
  await view.findByRole('button', { name: 'Move appointment' });
  assert.equal(commands.length, 2);
  assert.equal(state.event.startsAt, offered.startsAt);
});

void test('a move without a new time leads to the calendar form', async () => {
  const { commands, reply } = calendar();
  const { view, router } = await openAnswer(reply, offers('move_appointment'));
  await view.findByRole('button', { name: 'Choose a new time' });
  assert.ok(!view.queryByText(/gets a notice/));
  assert.ok(!view.queryByText(/Nothing changes until/));
  press(view, 'Choose a new time');
  assert.equal(
    router.state.location.pathname,
    `/calendar/personal/${offered.eventId}`,
  );
  assert.equal(commands.length, 0);
});

void test('a change in the meantime stops what was pressed', async () => {
  const { state, commands, reply } = calendar();
  const { view } = await openAnswer(
    reply,
    offers('move_appointment', { to: moved }),
  );
  await view.findByRole('button', { name: 'Move appointment' });
  state.event = { ...state.event, startsAt: '2099-01-12T13:30:00.000Z' };
  press(view, 'Move appointment');
  await view.findByText(/changed just now, so nothing was done/);
  await view.findByText(/8:30.AM/);
  assert.ok(!view.queryByRole('button', { name: 'Move appointment' }));
  assert.equal(commands.length, 0);
  cleanup();
  clearQueryCache();

  // Someone else was invited since: the person sees it before cancelling.
  const other = calendar();
  const cancelling = await openAnswer(
    other.reply,
    offers('cancel_appointment'),
  );
  await cancelling.view.findByText('1 person gets a notice in Becomuna: Bo.');
  other.state.event.participants.push(person('p3', 'Cy', 'invitee'));
  press(cancelling.view, 'Cancel appointment');
  await cancelling.view.findByText(/nothing was done/);
  cancelling.view.getByText('2 people get a notice in Becomuna: Bo, Cy.');
  assert.equal(other.commands.length, 0);
  press(cancelling.view, 'Cancel appointment');
  await cancelling.view.findByText('This appointment is cancelled.');
  assert.equal(other.commands.length, 1);
});

void test('a cancellation says first that it cannot be undone', async () => {
  const { commands, reply } = calendar();
  const { view } = await openAnswer(reply, offers('cancel_appointment'));
  await view.findByText(/This can’t be undone\./);
  press(view, 'Cancel appointment');
  await view.findByText('This appointment is cancelled.');
  assert.ok(!view.queryByRole('button', { name: 'Move it back' }));
  assert.equal(commands.length, 1);
});

void test('an invitee answers and can answer differently', async () => {
  const { commands, reply } = calendar({
    organizerPersonId: BO,
    participants: [
      person(BO, 'Bo', 'organizer'),
      person(ADA, 'Ada', 'invitee', 'invited'),
    ],
  });
  const { view } = await openAnswer(
    reply,
    offers('reply_to_invitation', { response: 'accepted' }),
  );
  await view.findByText(/Bo sees your reply .* No message is sent/);
  press(view, 'Accept');
  await view.findByText(/Your reply is “Accept”/);
  press(view, 'Decline');
  await view.findByText(/Your reply is “Decline”/);
  assert.deepEqual(
    commands.map(({ body }) => body['response']),
    ['accepted', 'declined'],
  );
});

void test('listed appointments lead to the same confirmation without the AI', async () => {
  const { commands, reply } = calendar();
  const mine = reference({
    source: 'calendar',
    kind: 'personal',
    id: offered.eventId,
    title: offered.title,
    startsAt: offered.startsAt,
    actions: ['move_appointment', 'cancel_appointment'],
  });
  const { view, router, asked } = await openAnswer(reply, {
    records: [
      mine,
      reference({ id: 'c1', classId: 'c1' }),
      { ...mine, id: BO, actions: ['reply_to_invitation'] },
    ],
  });
  assert.equal(view.getAllByRole('button', { name: /^Move / }).length, 1);
  view.getByRole('button', { name: /^Accept / });
  view.getByRole('button', { name: /^Decline / });
  press(view, /^Cancel Private meeting/);
  press(view, 'Close');
  press(view, /^Cancel Private meeting/);
  await view.findByText('1 person gets a notice in Becomuna: Bo.');
  assert.equal(commands.length, 0);
  press(view, 'Cancel appointment');
  await view.findByText('This appointment is cancelled.');
  press(view, 'Close');
  press(view, /^Move Private meeting/);
  const { pathname } = router.state.location;
  assert.equal(pathname, `/calendar/personal/${offered.eventId}`);
  assert.deepEqual(proposedChange(router.state.location.state), {
    eventId: offered.eventId,
  });
  assert.equal(asked().length, 1);
  cleanup();
  clearQueryCache();

  // Many stay compact.
  const many = await openAnswer(reply, {
    records: Array.from({ length: 7 }, (_, index) => ({
      ...mine,
      id: `${index}${offered.eventId.slice(1)}`,
    })),
  });
  assert.ok(!many.view.queryByRole('button', { name: /^Cancel / }));
  assert.equal(
    many.view.getAllByRole('button', { name: /^Actions for/ }).length,
    5,
  );
  press(many.view, 'Show all 7 appointments');
  assert.equal(
    many.view.getAllByRole('button', { name: /^Actions for/ }).length,
    7,
  );
});

void test('people who declined and guests who were not emailed are told apart', () => {
  const guest = (email: string, emailState: string) =>
    ({ email, emailState }) as Parameters<typeof whoIsAffected>[2][number];
  const shared = event({
    participants: [
      person(ADA, 'Ada', 'organizer'),
      person(BO, 'Bo', 'invitee', 'declined'),
    ],
  }) as unknown as Parameters<typeof whoIsAffected>[1];
  const guests = [
    guest('sent@example.test', 'sent'),
    guest('queued@example.test', 'queued'),
    guest('lost@example.test', 'not_delivered'),
  ];
  assert.deepEqual(whoIsAffected('cancel_appointment', shared, guests, true), [
    '1 person declined and will not be told: Bo.',
    '1 outside guest gets an email: sent@example.test.',
    '1 outside guest has not been emailed yet and will get no email: queued@example.test.',
    'Email has not reached 1 outside guest. Tell them yourself: lost@example.test.',
  ]);
  assert.match(
    whoIsAffected('move_appointment', shared, guests, true).join(' '),
    /2 outside guests get an email/,
  );
  assert.deepEqual(
    whoIsAffected(
      'cancel_appointment',
      { ...shared, participants: [] },
      [],
      true,
    ),
    ['Nobody else is invited, so nobody is told.'],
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
        ? Response.json({ access: 'minor', available: true, actions })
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
          actions,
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
