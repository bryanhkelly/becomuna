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
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider } = await import('../src/lib/session.js');
const { NotificationLink } =
  await import('../src/components/notification-link.js');
const { UrgentAlertBanner } =
  await import('../src/components/urgent-alert-banner.js');

const organizationId = '11111111-1111-4111-8111-111111111111';
const alertId = '22222222-2222-4222-8222-222222222222';
const notificationId = '33333333-3333-4333-8333-333333333333';
const realFetch = globalThis.fetch;

afterEach(() => {
  cleanup();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const alertNotification = {
  id: notificationId,
  kind: 'safety',
  state: 'unread',
  payload: { source: 'organization_alert', organizationId, alertId },
  createdAt: '2026-12-29T19:30:15.019Z',
};

/** An API whose feed holds `items`, until each is marked read. */
function serve(items: (typeof alertNotification)[]) {
  const api = { items, read: [] as string[] };
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const path = url.pathname.replace('/api/v1', '');
    const marked = /^\/me\/notifications\/([^/]+)\/read$/.exec(path)?.[1];
    if (marked) {
      api.read.push(marked);
      api.items = api.items.map((item) =>
        item.id === marked ? { ...item, state: 'read' } : item,
      );
      return Promise.resolve(Response.json({ id: marked, state: 'read' }));
    }
    const unread = api.items.filter((item) => item.state === 'unread');
    const answers: Record<string, unknown> = {
      '/auth/sessions/current': {
        credential: 'token',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        actor: { personId: 'person' },
        context: { grantId: 'grant' },
        workspace: {
          state: 'resolved',
          organizationId,
          operationIds: [],
          capabilities: [],
        },
      },
      '/me/notifications': {
        items: url.searchParams.get('state') === 'unread' ? unread : api.items,
        nextCursor: null,
      },
      '/me/notifications/summary': { unread: unread.length },
      [`/alerts/${alertId}`]: {
        alertId,
        organizationId,
        organizationName: 'Harbor School',
        siteName: null,
        title: 'School closed today',
        body: 'The heating has failed.',
        sentAt: alertNotification.createdAt,
      },
    };
    return Promise.resolve(Response.json(answers[path] ?? { items: [] }));
  };
  return api;
}

async function open(address: string) {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  dom.window.localStorage.setItem(
    'becomuna.app.context',
    JSON.stringify({ baseUrl: 'https://api.example', organizationId }),
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <ApiContextProvider>
        <SessionProvider>
          <MemoryRouter initialEntries={[address]}>
            <NotificationLink />
            <UrgentAlertBanner />
          </MemoryRouter>
        </SessionProvider>
      </ApiContextProvider>,
    );
    await Promise.resolve();
  });
  return view;
}

const settle = () => act(() => new Promise((done) => setTimeout(done, 50)));

void test('an unread urgent alert shows its title and link until dismissed', async () => {
  const api = serve([alertNotification]);
  const view = await open('/');
  const banner = await view.findByRole('alert');
  assert.match(banner.textContent, /School closed today/);
  assert.match(banner.textContent, /Harbor School/);
  assert.equal(
    view.getByRole('link', { name: 'Open alert' }).getAttribute('href'),
    `/alerts/${alertId}`,
  );
  fireEvent.click(view.getByRole('button', { name: /School closed today/ }));
  await waitFor(() => assert.ok(!view.queryByRole('alert')));
  assert.deepEqual(api.read, [notificationId]);
});

void test('opening the alert reads it once, without repeating it above the page', async () => {
  const api = serve([alertNotification]);
  const view = await open(`/alerts/${alertId}`);
  await waitFor(() => assert.deepEqual(api.read, [notificationId]));
  await settle();
  assert.deepEqual(api.read, [notificationId]);
  assert.ok(!view.queryByRole('alert'));
});

void test('read alerts and other notifications show no banner', async () => {
  serve([
    { ...alertNotification, state: 'read' },
    {
      ...alertNotification,
      id: '44444444-4444-4444-8444-444444444444',
      kind: 'other',
      payload: { event: 'account.sign_in.new_device' } as never,
    },
  ]);
  const view = await open('/');
  await settle();
  assert.ok(!view.queryByRole('alert'));
});

void test('an alert sent while the page is open reaches the banner and the bell list', async () => {
  const api = serve([]);
  const view = await open('/');
  await settle();
  // jsdom has no popover API, so report the bell's tray as open.
  const tray = dom.window.document.querySelector('[popover]');
  assert.ok(tray);
  const matches = tray.matches.bind(tray);
  tray.matches = (selector: string) =>
    selector === ':popover-open' || matches(selector);
  Object.assign(tray, { hidePopover: () => undefined });
  fireEvent(tray, new dom.window.Event('toggle'));
  assert.ok(!view.queryByText('Urgent notice'));
  api.items = [alertNotification];
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event('focus'));
    await Promise.resolve();
  });
  await view.findByText('School closed today');
  await view.findByText('Urgent notice');
});
