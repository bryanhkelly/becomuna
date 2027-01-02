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
const { cleanup, fireEvent, render, waitFor, within } =
  await import('@testing-library/react');
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { clearQueryCache } = await import('../src/lib/query.js');
const { RecordSharing } = await import('../src/components/record-sharing.js');
const { OnlineClassPanel } =
  await import('../src/components/online-class-panel.js');
const { ClassroomConnectPage } =
  await import('../src/pages/classroom-connect-page.js');

const { ClassSessionMeeting } =
  await import('../src/components/class-session-meeting.js');
const { ClassroomDisplayPage } =
  await import('../src/pages/classroom-display-page.js');
const { Route, Routes } = await import('react-router-dom');
const { teacherTools } =
  await import('../src/components/teacher-class-room.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  clearQueryCache();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const id = (digit: number) =>
  `${String(digit).repeat(8)}-0000-4000-8000-000000000000`;
const [ADA, CLASS, PLACEMENT, TEACHER, GRANT, RUN, SESSION] = [
  id(1),
  id(2),
  id(3),
  id(4),
  id(5),
  id(6),
  id(7),
] as const;
/** The connection the API names, whatever id the page asked for. */
const CONNECTION = '99999999-0000-4000-8000-000000000001';
const hours = (count: number) =>
  new Date(Date.now() + count * 3_600_000).toISOString();

type Handler = (body: Record<string, unknown>) => Response;
const problem = (status: number, code: string) =>
  Response.json(
    { code, message: 'Not available.', correlationId: 'ref' },
    { status },
  );

/** Pages open once the session is known. */
function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

/** Shows a screen signed in as Ada, answering these requests. */
function open(
  screen: ReactNode,
  handlers: Record<string, Handler>,
  path = '/',
) {
  const calls: { key: string; body: Record<string, unknown> }[] = [];
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const key = `${request.method} ${new URL(request.url).pathname.replace('/api/v1', '')}`;
    if (key.endsWith('/auth/sessions/current'))
      return Response.json({
        credential: 'token',
        expiresAt: hours(1),
        actor: { personId: ADA },
        context: {
          grantId: 'grant',
          grantKind: 'self',
          representedPersonId: ADA,
        },
        workspace: {
          state: 'resolved',
          organizationId: id(8),
          operationIds: [],
          capabilities: [],
        },
      });
    const body = request.body
      ? ((await request.json()) as Record<string, unknown>)
      : {};
    calls.push({ key, body });
    return (
      handlers[key]?.(body) ?? Response.json({ items: [], nextCursor: null })
    );
  };
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <ApiContextProvider>
        <SessionProvider>
          <SignedIn>{screen}</SignedIn>
        </SessionProvider>
      </ApiContextProvider>
    </MemoryRouter>,
  );
  return { view, calls };
}

const share = (state: 'active' | 'expired' | 'revoked') => ({
  grantId: GRANT,
  classId: CLASS,
  classTitle: 'Algebra',
  granteeId: TEACHER,
  granteeName: 'Tia Teacher',
  validFrom: hours(-48),
  validTo: hours(state === 'expired' ? -1 : 48),
  revokedAt: state === 'revoked' ? hours(-1) : null,
  state,
});
const option = {
  classEnrollmentId: PLACEMENT,
  classId: CLASS,
  classTitle: 'Algebra',
  granteeId: TEACHER,
  granteeName: 'Tia Teacher',
  latestValidTo: hours(72),
};
const optionsKey = `GET /learners/${ADA}/record-share-options`;
const sharingReads = {
  [optionsKey]: () => Response.json({ items: [option] }),
};
const listKey = `GET /learners/${ADA}/record-shares`;

