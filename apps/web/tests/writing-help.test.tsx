import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import { useState } from 'react';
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
const { cleanup, fireEvent, render } = await import('@testing-library/react');
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider } = await import('../src/lib/session.js');
const { listDraft, pageSection, withPageSection } =
  await import('../src/lib/writing-help.js');
const { WritingHelp } = await import('../src/components/writing-help.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const ORGANIZATION = '11111111-1111-4111-8111-111111111111';

/** The help inside a form with one field, as a screen shows it. */
function Form() {
  const [goals, setGoals] = useState('Listen well');
  return (
    <>
      <input aria-label="Form goals" readOnly value={goals} />
      <WritingHelp
        organizationId={ORGANIZATION}
        target={{ kind: 'lesson_plan', subjectId: ORGANIZATION }}
        parts={[
          { name: 'goals', label: 'Goals', text: goals, use: setGoals },
          {
            name: 'support',
            label: 'More help',
            text: 'Sits near the front',
            use: () => undefined,
            stays: true,
          },
        ]}
      />
    </>
  );
}

function open(
  help: { available: boolean; left: number },
  answer?: () => Record<string, unknown>,
) {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  const asked: Record<string, unknown>[] = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (request.url.endsWith('/auth/sessions/current'))
      return Response.json({
        credential: 'token',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        actor: { personId: 'person' },
        context: { grantId: 'grant' },
        workspace: {
          state: 'resolved',
          organizationId: ORGANIZATION,
          operationIds: [],
          capabilities: [],
        },
      });
    if (request.method === 'POST') {
      asked.push((await request.json()) as Record<string, unknown>);
      return Response.json({
        requestId: ORGANIZATION,
        state: 'ready',
        failure: null,
        drafts: [],
        check: [],
        basedOn: [],
        ...answer?.(),
      });
    }
    if (request.url.includes('/requests/'))
      return Response.json({
        requestId: ORGANIZATION,
        state: 'ready',
        failure: null,
        drafts: [{ name: 'goals', text: 'Came later' }],
        check: [],
        basedOn: [],
      });
    return Response.json({
      ...help,
      provider: help.available ? 'gloo' : null,
    });
  };
  const view = render(
    <MemoryRouter>
      <ApiContextProvider>
        <SessionProvider>
          <Form />
        </SessionProvider>
      </ApiContextProvider>
    </MemoryRouter>,
  );
  return { view, asked };
}

void test('without a provider the screen says so and offers nothing', async () => {
  const { view } = open({ available: false, left: 0 });
  assert.ok(await view.findByText(/not turned on here yet/));
  assert.equal(view.queryByRole('button'), null);
});

void test('a draft stands beside the person’s text and only fills the form', async () => {
  const { view, asked } = open({ available: true, left: 3 }, () => ({
    drafts: [{ name: 'goals', text: 'Say back what you heard' }],
    check: ['Add the time.'],
    basedOn: ['What you have written here'],
  }));
  fireEvent.click(await view.findByRole('button', { name: /Help me write/ }));
  assert.ok(view.getByText(/are sent to Gloo/));
  assert.ok(view.getByText(/“More help” is not sent/));
  const get = view.getByRole('button', { name: 'Get a draft' });
  assert.ok(get.hasAttribute('disabled'));
  fireEvent.click(view.getByRole('checkbox'));
  fireEvent.change(view.getByLabelText('What the draft should do'), {
    target: { value: 'improve' },
  });
  fireEvent.click(get);
  const draft = await view.findByLabelText('Goals: AI draft');
  const { idempotencyKey, ...body } = asked[0] ?? {};
  assert.equal(typeof idempotencyKey, 'string');
  assert.deepEqual(body, {
    kind: 'lesson_plan',
    subjectId: ORGANIZATION,
    action: 'improve',
    wanted: ['goals'],
    written: [{ name: 'goals', text: 'Listen well' }],
    note: '',
    notAboutALearner: true,
  });
  assert.ok(view.getByText('Add the time.'));
  assert.ok(view.getByText(/it can be wrong/));
  const form = view.getByLabelText('Form goals') as HTMLInputElement;
  assert.equal(form.value, 'Listen well');
  fireEvent.change(draft, { target: { value: 'Say back what they said' } });
  assert.equal(form.value, 'Listen well');
  fireEvent.click(
    view.getByRole('button', { name: 'Use this draft for Goals' }),
  );
  assert.equal(form.value, 'Say back what they said');
  assert.ok(view.getByText('In the form, not saved yet'));
});

void test('a refusal and a used-up day are said, and no draft is shown', async () => {
  const { view } = open({ available: true, left: 1 }, () => ({
    state: 'failed',
    failure: 'names_a_person',
  }));
  fireEvent.click(await view.findByRole('button', { name: /Help me write/ }));
  fireEvent.click(view.getByRole('checkbox'));
  fireEvent.click(view.getByRole('button', { name: 'Get a draft' }));
  assert.ok(await view.findByText(/nothing was sent\. Take the name out/));
  assert.equal(view.queryByText(/This is a draft/), null);
  cleanup();

  const none = open({ available: true, left: 0 });
  fireEvent.click(
    await none.view.findByRole('button', { name: /Help me write/ }),
  );
  fireEvent.click(none.view.getByRole('checkbox'));
  assert.ok(none.view.getByText(/No more drafts can be made here today/));
  assert.ok(
    none.view
      .getByRole('button', { name: 'Get a draft' })
      .hasAttribute('disabled'),
  );
  assert.deepEqual(none.asked, []);
});

void test('a draft that takes longer is read when it is there', async () => {
  const { view, asked } = open({ available: true, left: 5 }, () => ({
    state: 'working',
  }));
  fireEvent.click(await view.findByRole('button', { name: /Help me write/ }));
  fireEvent.click(view.getByRole('checkbox'));
  fireEvent.click(view.getByRole('button', { name: 'Get a draft' }));
  fireEvent.click(await view.findByRole('button', { name: 'Look again' }));
  const draft = (await view.findByLabelText(
    'Goals: AI draft',
  )) as HTMLTextAreaElement;
  assert.equal(draft.value, 'Came later');
  assert.equal(asked.length, 1);
});

void test('a drafted list and section land where the page keeps them', () => {
  assert.deepEqual(listDraft('- One\n\n* Two\n3. Three\nFour-day week'), [
    'One',
    'Two',
    'Three',
    'Four-day week',
  ]);
  const heading = 'What you will learn';
  const added = withPageSection(
    [{ heading: 'Meals', body: 'Lunch' }],
    heading,
    'A',
  );
  assert.deepEqual(added.at(-1), { heading, body: 'A' });
  assert.deepEqual(
    withPageSection(
      [{ heading: ' what you will learn', body: 'A' }],
      heading,
      'B',
    ),
    [{ heading: ' what you will learn', body: 'B' }],
  );
  assert.equal(pageSection(added, heading), 'A');
  assert.equal(pageSection([], heading), '');
});
