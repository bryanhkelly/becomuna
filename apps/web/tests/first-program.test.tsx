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
const { cleanup, configure, fireEvent, render, waitFor } =
  await import('@testing-library/react');
// The first screen loads its modules, which a busy machine does slowly.
configure({ asyncUtilTimeout: 10_000 });
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { clearQueryCache } = await import('../src/lib/query.js');
const { PersonLearningTab } =
  await import('../src/components/person-record/person-learning-tab.js');
const { CurriculumVersionStepDrawer } =
  await import('../src/components/curriculum-version-actions.js');
const { ApiRequestError } = await import('../src/lib/api-error.js');
const { placedStaffRead } = await import('../src/lib/class-clashes.js');
const { formatClockTime } = await import('../src/lib/format.js');
const { gradingProblem } = await import('../src/lib/grading-problem.js');
const { lessonPlace } = await import('../src/lib/lesson-place.js');
const { switchCommands } = await import('../src/lib/page-state.js');
const { staffInvitationDelivery } = await import('../src/lib/share.js');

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
const [PERSON, ORGANIZATION, PROGRAM, CLASS, LEARNER, IMPORT, VERSION] = [
  id(1),
  id(2),
  id(3),
  id(4),
  id(5),
  id(6),
  id(7),
] as const;

type Handler = (body: Record<string, unknown>) => Response;

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

