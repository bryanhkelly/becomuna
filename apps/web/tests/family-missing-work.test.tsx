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
const { cleanup, render } = await import('@testing-library/react');
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider } = await import('../src/lib/session.js');
const { GradesPanel } = await import('../src/components/class-grades-panel.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const CLASS = '22222222-2222-4222-8222-222222222222';
const CHILD = '33333333-3333-4333-8333-333333333333';
const session = {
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
};

/** A signed-in guardian whose child has this missing work. */
function open(missing: () => Response) {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  globalThis.fetch = (input, init) => {
    const path = new URL(new Request(input, init).url).pathname;
    if (path.endsWith('/auth/sessions/current'))
      return Promise.resolve(Response.json(session));
    if (path.endsWith('/current-grade'))
      return Promise.resolve(
        Response.json({
          classEnrollmentId: CLASS,
          breakdown: null,
          earnedPoints: '10.00',
          possiblePoints: '20.00',
          percentage: '50.00',
          label: null,
          scoredCount: 0,
          missingCount: 1,
          excusedCount: 0,
          finalLabel: null,
          finalPercentage: null,
          finalizedAt: null,
        }),
      );
    if (path.endsWith(`/learners/${CHILD}/classes/${CLASS}/missing-work`))
      return Promise.resolve(missing());
    return Promise.resolve(Response.json({ items: [], nextCursor: null }));
  };
  return render(
    <MemoryRouter>
      <ApiContextProvider>
        <SessionProvider>
          <GradesPanel classId={CLASS} learnerId={CHILD} />
        </SessionProvider>
      </ApiContextProvider>
    </MemoryRouter>,
  );
}

void test('a family sees which work the missing count is about', async () => {
  const view = open(() =>
    Response.json({
      items: [
        {
          id: CHILD,
          kind: 'assignment',
          title: 'Late essay',
          dueAt: '2026-12-20T17:00:00.000Z',
          maxPoints: '20.00',
          countsAs: 'percent',
          countsPercent: '50.00',
        },
      ],
      nextCursor: null,
    }),
  );
  const row = (await view.findByText('Late essay')).closest('li');
  assert.match(
    row?.textContent ?? '',
    /Due .+ · Worth 20 points · Counts as 50%/,
  );
});

void test('nothing is added when no work is missing', async () => {
  const view = open(() => Response.json({ items: [], nextCursor: null }));
  await view.findByText('Current grade', { selector: 'h2, h3' });
  await view.findByText('No released gradebook items');
  assert.equal(view.queryByText('Missing work'), null);
});
