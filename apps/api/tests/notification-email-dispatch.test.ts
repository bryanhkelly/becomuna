import assert from 'node:assert/strict';
import test from 'node:test';
import {
  apiOriginSetting,
  combinedReceiptRepository,
  notificationDigestSubject,
  notificationDigestText,
  notificationEmailSettings,
  notificationEmailText,
  notificationUnsubscribeUrl,
  oneClickUnsubscribeHeaders,
  preferencesUnsubscribeHeader,
  webOriginSetting,
} from '../src/modules/communications/notification-dispatch-repository.js';
import {
  campaignEmailText,
  campaignUnsubscribeUrl,
} from '../src/modules/communications/dispatch-repository.js';
import type { EmailDeliveryEvent } from '../src/modules/communications/email-provider.js';

void test('notification email is off unless sender and origin are both set', () => {
  assert.equal(notificationEmailSettings({}), undefined);
  assert.deepEqual(
    notificationEmailSettings({
      COMMUNICATIONS_NOTIFICATION_SENDER: 'Becomuna <notify@example.test>',
      BECOMUNA_WEB_ORIGIN: 'https://app.example.test',
    }),
    {
      sender: 'Becomuna <notify@example.test>',
      origin: 'https://app.example.test',
    },
  );
  for (const environment of [
    { COMMUNICATIONS_NOTIFICATION_SENDER: 'notify@example.test' },
    { BECOMUNA_WEB_ORIGIN: 'https://app.example.test' },
    {
      COMMUNICATIONS_NOTIFICATION_SENDER: 'not an address',
      BECOMUNA_WEB_ORIGIN: 'https://app.example.test',
    },
    {
      COMMUNICATIONS_NOTIFICATION_SENDER: 'notify@example.test',
      BECOMUNA_WEB_ORIGIN: 'http://app.example.test',
    },
    {
      COMMUNICATIONS_NOTIFICATION_SENDER: 'notify@example.test',
      BECOMUNA_WEB_ORIGIN: 'https://app.example.test/path',
    },
    {
      COMMUNICATIONS_NOTIFICATION_SENDER: 'notify@example.test',
      BECOMUNA_WEB_ORIGIN: 'https://user:pass@app.example.test',
    },
  ]) {
    assert.throws(() => notificationEmailSettings(environment));
  }
});

void test('notification email text holds only the title and its links', () => {
  const text = notificationEmailText(
    'Grade released',
    'Learning updates',
    'https://app.example.test',
    'n1',
  );
  assert.equal(
    text,
    [
      'Grade released',
      '',
      'Open it in Becomuna: https://app.example.test/notifications/n1',
      '',
      'You receive this email because Learning updates email is on in your notification preferences. Change it at https://app.example.test/me/settings/notifications',
    ].join('\n'),
  );
});

void test('an email that cannot be turned off says why it was sent', () => {
  const text = notificationEmailText(
    'Purchase complete',
    null,
    'https://app.example.test',
    'n1',
  );
  assert.match(
    text,
    /because it is about your account, a transaction or an official record\. It cannot be turned off\./,
  );
  assert.doesNotMatch(text, /email is on/);
});

void test('a preview follows the title only when there is one', () => {
  const email = (preview?: string | null) =>
    notificationEmailText(
      'New message from Theo Marsh',
      'Messages',
      'https://app.example.test',
      'n1',
      undefined,
      preview,
    );
  assert.ok(
    email('Red clay').startsWith(
      'New message from Theo Marsh\n\nRed clay\n\nOpen it',
    ),
  );
  assert.ok(email(null).startsWith('New message from Theo Marsh\n\nOpen it'));
  assert.equal(email(), email(null));
});

void test('receipts try each delivery table until one matches', async () => {
  const event: EmailDeliveryEvent = {
    provider: 'resend',
    eventId: 'evt_1',
    reference: 'ref_1',
    deliveryId: '550e8400-e29b-41d4-a716-446655440000',
    occurredAt: '2026-12-17T12:00:00Z',
    state: 'delivered',
  };
  const calls: string[] = [];
  const repository = (name: string, matches: boolean) => ({
    recordReceipt() {
      calls.push(name);
      return Promise.resolve(matches);
    },
  });
  assert.equal(
    await combinedReceiptRepository(
      repository('campaign', false),
      repository('notification', true),
    ).recordReceipt(event),
    true,
  );
  assert.deepEqual(calls, ['campaign', 'notification']);
  calls.length = 0;
  assert.equal(
    await combinedReceiptRepository(
      repository('campaign', true),
      repository('notification', true),
    ).recordReceipt(event),
    true,
  );
  assert.deepEqual(calls, ['campaign']);
  assert.equal(
    await combinedReceiptRepository(
      repository('campaign', false),
      repository('notification', false),
    ).recordReceipt(event),
    false,
  );
});

