import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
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
const { OrganizationAnnouncements } =
  await import('../src/components/organization-announcements.js');
const { announcementStatus, reachParts, readPlace, sendAtError } =
  await import('../src/lib/announcements.js');
const { mergeAnnouncements } = await import('../src/lib/messages.js');
const { notificationDestination } =
  await import('../src/lib/notification-presentation.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  dom.window.localStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const organizationId = '11111111-1111-4111-8111-111111111111';
const siteId = '22222222-2222-4222-8222-222222222222';
const base = `/api/v1/organizations/${organizationId}`;

void test('An announcement shows whom it reaches before it is sent, and sends the chosen place', async () => {
  const sent: { path: string; body: unknown }[] = [];
  const reads: Record<string, unknown> = {
    [`${base}/announcements`]: { items: [], nextCursor: null },
    [`${base}/announcement-places`]: {
      items: [{ kind: 'site', id: siteId, name: 'North site', detail: null }],
      complete: true,
    },
    [`${base}/announcement-reach`]: { learners: 12, family: 1, staff: 0 },
    [`${base}/message-templates`]: {
      items: [
        {
          templateId: siteId,
          name: 'Snow day',
          title: 'We are closed',
          body: 'Stay home today.',
          shared: true,
          canChange: true,
          updatedAt: '2026-12-31T10:00:00Z',
        },
      ],
    },
  };
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    if (request.method === 'POST') {
      sent.push({ path: pathname, body: await request.json() });
      return Response.json({ announcementId: siteId });
    }
    return pathname in reads
      ? Response.json(reads[pathname])
      : Response.json({ message: pathname }, { status: 404 });
  };
  dom.window.sessionStorage.setItem(
    'becomuna.session',
    JSON.stringify({
      credential: 'token',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      actor: { personId: 'person' },
      context: { grantId: 'grant' },
      workspace: {
        state: 'resolved',
        organizationId,
        operationIds: [],
        capabilities: ['manage_organization'],
        roles: [],
      },
    }),
  );
  const view = render(
    <ApiContextProvider>
      <SessionProvider>
        <MemoryRouter>
          <OrganizationAnnouncements organizationId={organizationId} />
        </MemoryRouter>
      </SessionProvider>
    </ApiContextProvider>,
  );
  await waitFor(() => assert.ok(view.getByText('No announcements yet')));
  fireEvent.click(view.getByRole('button', { name: 'New announcement' }));
  const template = await waitFor(() =>
    view.getByLabelText(/Start from a template/),
  );
  fireEvent.change(template, { target: { value: siteId } });
  await waitFor(() =>
    assert.equal(
      (view.getByLabelText(/^Title/) as HTMLInputElement).value,
      'We are closed',
    ),
  );
  const place = view.getByRole('combobox', { name: /Where/ });
  fireEvent.focus(place);
  fireEvent.change(place, { target: { value: 'North' } });
  fireEvent.click(await waitFor(() => view.getByText('North site')));
  await waitFor(() =>
    assert.ok(view.getByText('This reaches 12 learners, 1 guardian.')),
  );
  fireEvent.click(view.getByRole('button', { name: 'Send announcement' }));
  await waitFor(() => assert.equal(sent.length, 1));
  const { idempotencyKey, ...body } = sent[0]?.body as Record<string, unknown>;
  assert.ok(idempotencyKey);
  assert.equal(sent[0]?.path, `${base}/announcements`);
  assert.deepEqual(body, {
    place: { kind: 'site', id: siteId },
    audience: 'everyone',
    title: 'We are closed',
    body: 'Stay home today.',
  });
});

void test('Announcement helpers say what is true', () => {
  assert.deepEqual(readPlace(`class:${siteId}`), { kind: 'class', id: siteId });
  assert.equal(readPlace('elsewhere:1'), undefined);
  assert.equal(readPlace(''), undefined);
  assert.equal(
    reachParts({ learners: 1, family: 0, staff: 2 }),
    '1 learner, 2 members of staff',
  );
  assert.equal(reachParts({ learners: 0, family: 0, staff: 0 }), '');
  assert.equal(sendAtError(''), undefined);
  assert.ok(sendAtError('2020-01-01T09:00'));
  const at = '2026-12-31T10:00:00Z';
  assert.equal(
    announcementStatus({
      scheduledFor: at,
      publishedAt: null,
      withdrawnAt: at,
    }).label,
    'Cancelled',
  );
  assert.equal(
    announcementStatus({
      scheduledFor: null,
      publishedAt: at,
      withdrawnAt: at,
    }).label,
    'Withdrawn',
  );
});

void test('Class and organization announcements share one list, newest first', () => {
  const shared = {
    authorPersonId: 'p',
    authorName: 'Ada',
    title: 'News',
    body: 'Text',
    isOwn: false,
    notificationId: null,
    unread: false,
  };
  assert.deepEqual(
    mergeAnnouncements(
      [
        {
          ...shared,
          announcementId: 'class',
          classId: 'c',
          classTitle: 'Clay',
          publishedAt: '2026-12-30T10:00:00Z',
        },
      ],
      [
        {
          ...shared,
          announcementId: 'site',
          organizationId,
          organizationName: 'Harbor',
          placeName: 'North site',
          publishedAt: '2026-12-31T10:00:00Z',
        },
        {
          ...shared,
          announcementId: 'all',
          organizationId,
          organizationName: 'Harbor',
          placeName: 'Harbor',
          publishedAt: '2026-12-29T10:00:00Z',
        },
      ],
    ).map((item) => [item.announcementId, item.classId, item.placeName]),
    [
      ['site', null, 'North site, Harbor'],
      ['class', 'c', 'Clay'],
      ['all', null, 'Harbor'],
    ],
  );
});

void test('Follow-up reminders and announcements open what they are about', () => {
  const audience = { family: true } as Parameters<
    typeof notificationDestination
  >[1];
  assert.equal(
    notificationDestination(
      {
        type: 'organization_announcement',
        organizationId,
        announcementId: siteId,
      },
      audience,
    ),
    `/messages?box=announcements&announcement=${siteId}`,
  );
  assert.equal(
    notificationDestination(
      {
        type: 'class_starting',
        classId: 'c',
        startsAt: '2027-01-18T14:00:00Z',
        family: false,
      },
      audience,
    ),
    '/learning/classes/c?view=schedule',
  );
  assert.equal(
    notificationDestination(
      {
        type: 'offer_ending',
        applicationId: 'a',
        deploymentId: 'd',
        offerId: 'o',
        endsAt: '2027-01-10T14:00:00Z',
        family: true,
      },
      audience,
    ),
    '/family?section=applications',
  );
});