void test('a learner shares with a teacher until a time, then takes it back', async () => {
  let shares: ReturnType<typeof share>[] = [];
  const { view, calls } = open(<RecordSharing learnerId={ADA} />, {
    ...sharingReads,
    [listKey]: () => Response.json({ items: shares }),
    [optionsKey]: () =>
      Response.json({
        items: shares.some((item) => item.state === 'active') ? [] : [option],
      }),
    [`POST /class-enrollments/${PLACEMENT}/record-shares`]: () => {
      const made = share('active');
      shares = [made];
      return Response.json(made);
    },
    [`POST /learner-record-shares/${GRANT}/revocation`]: () => {
      shares = [share('revoked')];
      return Response.json({ grantId: GRANT, revokedAt: hours(0) });
    },
  });
  await view.findByText('Not shared with anyone');
  fireEvent.change(await view.findByLabelText(/^Teacher/), {
    target: { value: `${PLACEMENT}:${TEACHER}` },
  });
  const until = view.getByLabelText(/^Share until/);
  fireEvent.change(until, { target: { value: '2020-01-01T09:00' } });
  fireEvent.click(view.getByRole('button', { name: 'Share record' }));
  await view.findByText('Choose a date still to come.');
  assert.equal(calls.filter((call) => call.key.startsWith('POST')).length, 0);

  // Later than this teacher's time in the class allows.
  fireEvent.change(until, { target: { value: hours(200).slice(0, 16) } });
  fireEvent.click(view.getByRole('button', { name: 'Share record' }));
  await view.findByText(/Choose a time no later than/);
  assert.equal(calls.filter((call) => call.key.startsWith('POST')).length, 0);

  fireEvent.change(until, { target: { value: hours(48).slice(0, 16) } });
  fireEvent.click(view.getByRole('button', { name: 'Share record' }));
  const takeBack = await view.findByRole('button', {
    name: 'Take back access from Tia Teacher, Algebra',
  });
  assert.equal(
    calls.find(
      (call) =>
        call.key.endsWith('/record-shares') && call.key.startsWith('POST'),
    )?.body['granteeId'],
    TEACHER,
  );
  assert.ok(view.getByText(/ · Ends /));

  fireEvent.click(takeBack);
  fireEvent.click(await view.findByRole('button', { name: 'Take back' }));
  await view.findByText('Taken back');
  await view.findByRole('button', { name: 'Share record' });
  assert.equal(view.queryByRole('button', { name: /^Take back access/ }), null);
});

void test('an expired share has ended and cannot be taken back', async () => {
  const { view } = open(<RecordSharing learnerId={ADA} />, {
    ...sharingReads,
    [listKey]: () => Response.json({ items: [share('expired')] }),
  });
  await view.findByText('Ended');
  assert.equal(view.queryByRole('button', { name: /^Take back/ }), null);
  assert.ok(await view.findByRole('button', { name: 'Share record' }));
});

void test('someone the API refuses sees no sharing controls', async () => {
  const { view } = open(<RecordSharing learnerId={ADA} childName="Theo" />, {
    ...sharingReads,
    [listKey]: () => problem(404, 'not_found'),
    [optionsKey]: () => problem(404, 'not_found'),
  });
  await view.findByText(/Not available/);
  assert.equal(view.queryByRole('button', { name: 'Share record' }), null);
});

const question = {
  id: id(5),
  title: 'What do you do before you measure?',
  body: 'What do you do before you measure?',
  options: ['Rest first', 'Drink coffee'],
  pollResults: [],
  releasedAt: hours(-1),
  closedAt: null,
  resultsShown: false,
  responseId: null,
  responseCount: null,
};

const session = {
  id: SESSION,
  title: 'Live algebra',
  deliveryMode: 'online_live',
  state: 'in_progress',
  startsAt: hours(-1),
  endsAt: hours(1),
};
const onlineRun = (connectionId: string | null = null) => ({
  [`GET /class-sessions/${SESSION}/online-run`]: () =>
    Response.json({
      run: { runId: RUN, deliveryMode: 'online_live', connectionId },
    }),
});
const noRun = {
  [`GET /class-sessions/${SESSION}/online-run`]: () =>
    Response.json({ run: null }),
};
const meeting = (meetingKind: string, canJoin: boolean) => ({
  ...noRun,
  [`GET /class-sessions/${SESSION}/meeting`]: () =>
    Response.json({
      occurrenceId: SESSION,
      meetingKind,
      canJoin,
      canManage: false,
      nativeAvailable: true,
    }),
});

void test('Join class leads to the live class, else to its room, else says so', async () => {
  let opened = 0;
  const panel = (
    <OnlineClassPanel sessions={[session]} onOpenRoom={() => (opened += 1)} />
  );
  const live = open(panel, { ...meeting('native', true), ...onlineRun() }).view;
  assert.equal(
    (await live.findByRole('link', { name: 'Join class' })).getAttribute(
      'href',
    ),
    `/learning/classroom-connect?run=${RUN}`,
  );
  // The live class holds the video, so there is no second way in.
  assert.equal(live.queryByRole('button', { name: 'Open video' }), null);
  assert.equal(opened, 0);
  cleanup();
  clearQueryCache();

  const ready = open(panel, meeting('native', true)).view;
  fireEvent.click(await ready.findByRole('button', { name: 'Join class' }));
  assert.equal(opened, 1);
  cleanup();
  clearQueryCache();

  const closed = open(panel, meeting('none', false)).view;
  await closed.findByText(/nothing online you can join yet/);
  assert.equal(closed.queryByRole('button', { name: 'Join class' }), null);
  assert.equal(closed.queryByRole('link', { name: 'Join class' }), null);
  cleanup();

  const upcoming = open(
    <OnlineClassPanel
      sessions={[
        {
          ...session,
          state: 'scheduled',
          startsAt: hours(1),
          endsAt: hours(2),
        },
      ]}
      onOpenRoom={() => undefined}
    />,
    {},
  );
  await upcoming.view.findByText(/^Starts /);
  assert.equal(
    upcoming.calls.some((call) => /meeting|online-run/.test(call.key)),
    false,
  );
});

