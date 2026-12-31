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
const { cleanup, render, waitFor } = await import('@testing-library/react');
const { createMemoryRouter, RouterProvider } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { clearQueryCache } = await import('../src/lib/query.js');
const { AssessmentPanel } =
  await import('../src/components/class-assessment-panel.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  clearQueryCache();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const ADA = '11111111-0000-4000-8000-000000000000';
const quiz = (id: string, attemptId: string | null) => ({
  administrationId: id,
  title: `Quiz ${id}`,
  purpose: 'assessed',
  opensAt: null,
  closesAt: null,
  accessGrantId: null,
  attemptId,
});

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

/** The class's Assessment tab as a learner opens it from a link. */
function open(administration: string, quizzes: ReturnType<typeof quiz>[]) {
  const sent: string[] = [];
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    if (pathname.endsWith('/auth/sessions/current'))
      return Promise.resolve(
        Response.json({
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
            capabilities: ['read_learner'],
            roles: ['learner'],
          },
        }),
      );
    if (/assessment-/.test(pathname))
      sent.push(`${request.method} ${pathname}`);
    return Promise.resolve(
      Response.json({
        items: pathname.endsWith('/my-assessments') ? quizzes : [],
        nextCursor: null,
      }),
    );
  };
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <ApiContextProvider>
            <SessionProvider>
              <SignedIn>
                <AssessmentPanel classId="c1" enrollmentId="e1" />
              </SignedIn>
            </SessionProvider>
          </ApiContextProvider>
        ),
      },
    ],
    { initialEntries: [`/?administration=${administration}`] },
  );
  return { view: render(<RouterProvider router={router} />), sent };
}

void test('a link shows only its quiz and never starts it by itself', async () => {
  const { view, sent } = open('b', [quiz('a', null), quiz('b', null)]);
  await waitFor(() => assert.ok(view.getByRole('button', { name: /Quiz b/ })));
  assert.equal(view.queryByText('Quiz a'), null);
  assert.ok(view.getByRole('link', { name: 'All open assessments' }));
  assert.deepEqual(sent, []);
});

void test('a quiz that was started opens where it was left', async () => {
  const { view, sent } = open('b', [quiz('a', null), quiz('b', 'attempt')]);
  await waitFor(() =>
    assert.ok(view.getByText('Your saved answers are shown below.')),
  );
  assert.equal(sent.length, 1);
  assert.match(sent[0] ?? '', /^GET .*\/assessment-attempts\/attempt\/items$/);
});

void test('a quiz that is no longer open says so and leaves the others', async () => {
  const { view } = open('gone', [quiz('a', null)]);
  await waitFor(() => assert.ok(view.getByText(/is not open to you now/)));
  assert.ok(view.getByRole('link', { name: 'See your grades' }));
  assert.ok(view.getByText('Quiz a'));
});
