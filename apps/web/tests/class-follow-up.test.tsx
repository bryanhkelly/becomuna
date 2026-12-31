import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import type { LearnerProgress } from '../src/lib/class-follow-up.js';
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
const { cleanup, fireEvent, render, waitFor } =
  await import('@testing-library/react');
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider } = await import('../src/lib/session.js');
const { ClassAtAGlance, ClassFollowUp } =
  await import('../src/components/class-follow-up.js');
const {
  adjustmentText,
  attentionReasons,
  byAttention,
  catchUpMessage,
  catchUpSteps,
} = await import('../src/lib/class-follow-up.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const CLASS = '22222222-2222-4222-8222-222222222222';
const now = Date.now();
const daysAgo = (days: number) =>
  new Date(now - days * 86_400_000).toISOString();

const steady: LearnerProgress = {
  classEnrollmentId: '33333333-3333-4333-8333-333333333333',
  personId: '44444444-4444-4444-8444-444444444444',
  givenName: 'Dana',
  familyName: 'Alder',
  startsAt: daysAgo(40),
  openWork: [],
  openCount: 0,
  overdueCount: 0,
  toMarkCount: 0,
  gradePercentage: null,
  gradeLabel: null,
  activityCount: 4,
  completedActivityCount: 2,
  nextActivity: null,
  recordedSessions: 5,
  missedSessions: 1,
  missed: [],
  lastActiveAt: daysAgo(1),
  extraDays: 0,
  adjustments: [],
  adjustmentRevision: 0,
  lastFollowUpAt: null,
  checkOn: null,
  checkDue: false,
};
const behind: LearnerProgress = {
  ...steady,
  classEnrollmentId: '55555555-5555-4555-8555-555555555555',
  personId: '66666666-6666-4666-8666-666666666666',
  givenName: 'Eli',
  familyName: 'Rivers',
  openWork: [
    {
      assignmentId: '77777777-7777-4777-8777-777777777777',
      evaluationId: '88888888-8888-4888-8888-888888888888',
      title: 'Air journal',
      need: 'missing',
      overdue: true,
      dueAt: daysAgo(3),
    },
  ],
  openCount: 1,
  overdueCount: 1,
  toMarkCount: 2,
  nextActivity: {
    activityId: '99999999-9999-4999-8999-999999999999',
    title: 'Read this first',
    lessonTitle: 'Listening',
  },
  missedSessions: 2,
  lastActiveAt: daysAgo(20),
};

void test('the reasons a learner needs their teacher come from what is known', () => {
  assert.deepEqual(attentionReasons(steady, now), []);
  assert.deepEqual(attentionReasons(behind, now), [
    '1 assignment overdue',
    'Missed 2 of 5 sessions',
    'Nothing for 20 days',
  ]);
  // Records that are not open to the teacher never count against the learner.
  assert.deepEqual(
    attentionReasons(
      {
        ...steady,
        activityCount: null,
        recordedSessions: null,
        missedSessions: null,
        lastActiveAt: null,
      },
      now,
    ),
    [],
  );
  assert.deepEqual(
    byAttention([steady, behind], now).map((item) => item.givenName),
    ['Eli', 'Dana'],
  );
  const check = { ...steady, checkOn: '2026-12-01', checkDue: true };
  assert.equal(byAttention([behind, check], now)[0], check);
});

void test('catching up starts with late work and goes on with the next lesson', () => {
  assert.deepEqual(catchUpSteps(behind), [
    'Finish Air journal, which is late',
    'Go on with Read this first in Listening',
  ]);
  assert.match(catchUpMessage(behind), /^Hi Eli,\n\n.*\n1\. Finish Air/);
  assert.deepEqual(catchUpSteps(steady), []);
  assert.equal(
    adjustmentText({ extraDays: 1, adjustments: ['breaks'] }),
    '1 extra day, Breaks',
  );
});

function open(ui: React.ReactNode) {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    if (path.endsWith('/auth/sessions/current'))
      return Response.json({
        credential: 'token',
        expiresAt: new Date(now + 3_600_000).toISOString(),
        actor: { personId: 'person' },
        context: { grantId: 'grant' },
        workspace: {
          state: 'resolved',
          organizationId: '11111111-1111-4111-8111-111111111111',
          operationIds: [],
          capabilities: [],
        },
      });
    if (request.method !== 'GET') {
      sent.push({
        path,
        body: (await request.json()) as Record<string, unknown>,
      });
      return Response.json({ threadId: 'thread', followUpId: 'follow-up' });
    }
    if (path.endsWith('/learner-progress'))
      return Response.json({ items: [steady, behind], nextCursor: null });
    return Response.json({ items: [], nextCursor: null });
  };
  return {
    sent,
    view: render(
      <MemoryRouter>
        <ApiContextProvider>
          <SessionProvider>{ui}</SessionProvider>
        </ApiContextProvider>
      </MemoryRouter>,
    ),
  };
}

void test('the class page says what waits for its teacher', async () => {
  const { view } = open(<ClassAtAGlance classId={CLASS} />);
  assert.ok(await view.findByText('2 to mark'));
  assert.ok(view.getByText('1 learner may need you'));
  assert.ok(view.getByText('Eli Rivers'));
});

void test('a message to a learner is sent and written down in one step', async () => {
  const { sent, view } = open(<ClassFollowUp classId={CLASS} />);
  fireEvent.click(
    await view.findByRole('button', { name: 'Follow up with Eli Rivers' }),
  );
  fireEvent.click(await view.findByRole('button', { name: /^Send a message/ }));
  fireEvent.click(await view.findByRole('button', { name: 'Send message' }));
  await waitFor(() => assert.equal(sent.length, 2));
  assert.deepEqual(
    sent.map((item) => item.path.split('/').at(-1)),
    ['private-threads', 'follow-ups'],
  );
  assert.equal(sent[0]?.body['recipientId'], behind.personId);
  assert.match(String(sent[0]?.body['body']), /Finish Air journal/);
  assert.equal(sent[1]?.body['kind'], 'message');
  assert.equal(
    sent[0]?.body['idempotencyKey'],
    sent[1]?.body['idempotencyKey'],
  );
});