void test('an enrolled learner joins a running online class without a code', async () => {
  let connectionId: string | null = null;
  let refuse = true;
  let handRaisedAt: string | null = null;
  let answered: string | null = null;
  const { view, calls } = open(
    <ClassroomConnectPage />,
    {
      [`GET /class-runs/${RUN}/classroom`]: () =>
        Response.json({
          role: 'learner',
          runId: RUN,
          occurrenceId: SESSION,
          classId: CLASS,
          state: 'running',
          participantId: id(9),
          connectionId,
          handRaisedAt,
          raisedHands: [],
          planned: [],
          connections: [],
          media: [],
          sites: [],
          activities: [{ ...question, responseId: answered }],
          playback: null,
        }),
      ...onlineRun(),
      [`GET /class-sessions/${SESSION}/meeting`]: () =>
        Response.json({
          occurrenceId: SESSION,
          meetingKind: 'none',
          canJoin: false,
          canManage: false,
          nativeAvailable: true,
        }),
      [`PUT /session-device-connections/${CONNECTION}/hand`]: (body) => {
        handRaisedAt = body['raised'] ? hours(0) : null;
        return Response.json({ connectionId: CONNECTION });
      },
      [`POST /activity-releases/${question.id}/responses`]: () => {
        answered = id(4);
        return Response.json({ responseId: answered });
      },
      [`POST /session-device-connections/${CONNECTION}/heartbeat`]: () =>
        Response.json({ connectionId: CONNECTION }),
      [`POST /class-runs/${RUN}/online-connections`]: (body) => {
        if (refuse) {
          refuse = false;
          return problem(503, 'unavailable');
        }
        assert.ok(body['connectionId']);
        connectionId = CONNECTION;
        return Response.json({
          connectionId,
          runId: RUN,
          participantId: id(9),
          state: 'connected',
        });
      },
    },
    `/learning/classroom-connect?run=${RUN}`,
  );
  fireEvent.click(await view.findByRole('button', { name: 'Join class' }));
  await view.findByText(/could not be joined/);
  await waitFor(() =>
    assert.equal(
      view.getByRole('button', { name: 'Join class' }).hasAttribute('disabled'),
      false,
    ),
  );
  fireEvent.click(view.getByRole('button', { name: 'Join class' }));
  await view.findByText('You are connected to the classroom.');
  await view.findByText('Recent device contact confirmed.');
  const joins = calls.filter((call) =>
    call.key.endsWith('/online-connections'),
  );
  assert.equal(joins.length, 2);
  assert.deepEqual(joins[0]?.body, joins[1]?.body);

  // Joining opens the class itself: the question, a hand and messages.
  const room = within(
    await within(document.body).findByRole('dialog', { name: 'Live class' }),
  );
  const send = await room.findByRole('button', { name: 'Send answer' });
  fireEvent.click(send);
  await room.findByText('Give an answer first.');
  fireEvent.click(room.getByRole('radio', { name: 'Rest first' }));
  await waitFor(() => assert.equal(send.hasAttribute('disabled'), false));
  fireEvent.click(send);
  await room.findByRole('button', { name: 'Answer sent' });
  const response = calls.find((call) => call.key.endsWith('/responses'));
  assert.deepEqual(response?.body['response'], { answer: 'Rest first' });
  fireEvent.click(room.getByRole('button', { name: 'Raise hand' }));
  await room.findByRole('button', { name: 'Lower hand' });
  assert.ok(room.getByRole('button', { name: 'Chat' }));
  assert.equal(room.queryByRole('button', { name: /microphone/ }), null);
});

