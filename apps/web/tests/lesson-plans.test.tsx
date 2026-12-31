import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import type { LessonPlan, SessionPlan } from '../src/lib/lesson-plans.js';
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
const { ClassLessonPlans } = await import('../src/components/lesson-plans.js');
const { planFromLesson, teachingOrder } =
  await import('../src/lib/lesson-plans.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const CLASS = '22222222-2222-4222-8222-222222222222';
const hour = 3_600_000;
const session = (id: number, startsIn: number): SessionPlan => ({
  occurrenceId: `33333333-3333-4333-8333-33333333333${id}`,
  title: `Session ${id}`,
  state: 'scheduled',
  startsAt: new Date(Date.now() + startsIn * hour).toISOString(),
  endsAt: new Date(Date.now() + (startsIn + 1) * hour).toISOString(),
  timezone: 'America/Los_Angeles',
  lessonPlanId: null,
  reflection: null,
});

void test('sessions to teach come soonest first and taught ones latest first', () => {
  const cancelled = { ...session(5, 3), state: 'cancelled' };
  const { next, past } = teachingOrder(
    [
      session(1, 48),
      session(2, -48),
      session(3, 24),
      session(4, -24),
      cancelled,
    ],
    Date.now(),
  );
  assert.deepEqual(
    [next, past].map((list) => list.map((item) => item.title)),
    [
      ['Session 3', 'Session 1'],
      ['Session 4', 'Session 2'],
    ],
  );
});

void test('a plan starts from what the curriculum already says', () => {
  assert.deepEqual(
    planFromLesson({
      title: 'Listening',
      objectives: ['Hear each other'],
      teacherGuide: 'Sit in a circle.',
      activities: [
        {
          activityId: 'one',
          title: 'Pairs',
          kind: 'practice',
          instructions: null,
          link: null,
        },
      ],
    }),
    {
      title: 'Listening',
      goals: '- Hear each other',
      steps: '- Pairs\n\nSit in a circle.',
    },
  );
});

void test('a teacher writes a plan and chooses it for a session', async () => {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  const plans: LessonPlan[] = [];
  let taught = session(1, 24);
  const sent: Record<string, unknown>[] = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    if (path.endsWith('/auth/sessions/current'))
      return Response.json({
        credential: 'token',
        expiresAt: new Date(Date.now() + hour).toISOString(),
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
      const body = (await request.json()) as LessonPlan;
      plans.push({
        ...body,
        lessonPlanId: 'plan-1',
        revision: 1,
        updatedAt: taught.startsAt,
        removed: false,
        mine: true,
        authorName: 'Tess Rivers',
        sessionCount: 0,
      });
      return Response.json({ lessonPlanId: 'plan-1', revision: 1 });
    }
    if (request.method === 'PUT') {
      const body = (await request.json()) as Partial<SessionPlan>;
      sent.push(body);
      taught = { ...taught, ...body };
      return Response.json({ occurrenceId: taught.occurrenceId });
    }
    if (path.endsWith('/curriculum'))
      return Response.json({ courseVersionId: null });
    return Response.json({
      items: path.endsWith('/session-plans') ? [taught] : plans,
      nextCursor: null,
    });
  };
  const view = render(
    <MemoryRouter>
      <ApiContextProvider>
        <SessionProvider>
          <ClassLessonPlans classId={CLASS} />
        </SessionProvider>
      </ApiContextProvider>
    </MemoryRouter>,
  );
  assert.ok(await view.findByText('No plan yet'));
  fireEvent.click(view.getByRole('button', { name: 'Write a plan' }));
  fireEvent.change(await view.findByLabelText(/^Title/), {
    target: { value: 'Listening circle' },
  });
  fireEvent.change(view.getByLabelText(/^For learners who need more help/), {
    target: { value: 'Questions in writing' },
  });
  fireEvent.click(view.getByRole('button', { name: 'Save plan' }));
  // The saved plan opens to be read.
  assert.ok(await view.findByRole('button', { name: 'Make a copy' }));
  assert.ok(view.getByText('Questions in writing'));
  assert.equal(plans[0]?.minutes, null);

  fireEvent.click(view.getByRole('button', { name: /close/i }));
  fireEvent.click(await view.findByText('Session 1'));
  fireEvent.change(
    await view.findByRole('combobox', { name: /^Lesson plan/ }),
    {
      target: { value: 'plan-1' },
    },
  );
  fireEvent.click(view.getByRole('button', { name: 'Save' }));
  await waitFor(() => assert.deepEqual(sent, [{ lessonPlanId: 'plan-1' }]));
});