void test('campaign email ends with a stable unsubscribe link', () => {
  const token = '22222222-2222-4222-8222-222222222222';
  const text = campaignEmailText(
    'Spring open house.\n\n',
    'https://app.example.test',
    token,
  );
  assert.equal(
    text,
    [
      'Spring open house.',
      '',
      '--',
      `Unsubscribe from these emails: https://app.example.test/unsubscribe/${token}`,
    ].join('\n'),
  );
  assert.equal(
    campaignUnsubscribeUrl('https://app.example.test', token),
    `https://app.example.test/unsubscribe/${token}`,
  );
});

void test('the web origin must be a bare https origin', () => {
  assert.equal(webOriginSetting({}), undefined);
  assert.equal(
    webOriginSetting({ BECOMUNA_WEB_ORIGIN: 'https://app.example.test/' }),
    'https://app.example.test',
  );
  for (const origin of [
    'http://app.example.test',
    'https://app.example.test/path',
    'https://user:pass@app.example.test',
    'not a url',
  ]) {
    assert.throws(() => webOriginSetting({ BECOMUNA_WEB_ORIGIN: origin }));
  }
});

void test('a summary lists stored titles only, with fixed links', () => {
  assert.equal(
    notificationDigestText(
      'daily',
      ['Grade released', 'New message'],
      3,
      'https://app.example.test',
    ),
    [
      'Your daily Becomuna summary',
      '',
      '- Grade released',
      '- New message',
      '- and 3 more',
      '',
      'Sign in to Becomuna to see the details: https://app.example.test/notifications',
      '',
      'You receive this summary because you chose a daily summary of update email in your notification preferences. Change it at https://app.example.test/me/settings/notifications',
    ].join('\n'),
  );
  assert.ok(
    !notificationDigestText('weekly', ['One'], 0, 'https://a.example').includes(
      'more',
    ),
  );
  assert.equal(
    notificationDigestSubject('weekly', 1),
    'Your weekly summary: 1 update',
  );
  assert.equal(
    notificationDigestSubject('daily', 5),
    'Your daily summary: 5 updates',
  );
});

void test('one-click unsubscribe headers name the public API route', () => {
  assert.deepEqual(
    oneClickUnsubscribeHeaders(
      'https://api.example.test',
      '/api/v1/public/notification-unsubscribes',
      '550e8400-e29b-41d4-a716-446655440000',
    ),
    {
      'List-Unsubscribe':
        '<https://api.example.test/api/v1/public/notification-unsubscribes/550e8400-e29b-41d4-a716-446655440000>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  );
  assert.equal(apiOriginSetting({}), undefined);
  assert.equal(
    apiOriginSetting({ BECOMUNA_API_ORIGIN: 'https://api.example.test' }),
    'https://api.example.test',
  );
  for (const origin of [
    'http://api.example.test',
    'https://api.example.test/v1',
    'https://user:secret@api.example.test',
  ]) {
    assert.throws(() => apiOriginSetting({ BECOMUNA_API_ORIGIN: origin }));
  }
});

void test('a separate sender and one-click origin are optional settings', () => {
  const base = {
    COMMUNICATIONS_NOTIFICATION_SENDER:
      'Becomuna <notify@updates.example.test>',
    BECOMUNA_WEB_ORIGIN: 'https://app.example.test',
  };
  assert.deepEqual(notificationEmailSettings(base), {
    sender: 'Becomuna <notify@updates.example.test>',
    origin: 'https://app.example.test',
  });
  assert.deepEqual(
    notificationEmailSettings({
      ...base,
      COMMUNICATIONS_TRANSACTIONAL_SENDER:
        'Becomuna <account@mail.example.test>',
      BECOMUNA_API_ORIGIN: 'https://api.example.test',
    }),
    {
      sender: 'Becomuna <notify@updates.example.test>',
      origin: 'https://app.example.test',
      transactionalSender: 'Becomuna <account@mail.example.test>',
      unsubscribeOrigin: 'https://api.example.test',
    },
  );
  assert.throws(() =>
    notificationEmailSettings({
      ...base,
      COMMUNICATIONS_TRANSACTIONAL_SENDER: 'not an address',
    }),
  );
});

void test('optional email without the API origin names the preferences page', () => {
  assert.deepEqual(preferencesUnsubscribeHeader('https://app.example.test'), {
    'List-Unsubscribe': '<https://app.example.test/me/settings/notifications>',
  });
});

void test('optional email and summaries link a one-click unsubscribe page', () => {
  const url = notificationUnsubscribeUrl(
    'https://app.example.test',
    '550e8400-e29b-41d4-a716-446655440000',
  );
  assert.equal(
    url,
    'https://app.example.test/unsubscribe/notifications/550e8400-e29b-41d4-a716-446655440000',
  );
  assert.ok(
    notificationEmailText(
      'Absence recorded',
      'learning',
      'https://app.example.test',
      'n1',
      url,
    ).endsWith(`\n\nStop this kind of email: ${url}`),
  );
  assert.ok(
    !notificationEmailText(
      'Password changed',
      null,
      'https://app.example.test',
      'n1',
      url,
    ).includes('Stop this kind of email'),
  );
  assert.ok(
    notificationDigestText(
      'daily',
      ['One'],
      0,
      'https://app.example.test',
      url,
    ).endsWith(`\n\nStop these summaries: ${url}`),
  );
});