void test('a teacher shows, asks, lowers hands and marks attendance inside the class', async () => {
  const state = {
    runId: RUN,
    occurrenceId: SESSION,
    classId: CLASS,
    state: 'running',
    role: 'facilitator',
    participantId: null,
    connectionId: null,
    handRaisedAt: null,
    raisedHands: [
      {
        connectionId: CONNECTION,
        name: 'Ana Reyes',
        mediaIdentity: null,
        raisedAt: hours(0),
      },
    ],
    planned: [
      {
        sessionActivityId: id(3),
        title: 'My health plan',
        kind: 'assignment',
        instructions: 'Write one goal.',
        assetId: null,
        releasedAt: null,
      },
    ],
    openConnectionCount: 1,
    pairingExpiresAt: null,
    connections: [],
    media: [],
    playback: null,
    sites: [],
    activities: [{ ...question, responseCount: 2 }],
  };
  let ended = false;
  const person = { id: id(9), givenName: 'Ruth', familyName: 'Simmons' };
  const ok = () => Response.json({});
  const { calls } = open(
    <ClassSessionMeeting
      occurrenceId={SESSION}
      title="Community Health"
      tools={teacherTools({
        state,
        attendance: {
          people: [person],
          recorded: new Map(),
          runId: RUN,
          refresh: () => Promise.resolve(),
        },
        current: true,
        openNow: false,
        ending: false,
        refresh: () => Promise.resolve(),
        onEnd: () => {
          ended = true;
        },
      })}
    />,
    {
      ...meeting('none', false),
      [`POST /class-runs/${RUN}/activities`]: (body) =>
        Response.json({ releaseId: body['releaseId'] }),
      [`POST /activity-releases/${question.id}/close`]: ok,
      [`PUT /activity-releases/${question.id}/results`]: ok,
      [`PUT /session-device-connections/${CONNECTION}/hand`]: ok,
      [`POST /session-participants/${person.id}/attendance`]: ok,
    },
  );
  fireEvent.click(
    await within(document.body).findByRole('button', { name: 'Open class' }),
  );
  const room = within(
    await within(document.body).findByRole('dialog', {
      name: 'Community Health',
    }),
  );
  await room.findByText('2 of 1 people have answered');
  const sent = async (key: string) => {
    await waitFor(() => assert.ok(calls.some((call) => call.key === key)));
    const call = calls.find((item) => item.key === key);
    return call?.body ?? {};
  };
  const press = async (name: string) => {
    const button = await room.findByRole('button', { name });
    await waitFor(() => assert.equal(button.hasAttribute('disabled'), false));
    fireEvent.click(button);
  };
  await press('Show results');
  assert.deepEqual(
    await sent(`PUT /activity-releases/${question.id}/results`),
    {
      shown: true,
    },
  );
  await press('Lower hand of Ana Reyes');
  assert.deepEqual(
    await sent(`PUT /session-device-connections/${CONNECTION}/hand`),
    { raised: false },
  );
  await press('Show My health plan');
  const shown = await sent(`POST /class-runs/${RUN}/activities`);
  assert.equal(shown['sessionActivityId'], id(3));
  assert.deepEqual(shown['prompt'], {
    title: 'My health plan',
    body: 'Write one goal.',
  });
  // Everyone looks at one thing at a time.
  await sent(`POST /activity-releases/${question.id}/close`);

  await press('Attendance');
  await press('Absent');
  await press('Save attendance');
  await room.findByText('An absence needs a reason.');
  assert.equal(calls.filter((c) => c.key.endsWith('/attendance')).length, 0);
  fireEvent.change(room.getByRole('textbox', { name: /Reason for Ruth/ }), {
    target: { value: 'Called ahead' },
  });
  await press('Save attendance');
  const mark = await sent(`POST /session-participants/${person.id}/attendance`);
  assert.equal(mark['state'], 'absent');
  assert.equal(mark['explanation'], 'Called ahead');
  assert.equal(mark['runId'], RUN);
  await room.findByText('Attendance saved.');

  await press('Activities, 1 new');
  await press('End class');
  assert.equal(ended, false);
  await press('End for everyone');
  assert.equal(ended, true);
});

void test('the room screen shows the class and its question, without controls', async () => {
  const { view, calls } = open(
    <Routes>
      <Route
        path="/classroom/display/:runId"
        element={<ClassroomDisplayPage />}
      />
    </Routes>,
    {
      ...meeting('none', false),
      [`GET /class-sessions/${SESSION}`]: () => Response.json(session),
      [`GET /class-runs/${RUN}/classroom`]: () =>
        Response.json({
          role: 'facilitator',
          runId: RUN,
          occurrenceId: SESSION,
          classId: CLASS,
          state: 'running',
          raisedHands: [],
          planned: [],
          connections: [],
          media: [],
          sites: [],
          activities: [question],
          playback: null,
        }),
    },
    `/classroom/display/${RUN}`,
  );
  assert.ok(view);
  const screen = within(
    await within(document.body).findByRole('dialog', { name: 'Live algebra' }),
  );
  await screen.findByRole('heading', { name: question.title });
  await screen.findByText('Rest first');
  assert.equal(screen.queryByRole('button', { name: 'Send answer' }), null);
  // Without Becomuna video there is nothing to watch, so it never asks.
  assert.equal(
    calls.some((call) => call.key.endsWith('/native-media-join')),
    false,
  );
});
