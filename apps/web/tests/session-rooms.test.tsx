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
const { MemoryRouter, Route, Routes } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { FacilitatorSessionPage } =
  await import('../src/pages/facilitator-session-page.js');
const { acceptMark, addMark, reportText, connectionLabels } =
  await import('../src/lib/session-rooms.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  dom.window.localStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const id = (digit: number) =>
  `${String(digit).repeat(8)}-1111-4111-8111-111111111111`;
const occurrenceId = id(1);
const at = (minutes: number) =>
  new Date(Date.now() + minutes * 60_000).toISOString();
const session = {
  credential: 'token',
  expiresAt: at(60),
  accountId: id(8),
  actor: { personId: 'person' },
  context: { grantId: 'grant', representedPersonId: id(9) },
  workspace: {
    state: 'resolved',
    organizationId: id(2),
    operationIds: [],
    capabilities: [],
  },
};
const rooms = () => ({
  occurrenceId,
  classId: id(3),
  title: 'First evening',
  state: 'in_progress',
  deliveryMode: 'blended',
  startsAt: at(-10),
  endsAt: at(50),
  timezone: 'America/Los_Angeles',
  readAt: at(0),
  runId: id(4),
  running: true,
  role: 'room',
  teaches: false,
  canPlaceStaff: false,
  learnersShown: true,
  attendanceOpen: true,
  lead: ['Tess Rivers'],
  rooms: [
    {
      spaceId: id(5),
      name: 'South room',
      siteName: 'South campus',
      capacity: 8,
      expected: 1,
      attendanceShown: true,
      marked: 0,
      present: 0,
      staff: [
        {
          id: id(6),
          personId: id(9),
          name: 'Faye Rivers',
          isActor: true,
          lastContactAt: null,
          recentlySeen: false,
        },
      ],
      connection: {
        state: 'connected',
        reportedBy: 'Faye Rivers',
        reportedAt: at(-40),
        old: true,
      },
      equipment: null,
      helpAskedAt: null,
    },
  ],
  learners: [
    {
      classEnrollmentId: id(7),
      participantId: '77777777-2222-4222-8222-222222222222',
      personId: id(8),
      name: 'Bo Rivers',
      spaceId: id(5),
      placed: true,
      canMark: true,
      attendance: null,
    },
  ],
  unnamedLearners: 0,
  updates: [],
  activities: [],
});

function SignedInPage() {
  return useSession().session ? <FacilitatorSessionPage /> : null;
}

function open(answer: (request: Request) => Promise<Response | undefined>) {
  const paths: string[] = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    paths.push(`${request.method} ${pathname}`);
    if (pathname === '/api/v1/auth/sessions/current')
      return Response.json(session);
    return (
      (await answer(request)) ??
      Response.json(
        { code: 'not_found', message: 'Not found.', correlationId: 'test' },
        { status: 404 },
      )
    );
  };
  dom.window.sessionStorage.setItem('becomuna.app.token', session.credential);
  const view = render(
    <ApiContextProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={[`/sessions/${occurrenceId}`]}>
          <Routes>
            <Route path="/sessions/:occurrenceId" element={<SignedInPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ApiContextProvider>,
  );
  return { view, paths };
}

void test('someone who runs a room sees only that room, and marks survive a lost connection', async () => {
  let connected = false;
  const sent: { revisionId: string; state: string }[] = [];
  const { view, paths } = open(async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname.endsWith('/rooms')) return Response.json(rooms());
    if (pathname.endsWith('/room-contact'))
      return Response.json({ occurrenceId });
    if (pathname.endsWith('/attendance') && request.method === 'POST') {
      const body = (await request.json()) as (typeof sent)[number];
      sent.push(body);
      if (!connected) throw new TypeError('fetch failed');
      return Response.json(body);
    }
    return undefined;
  });
  await waitFor(() => assert.ok(view.getByText('South room')));
  assert.ok(view.getByText('Tess Rivers'));
  // An old report never reads as the state now.
  assert.ok(view.getByText(/Nothing since, so this may have changed/));
  assert.ok(view.getByText('Nobody has reported this yet'));
  assert.equal(view.queryByText('Open instructional session'), null);
  assert.ok(!paths.some((path) => path.endsWith('/participants')));

  fireEvent.click(view.getByRole('button', { name: 'Late' }));
  await waitFor(() =>
    assert.ok(view.getByText(/1 attendance mark is waiting to be sent/)),
  );
  assert.ok(view.getByText('Late, waiting to be sent'));
  // Kept on the device by record id, without a name.
  const storage = dom.window.localStorage;
  const kept = Array.from({ length: storage.length }, (_, index) =>
    storage.getItem(storage.key(index) ?? ''),
  ).join();
  assert.ok(kept.includes('77777777-2222'));
  assert.ok(!kept.includes('Bo Rivers'));

  connected = true;
  act(() => {
    dom.window.dispatchEvent(new dom.window.Event('online'));
  });
  await waitFor(() =>
    assert.equal(view.queryByText(/waiting to be sent/), null),
  );
  assert.equal(sent.length, 2);
  assert.equal(sent[0]?.revisionId, sent[1]?.revisionId);
});