/** Shows a screen signed in with these permissions, answering these requests. */
function open(
  screen: ReactNode,
  capabilities: string[],
  handlers: Record<string, Handler> = {},
) {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  const calls: { key: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const key = `${request.method} ${new URL(request.url).pathname.replace('/api/v1', '')}`;
    if (key.endsWith('/auth/sessions/current'))
      return Response.json({
        credential: 'token',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        actor: { personId: PERSON },
        context: {
          grantId: 'grant',
          grantKind: 'self',
          representedPersonId: PERSON,
        },
        workspace: {
          state: 'resolved',
          organizationId: ORGANIZATION,
          operationId: PROGRAM,
          operationIds: [PROGRAM],
          siteScoped: false,
          capabilities,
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
    <MemoryRouter>
      <ApiContextProvider>
        <SessionProvider>
          <SignedIn>{screen}</SignedIn>
        </SessionProvider>
      </ApiContextProvider>
    </MemoryRouter>,
  );
  return { view, calls };
}

const refusal = (code: string) =>
  new ApiRequestError({ code, message: 'Refused.', correlationId: 'ref' });

void test('an administrator can open the gradebook of a learner who registered themselves, and others cannot', async () => {
  // Somebody who registered holds no role, so the record is not theirs to manage.
  const record = {
    personId: LEARNER,
    organizationId: ORGANIZATION,
    givenName: 'Vera',
    familyName: 'Nakamura',
    preferredName: null,
    canManage: false,
    roles: [],
    guardians: [],
    dependents: [],
    operationStaff: [],
    classStaff: [],
    programEnrollments: [],
    academicRecords: [],
    operationProfiles: [],
    classEnrollments: [
      {
        classEnrollmentId: id(8),
        classId: CLASS,
        classTitle: 'Emergency Preparedness',
        deliveryMode: 'onsite',
        creditMode: 'noncredit',
        participationMode: 'noncredit',
        operationId: PROGRAM,
        state: 'active',
      },
    ],
  } as unknown as Parameters<typeof PersonLearningTab>[0]['record'];
  const tab = (
    <PersonLearningTab
      record={record}
      details={undefined}
      detailsLoading={false}
      detailsFailed={false}
      retryDetails={() => undefined}
      refresh={() => Promise.resolve()}
    />
  );
  const { view } = open(tab, ['manage_organization']);
  await view.findByRole('heading', { name: 'Gradebook sharing' });
  cleanup();
  const { view: registrar } = open(tab, ['write_enrollment']);
  await registrar.findByRole('heading', { name: 'Classes' });
  assert.equal(
    registrar.queryByRole('heading', { name: 'Gradebook sharing' }),
    null,
  );
});

void test('an imported version is reviewed with its import, for the content that was shown; another version keeps the plain review', async () => {
  const drawer = (
    <CurriculumVersionStepDrawer
      target={{
        step: { kind: 'review' },
        courseVersionId: VERSION,
        revision: 1,
      }}
      onClose={() => undefined}
      refresh={[]}
    />
  );
  const course = {
    courseVersionId: VERSION,
    courseId: id(9),
    title: 'Emergency Preparedness',
    state: 'draft',
    release: {
      ready: true,
      blockers: [],
      review: 'none',
      reviewedAt: null,
      contentDigest: 'c'.repeat(64),
    },
  };
  const { view, calls } = open(drawer, ['write_catalog'], {
    'GET /curriculum/plan-imports': () =>
      Response.json({ items: [{ importId: IMPORT }] }),
    [`GET /curriculum/plan-imports/${IMPORT}`]: () =>
      Response.json({ importId: IMPORT, courses: [course] }),
  });
  fireEvent.click(await view.findByRole('checkbox'));
  fireEvent.click(
    view.getByRole('button', { name: 'Approve Emergency Preparedness' }),
  );
  await waitFor(() =>
    assert.deepEqual(
      calls
        .filter(({ key }) => key.startsWith('POST'))
        .map(({ key, body }) => [key, body['decision'], body['contentDigest']]),
      [
        [
          `POST /curriculum/plan-imports/${IMPORT}/courses/${VERSION}/reviews`,
          'approved',
          'c'.repeat(64),
        ],
      ],
    ),
  );
  cleanup();
  clearQueryCache();

  const { view: written } = open(drawer, ['write_catalog']);
  await written.findByRole('button', { name: 'Record review' });
});

void test('opening and closing registration say one thing, for the state it is in now', () => {
  const done = {
    pending: false,
    accepted: true,
    error: null,
    refreshError: null,
  };
  const said = { on: 'Registration is open.', off: 'Registration is closed.' };
  assert.deepEqual(switchCommands(done, true, said), {
    action: { kind: 'accepted', detail: 'Registration is open.' },
    undo: { kind: 'idle' },
  });
  assert.deepEqual(switchCommands(done, false, said), {
    action: { kind: 'accepted', detail: 'Registration is closed.' },
    undo: { kind: 'idle' },
  });
  assert.equal(
    switchCommands({ ...done, pending: true }, true, said).undo.kind,
    'pending',
  );
});

void test('a refusal says which step is missing', async () => {
  await assert.rejects(
    placedStaffRead(() => Promise.reject(refusal('not_found'))),
    /not placed as staff yet/,
  );
  await assert.rejects(
    placedStaffRead(() => Promise.reject(refusal('forbidden'))),
    /Refused/,
  );
  assert.match(gradingProblem(refusal('not_found')), /share the gradebook/);
  assert.match(gradingProblem(refusal('invalid_precondition')), /maximum/);
  assert.equal(gradingProblem(refusal('conflict_revision')), 'Refused.');
  assert.equal(gradingProblem('offline'), 'The grade was not saved.');
});

void test('an invitation says whether it was emailed', () => {
  assert.match(staffInvitationDelivery('accepted', 'a@b.test'), /We emailed/);
  for (const state of ['unconfirmed', 'unavailable', 'not_requested'] as const)
    assert.match(
      staffInvitationDelivery(state, 'a@b.test'),
      /not confirmed\. Share this private code/,
    );
});

void test('a clock time and a lesson are said as people say them', () => {
  assert.match(formatClockTime('18:00'), /^6:00\sPM$/);
  assert.match(formatClockTime('00:30:00'), /^12:30\sAM$/);
  const lesson = { unitTitle: 'Household plans', lessonTitle: 'Make a plan' };
  assert.equal(lessonPlace(lesson), 'Household plans / Make a plan');
  assert.equal(
    lessonPlace({ ...lesson, lessonTitle: 'Household plans' }),
    'Household plans',
  );
});