void test('a refused mark says so and is not sent again by itself', async () => {
  const { view } = open((request) => {
    const { pathname } = new URL(request.url);
    return Promise.resolve(
      pathname.endsWith('/rooms')
        ? Response.json(rooms())
        : pathname.endsWith('/attendance') && request.method === 'POST'
          ? Response.json(
              {
                code: 'conflict',
                message: 'Someone else already marked this learner.',
                correlationId: 'test',
              },
              { status: 409 },
            )
          : undefined,
    );
  });
  await waitFor(() => assert.ok(view.getByText('South room')));
  fireEvent.click(view.getByRole('button', { name: 'Present' }));
  await waitFor(() =>
    assert.ok(view.getByText(/Marked Present, but this was not saved/)),
  );
  assert.ok(view.getByText('Not marked'));
  assert.equal(view.queryByText(/waiting to be sent/), null);
});

void test('whoever schedules the class puts a substitute in place and is asked about a booking', async () => {
  const sent: Record<string, unknown>[] = [];
  const { view } = open(async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname.endsWith('/rooms'))
      return Response.json({
        ...rooms(),
        role: 'lead',
        canPlaceStaff: true,
        rooms: [],
        learners: [],
      });
    if (pathname.endsWith('/teaching-staff'))
      return Response.json({
        items: [
          {
            personId: id(3),
            name: 'Tess Rivers',
            role: 'teacher',
            inPlaceOf: null,
            arrangedAt: null,
            canReplace: true,
          },
        ],
      });
    if (pathname.endsWith('/substitute-choices'))
      return Response.json({
        items: [{ personId: id(4), name: 'Remy Rivers', busy: true }],
        complete: true,
      });
    if (pathname.endsWith('/substitutions')) {
      const body = (await request.json()) as Record<string, unknown>;
      sent.push(body);
      return Response.json({ substitutionId: body['substitutionId'] });
    }
    return undefined;
  });
  fireEvent.click(
    await view.findByRole('button', {
      name: 'Find a substitute for Tess Rivers',
    }),
  );
  await view.findByText('Remy Rivers (booked at this time)');
  fireEvent.change(view.getByLabelText(/^Who teaches in place of/), {
    target: { value: id(4) },
  });
  fireEvent.change(view.getByLabelText(/^Reason/), {
    target: { value: 'Away' },
  });
  const save = view.getByRole('button', {
    name: 'Put the substitute in place',
  });
  assert.ok(save.hasAttribute('disabled'));
  fireEvent.click(view.getByLabelText(/is booked for something else then/));
  fireEvent.click(save);
  await waitFor(() => assert.ok(view.getByText('The substitute is in place.')));
  assert.equal(sent[0]?.['incomingId'], id(4));
  assert.equal(sent[0]?.['acceptBusy'], true);
});

void test('a teacher records a session that took place without a connection', async () => {
  const sent: Record<string, unknown>[] = [];
  const session = {
    ...rooms(),
    role: 'lead',
    teaches: true,
    state: 'scheduled',
    deliveryMode: 'blended',
    runId: null,
    running: false,
    startsAt: at(-120),
    endsAt: at(-60),
  };
  const { view } = open(async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname.endsWith('/rooms')) return Response.json(session);
    if (pathname.endsWith('/facilitated-sessions'))
      return Response.json({
        items: [
          {
            id: occurrenceId,
            classId: session.classId,
            runId: null,
            state: 'scheduled',
            title: session.title,
            startsAt: session.startsAt,
            endsAt: session.endsAt,
            actualStart: null,
            actualEnd: null,
            operationId: id(20),
            siteId: null,
          },
        ],
        nextAfter: null,
      });
    if (pathname.endsWith('/held-record')) {
      const body = (await request.json()) as Record<string, unknown>;
      sent.push(body);
      return Response.json({ runId: body['runId'] });
    }
    return undefined;
  });
  const save = await view.findByRole('button', {
    name: 'Record that it took place',
  });
  assert.ok(save.hasAttribute('disabled'));
  fireEvent.change(view.getByLabelText(/^Why it was not opened/), {
    target: { value: 'The internet was down.' },
  });
  fireEvent.click(save);
  await waitFor(() => assert.equal(sent.length, 1));
  // The planned times are offered, to the minute.
  const minute = (value: unknown) => String(value).slice(0, 16);
  assert.equal(minute(sent[0]?.['startedAt']), minute(session.startsAt));
  assert.equal(minute(sent[0]?.['endedAt']), minute(session.endsAt));
});

void test('changing a mark that may have arrived follows it instead of replacing it', () => {
  const first = {
    participantId: 'p',
    revisionId: 'one',
    expectedHead: null,
    state: 'present' as const,
  };
  const second = { ...first, revisionId: 'two', state: 'absent' as const, explanation: 'Sick' };
  assert.deepEqual(addMark([first], second), [second]);
  const changed = addMark([{ ...first, tried: true }], second);
  assert.deepEqual(changed, [{ ...first, tried: true, next: { state: 'absent', explanation: 'Sick' } }]);
  assert.deepEqual(
    acceptMark(changed, 'one', () => 'three'),
    [
      {
        participantId: 'p',
        revisionId: 'three',
        expectedHead: 'one',
        state: 'absent',
        explanation: 'Sick',
      },
    ],
  );
  assert.deepEqual(addMark(changed, { ...first, revisionId: 'four' }), [
    { ...first, tried: true },
  ]);
});

void test('a report names who said it and when', () => {
  assert.match(
    reportText(
      {
        state: 'lost',
        reportedBy: 'Faye Rivers',
        reportedAt: at(0),
        old: false,
      },
      connectionLabels,
    ),
    /^Connection lost at .+, said Faye Rivers$/,
  );
});
